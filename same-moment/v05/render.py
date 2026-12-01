import os
os.environ['OMP_NUM_THREADS']='2'
os.environ['OPENBLAS_NUM_THREADS']='2'
os.environ['MKL_NUM_THREADS']='2'
import pathlib, subprocess, urllib.request, shutil, time, math, json
import cv2, numpy as np
from PIL import Image
from rembg import new_session, remove
import torch
from transformers import SegformerImageProcessor, SegformerForSemanticSegmentation
ROOT=pathlib.Path(__file__).resolve().parent
CACHE=ROOT/'_cache'; CACHE.mkdir(exist_ok=True)
OUT=ROOT/'rendered'; OUT.mkdir(exist_ok=True)
cv2.setNumThreads(2);torch.set_num_threads(2)
sources={
'city':'https://videos.pexels.com/video-files/34118767/14468446_3840_2160_30fps.mp4',
'reader':'https://videos.pexels.com/video-files/6636743/6636743-uhd_4096_2160_25fps.mp4',
'dancer':'https://videos.pexels.com/video-files/5362370/5362370-uhd_3840_2160_25fps.mp4'}
def fetch(name):
    p=CACHE/(name+'.mp4')
    if p.exists() and p.stat().st_size>50000:return p
    u=sources[name]
    for attempt in range(3):
        try:
            req=urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'})
            with urllib.request.urlopen(req,timeout=120) as r, p.with_suffix('.tmp').open('wb') as f:shutil.copyfileobj(r,f)
            p.with_suffix('.tmp').replace(p)
            return p
        except Exception as e:
            print(name,e,flush=True)
            if attempt==2:raise
            time.sleep(8)
W,H=1280,720; FPS=24; T=24*FPS
def decode(name,rate,width,seconds=None):
    path=fetch(name); dst=CACHE/(name+'-proxy.mp4')
    cmd=['ffmpeg','-y','-loglevel','error','-i',str(path)]
    if seconds:cmd+=['-t',str(seconds)]
    cmd+=['-an','-vf',f'fps={rate},scale={width}:-2:flags=lanczos','-c:v','libx264','-preset','ultrafast','-crf','18',str(dst)]
    subprocess.run(cmd,check=True)
    cap=cv2.VideoCapture(str(dst)); frames=[]
    while True:
        ok,im=cap.read()
        if not ok:break
        frames.append(im)
    cap.release()
    if len(frames)<12:raise RuntimeError('Insufficient '+name+' frames')
    return frames
city=decode('city',24,1280,15)
city=[cv2.resize(im,(W,H)) for im in city]
# Register architecture to a single plate; reject moving subjects in the feature fit.
orb=cv2.ORB_create(3500);bf=cv2.BFMatcher(cv2.NORM_HAMMING)
ref=city[len(city)//2]
small=cv2.resize(ref,(640,360));kp0,d0=orb.detectAndCompute(cv2.cvtColor(small,cv2.COLOR_BGR2GRAY),None)
registered=[]
for im in city:
    sm=cv2.resize(im,(640,360));kp,d=orb.detectAndCompute(cv2.cvtColor(sm,cv2.COLOR_BGR2GRAY),None)
    mat=None
    if d is not None and d0 is not None:
        good=[a for pair in bf.knnMatch(d,d0,k=2) if len(pair)==2 for a,b in [pair] if a.distance<.75*b.distance]
        if len(good)>30:
            mat,inlier=cv2.estimateAffinePartial2D(np.float32([kp[a.queryIdx].pt for a in good]),np.float32([kp0[a.trainIdx].pt for a in good]),method=cv2.RANSAC,ransacReprojThreshold=2.0)
    if mat is not None and .85<np.linalg.norm(mat[:,0])<1.15 and np.max(np.abs(mat[:,2]))<70:
        mat[:,2]*=2;im=cv2.warpAffine(im,mat,(W,H),borderMode=cv2.BORDER_REFLECT_101)
    registered.append(im)
city=registered;N=len(city)

# Work within the two visible crossings, not the billboard or foreground sign.
from torchvision.models.detection import maskrcnn_resnet50_fpn_v2, MaskRCNN_ResNet50_FPN_V2_Weights
det=maskrcnn_resnet50_fpn_v2(weights=MaskRCNN_ResNet50_FPN_V2_Weights.DEFAULT,min_size=640,max_size=1280,box_score_thresh=.45).eval()
X,Y,R,B=320,340,820,550
def detect(im):
    crop=im[Y:B,X:R];inp=torch.from_numpy(cv2.cvtColor(crop,cv2.COLOR_BGR2RGB)).permute(2,0,1).float()/255
    with torch.inference_mode(): pred=det([inp])[0]
    parts=[]
    for score,label,m in zip(pred['scores'].numpy(),pred['labels'].numpy(),pred['masks'].numpy()):
        if label!=1 or score<.48:continue
        a=m[0];ys,xs=np.where(a>.5)
        if len(xs)<55:continue
        l,r=max(0,int(xs.min())-2),min(R-X,int(xs.max())+3)
        u,b=max(0,int(ys.min())-2),min(B-Y,int(ys.max())+3)
        if not 17<=b-u<=90 or r-l>70:continue
        fx=float(np.median(xs[ys>=np.percentile(ys,90)])+X);fy=float(ys.max()+Y)
        if not (400<fx<807 and 405<fy<536):continue
        alpha=(np.clip((a[u:b,l:r]-.23)/.56,0,1)*255).astype(np.uint8)
        parts.append(dict(x=fx,y=fy,patch=crop[u:b,l:r].copy(),a=alpha,ax=fx-X-l,ay=fy-Y-u,height=b-u))
    return parts
tracks=[];detections={}
for q in range(0,N,3):
    parts=detect(city[q]);detections[q]=parts;pairs=[]
    for j,tr in enumerate(tracks):
        last=tr[-1];gap=q-last[0]
        if gap>9:continue
        a=last[1];vx=vy=0
        if len(tr)>1:
            prev=tr[-2];g=max(1,last[0]-prev[0]);vx=(a['x']-prev[1]['x'])/g;vy=(a['y']-prev[1]['y'])/g
        for k,b in enumerate(parts):
            d=math.hypot(b['x']-a['x']-vx*gap,b['y']-a['y']-vy*gap)
            if d<24 and .55<b['height']/a['height']<1.7:pairs.append((d,j,k))
    uj=set();uk=set()
    for _,j,k in sorted(pairs):
        if j in uj or k in uk:continue
        tracks[j].append((q,parts[k]));uj.add(j);uk.add(k)
    for k,part in enumerate(parts):
        if k not in uk:tracks.append([(q,part)])
    if q%48==0:print('Tracking',q,'/',N,flush=True)
def score(tr):
    if len(tr)<6:return -1
    a,b=tr[0][1],tr[-1][1];dx=abs(b['x']-a['x']);dy=abs(b['y']-a['y'])
    return len(tr)*2+dx-1.4*dy if dx>16 else -1
good=sorted([tr for tr in tracks if score(tr)>0],key=score,reverse=True)
if not good:raise RuntimeError('No coherent crossing pedestrian track; refusing arbitrary cutouts')
hero=good[0];second=good[min(1,len(good)-1)]
print('Selected crossing tracks',len(hero),len(second),flush=True)
# Only accept complete isolated silhouettes. Reject any frame touching a source border.
session=new_session('u2net',providers=['CPUExecutionProvider'])
def actors(name,seconds):
    out=[]
    for im in decode(name,12,640,seconds):
        alpha=np.asarray(remove(Image.fromarray(cv2.cvtColor(im,cv2.COLOR_BGR2RGB)),session=session,only_mask=True)).copy()
        cnt,l,st,_=cv2.connectedComponentsWithStats((alpha>115).astype(np.uint8))
        if cnt<2:continue
        j=1+np.argmax(st[1:,4]);x,y,w,h,area=st[j]
        if h<60 or area<500 or area>im.shape[0]*im.shape[1]*.60:continue
        if x<3 or y<3 or x+w>=im.shape[1]-3 or y+h>=im.shape[0]-3:continue
        keep=cv2.dilate((l==j).astype(np.uint8),np.ones((5,5),np.uint8));alpha=alpha*keep
        u,v=max(0,x-4),max(0,y-4);r,b=min(im.shape[1],x+w+4),min(im.shape[0],y+h+4)
        out.append(dict(patch=im[v:b,u:r],a=alpha[v:b,u:r],ax=x+w*.5-u,ay=y+h-v,height=h))
    print(name,'accepted',len(out),flush=True);return out
reader=actors('reader',6);dancer=actors('dancer',5)
safe=np.zeros((H,W),np.uint8)
cv2.fillPoly(safe,[np.array([(388,540),(435,487),(485,451),(540,414),(799,400),(807,455),(776,535),(670,544)],np.int32)],255)
cv2.rectangle(safe,(810,355),(W,H),0,-1)
cv2.rectangle(safe,(680,548),(W,H),0,-1)
def place(dst,part,x,y,height,flip=False,external=False):
    if not (0<=int(x)<W and 0<=int(y)<H and safe[int(y),int(x)]):return
    scale=height/max(1,part['height']);im=part['patch'];a=part['a'];ax=part['ax'];ay=part['ay']
    iw=max(2,round(im.shape[1]*scale));ih=max(2,round(im.shape[0]*scale))
    rgb=cv2.resize(im,(iw,ih),interpolation=cv2.INTER_AREA if scale<1 else cv2.INTER_LINEAR)
    alpha=cv2.resize(a,(iw,ih),interpolation=cv2.INTER_LINEAR).astype(np.float32)/255
    if flip:rgb=rgb[:,::-1];alpha=alpha[:,::-1];ax=im.shape[1]-ax
    l=round(x-ax*scale);u=round(y-ay*scale);r=l+iw;b=u+ih
    L,U,R,B=max(0,l),max(0,u),min(W,r),min(H,b)
    if L>=R or U>=B:return
    sw=max(3,height*.23);sh=max(1.5,height*.045)
    sx=max(0,int(x-2*sw));ex=min(W,int(x+2*sw+1));sy=max(0,int(y-3*sh));ey=min(H,int(y+3*sh+1))
    yy,xx=np.mgrid[sy:ey,sx:ex];shadow=.18*np.exp(-((xx-x)**2/sw**2+(yy-y)**2/sh**2))
    dst[sy:ey,sx:ex]=(dst[sy:ey,sx:ex]*(1-shadow[:,:,None])).astype(np.uint8)
    a=alpha[U-u:B-u,L-l:R-l,None];rgb=rgb[U-u:B-u,L-l:R-l].astype(np.float32)
    if external:
        lum=rgb.mean(axis=2,keepdims=True);rgb=np.clip((lum+(rgb-lum)*.64)*.82+12,0,255)
    dst[U:B,L:R]=np.clip(dst[U:B,L:R]*(1-a)+rgb*a,0,255).astype(np.uint8)
def phase_sample(tr,t):return tr[int(t*8)%len(tr)][1]
def height(y):return 31+(y-405)*.20
def actorframe(seq,t):return seq[max(0,int(t*12))%len(seq)]
# Authored score: procession, counter-procession, waiting room, shared gesture, empty crossing.
cmd=['ffmpeg','-y','-loglevel','warning','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r','24','-i','-','-an','-c:v','libx264','-crf','17','-preset','medium','-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/'film.mp4')]
p=subprocess.Popen(cmd,stdin=subprocess.PIPE)
for i in range(T):
    t=i/FPS;q=i%N;plate=city[q];result=plate.copy();jobs=[]
    if 2<=t<13.5:
        for j in range(7):
            start=2+j*.57
            if t<start:continue
            elapsed=t-start;x=443+elapsed*39
            if x>785:continue
            y=506-(x-443)*.047
            jobs.append((y,phase_sample(hero,elapsed+j*.13),x,height(y),hero[-1][1]['x']<hero[0][1]['x'],False))
    if 7<=t<18:
        for j in range(6):
            start=7+j*.72
            if t<start:continue
            elapsed=t-start;x=779-elapsed*36
            if x<510:continue
            y=450+(779-x)*.035
            jobs.append((y,phase_sample(second,elapsed+j*.12),x,height(y),second[-1][1]['x']>second[0][1]['x'],False))
    if reader and 9.75<=t<21:
        for j,x in enumerate([568,621,674]):
            if t<9.75+j*.85 or t>=21-j*.5:continue
            y=519-(x-568)*.045
            jobs.append((y,actorframe(reader,t-9.75+j*.23),x,height(y)*.88,False,True))
    if dancer and 15<=t<19.5:
        for j,x in enumerate([510,570,630,690,750]):
            y=480-(x-510)*.045
            jobs.append((y,actorframe(dancer,t-15+j*.10),x,height(y)*1.04,j%2==1,True))
    for y,part,x,h,flip,ext in sorted(jobs,key=lambda j:j[0]):place(result,part,x,y,h,flip,ext)
    nearest=min(detections,key=lambda z:abs(z-q))
    for part in detections[nearest]:
        x,y=part['x'],part['y'];l=round(x-part['ax']);u=round(y-part['ay']);h,w=part['a'].shape;r=l+w;b=u+h
        if l>=0 and u>=0 and r<=W and b<=H:
            a=part['a'].astype(np.float32)[:,:,None]/255
            result[u:b,l:r]=np.clip(result[u:b,l:r]*(1-a)+plate[u:b,l:r]*a,0,255).astype(np.uint8)
    if i in [168,300,420]:
        j=[168,300,420].index(i)+1;cv2.imwrite(str(OUT/f'still-{j}.jpg'),result,[cv2.IMWRITE_JPEG_QUALITY,95])
    if i==300:cv2.imwrite(str(OUT/'poster.jpg'),result,[cv2.IMWRITE_JPEG_QUALITY,95])
    p.stdin.write(result.tobytes())
p.stdin.close()
if p.wait():raise RuntimeError('Encode failed')
print('Right of way rendered',flush=True)
