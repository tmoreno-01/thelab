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
'dancer':'https://videos.pexels.com/video-files/5362370/5362370-uhd_3840_2160_25fps.mp4',
'performer':'https://videos.pexels.com/video-files/31916831/13595910_3840_2160_60fps.mp4'}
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
W,H=1280,720; FPS=24; T=18*FPS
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
city=decode('city',24,1280,13)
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
# Street/sidewalk segmentation gives grounded staging regions rather than screen-space guesses.
model_id='nvidia/segformer-b0-finetuned-cityscapes-1024-1024'
processor=SegformerImageProcessor.from_pretrained(model_id)
model=SegformerForSemanticSegmentation.from_pretrained(model_id).eval()
def labels(im):
    rgb=cv2.cvtColor(im,cv2.COLOR_BGR2RGB)
    inp=processor(images=Image.fromarray(rgb),return_tensors='pt',size={'height':512,'width':768})
    with torch.inference_mode(): logits=model(**inp).logits
    return torch.nn.functional.interpolate(logits,size=(H,W),mode='bilinear',align_corners=False).argmax(1)[0].numpy().astype(np.uint8)
semantic=labels(city[N//2])
road=(semantic==0).astype(np.uint8);walk=(semantic==1).astype(np.uint8)
surface=(road|walk).astype(np.uint8)
depth=cv2.distanceTransform(surface,cv2.DIST_L2,5)
# Select distinct, well-separated performance marks at three depths. No position on building facades.
def mark(tx,ty,used,prefer_road=False):
    yy,xx=np.indices((H,W)); valid=(depth>8)&(yy>H*.24)&(yy<H*.94)&(xx>W*.06)&(xx<W*.94)
    if prefer_road and np.count_nonzero(valid&(road>0))>1000:valid&=(road>0)
    for x,y in used:valid&=((xx-x)**2+(yy-y)**2>70**2)
    if not valid.any():raise RuntimeError('No valid staging area in plate')
    score=((xx-tx*W)/W)**2+((yy-ty*H)/H)**2-.0001*np.minimum(depth,35)
    score[~valid]=1e6;y,x=np.unravel_index(np.argmin(score),score.shape)
    return int(x),int(y)
marks=[]
for x,y in [(.46,.64),(.29,.69),(.57,.72),(.72,.59),(.36,.46),(.65,.85),(.15,.82),(.83,.75)]:
    marks.append(mark(x,y,marks,True))
print('Ground marks',marks,flush=True)
# Full-subject photographic mattes. U2Net handles props as well as people.
session=new_session('u2netp',providers=['CPUExecutionProvider'])
def matte_actor(name,seconds):
    frames=decode(name,12,768,seconds)
    rgba=[];bounds=[]
    for i,im in enumerate(frames):
        if name=='performer':
            b,g,r=cv2.split(im.astype(np.float32))
            excess=g-np.maximum(r,b)
            alpha=(255*np.clip((26-excess)/20,0,1)).astype(np.uint8)
            # Remove spill but preserve the filmed luminance.
            im=im.copy();im[:,:,1]=np.minimum(g,np.maximum(r,b)+18).astype(np.uint8)
        else:
            pil=Image.fromarray(cv2.cvtColor(im,cv2.COLOR_BGR2RGB))
            alpha=np.asarray(remove(pil,session=session,only_mask=True)).copy()
        alpha[alpha<15]=0
        mask=(alpha>105).astype(np.uint8)
        count,lab,stats,_=cv2.connectedComponentsWithStats(mask)
        if count<2:continue
        j=1+np.argmax(stats[1:,4])
        x,y,w,h,a=stats[j]
        if a<600 or h<30:continue
        keep=np.zeros_like(alpha);pad=12
        x0=max(0,x-pad);y0=max(0,y-pad);x1=min(im.shape[1],x+w+pad);y1=min(im.shape[0],y+h+pad)
        keep[y0:y1,x0:x1]=255
        alpha=cv2.bitwise_and(alpha,keep)
        rgba.append((im,alpha));bounds.append((x,y,w,h))
    if len(rgba)<12:raise RuntimeError('Could not isolate '+name)
    # A stable global crop retains body movement instead of scaling every pose.
    b=np.array(bounds);x0=max(0,int(np.min(b[:,0]))-6);y0=max(0,int(np.min(b[:,1]))-6)
    x1=min(rgba[0][0].shape[1],int(np.max(b[:,0]+b[:,2]))+6);y1=min(rgba[0][0].shape[0],int(np.max(b[:,1]+b[:,3]))+6)
    out=[]
    for (im,a),(x,y,w,h) in zip(rgba,bounds):
        out.append((im[y0:y1,x0:x1],a[y0:y1,x0:x1],float(x+w*.5-x0),float(y+h-y0)))
    # Robust stable height: head/foot framing doesn't pump with dance movement.
    return out,max(32,float(np.percentile(b[:,3],80)))
actors={name:matte_actor(name,sec) for name,sec in [('reader',8),('dancer',6),('performer',8)]}
# Foreground vehicle/person occlusion masks sampled every 12 frames; never paint over a moving bus.
occ={}
for i in range(0,N,12):
    lab=labels(city[i]);occ[i]=np.isin(lab,[11,12,13,14,15,16,17,18]).astype(np.uint8)*255
# Actor scale derived from visible perspective and sampled real pedestrian component heights.
n,lab,st,cent=cv2.connectedComponentsWithStats((semantic==11).astype(np.uint8))
samples=[(float(cent[j,1]),float(st[j,3])) for j in range(1,n) if 7<=st[j,3]<=100 and st[j,4]>15]
def height_at(y):
    if samples:
        a=sorted(samples,key=lambda p:abs(p[0]-y))[:5]
        return float(np.clip(np.median([h*max(.55,min(1.6,(y+80)/(cy+80))) for cy,h in a]),18,78))
    return 16+36*(y/H)**1.5
def ease(x):x=np.clip(x,0,1);return x*x*(3-2*x)
def ping(x,n):
    p=x%(2*n-2);return int(p if p<n else 2*n-2-p)
def composite(dst,kind,t,mark,scale,phase,flip=False):
    seq,refh=actors[kind];im,alpha,ax,ay=seq[ping((t+phase)*12,len(seq))]
    x,y=mark; factor=height_at(y)*scale/refh
    iw=max(2,round(im.shape[1]*factor));ih=max(2,round(im.shape[0]*factor))
    rgb=cv2.resize(im,(iw,ih),interpolation=cv2.INTER_AREA if factor<1 else cv2.INTER_CUBIC)
    a=cv2.resize(alpha,(iw,ih),interpolation=cv2.INTER_LINEAR).astype(np.float32)/255
    if flip:rgb=rgb[:,::-1];a=a[:,::-1];ax=im.shape[1]-ax
    x0=round(x-ax*factor);y0=round(y-ay*factor);x1=x0+iw;y1=y0+ih
    l=max(0,x0);r=min(W,x1);u=max(0,y0);d=min(H,y1)
    if l>=r or u>=d:return
    # Soft contact shadow, kept local to the ground. The actors themselves remain opaque.
    sw=max(3,round(height_at(y)*scale*.33));sh=max(2,round(sw*.24))
    sx0=max(0,x-2*sw);sx1=min(W,x+2*sw+1);sy0=max(0,y-3*sh);sy1=min(H,y+3*sh+1)
    yy,xx=np.mgrid[sy0:sy1,sx0:sx1];shadow=.27*np.exp(-((xx-x-sw*.15)**2/(sw*sw)+(yy-y)**2/(sh*sh)))
    dst[sy0:sy1,sx0:sx1]=(dst[sy0:sy1,sx0:sx1]*(1-shadow[:,:,None])).astype(np.uint8)
    aa=a[u-y0:d-y0,l-x0:r-x0,None];rgb=rgb[u-y0:d-y0,l-x0:r-x0].astype(np.float32)
    lum=rgb.mean(axis=2,keepdims=True);rgb=lum+(rgb-lum)*.72
    rgb=np.clip(rgb*.91+9,0,255)
    dst[u:d,l:r]=np.clip(dst[u:d,l:r]*(1-aa)+rgb*aa,0,255).astype(np.uint8)
# Explicit editing score: staged appearances, staggered duplication, a static reader, changing performer scale.
# Hard in-scene edits are intentional, not dissolve transitions. Keep the architecture and base traffic continuous.
events=[
('reader',0,0,18,1.08,0,False),
('dancer',1,1.0,15.5,1.18,0,False),
('dancer',2,3.5,15.5,1.12,.6,True),
('dancer',3,5.0,14.0,1.08,1.25,False),
('dancer',4,6.5,13.2,1.12,1.8,True),
('performer',5,2.8,16.5,1.38,0,False),
('performer',6,7.5,12.5,2.35,1.3,True),
('reader',7,9.0,15.5,1.05,2.1,True)]
cmd=['ffmpeg','-y','-loglevel','warning','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r','24','-i','-','-an','-c:v','libx264','-crf','17','-preset','medium','-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/'film.mp4')]
p=subprocess.Popen(cmd,stdin=subprocess.PIPE)
for i in range(T):
    t=i/FPS
    # Smooth return to the original architectural plate at the loop boundary.
    q=int((N-1)*(.5-.5*math.cos(2*math.pi*i/T)))
    raw=city[q];result=raw.copy()
    for kind,j,start,end,scale,phase,flip in sorted(events,key=lambda e:marks[e[1]][1]):
        if start<=t<end:
            x,y=marks[j]
            # Local deliberate displacement of the ensemble, not drifting floating cutouts.
            if kind=='performer' and j==5:x+=round(9*math.sin(t*.7))
            composite(result,kind,t,(x,y),scale,phase,flip)
    # Real foreground subjects occlude inserted performers; leave architecture undisturbed.
    k=min(occ,key=lambda z:abs(z-q));m=cv2.GaussianBlur(occ[k],(5,5),.8).astype(np.float32)/255
    result=np.clip(result*(1-m[:,:,None])+raw*m[:,:,None],0,255).astype(np.uint8)
    # Restrained documentary grade.
    lum=cv2.cvtColor(result,cv2.COLOR_BGR2GRAY)[:,:,None].astype(np.float32)
    result=np.clip((lum+(result-lum)*.87)*.98+2,0,255).astype(np.uint8)
    if i in [96,216,312]:
        j=[96,216,312].index(i)+1;cv2.imwrite(str(OUT/f'still-{j}.jpg'),result,[cv2.IMWRITE_JPEG_QUALITY,94])
    if i==216:cv2.imwrite(str(OUT/'poster.jpg'),result,[cv2.IMWRITE_JPEG_QUALITY,94])
    p.stdin.write(result.tobytes())
p.stdin.close()
if p.wait()!=0:raise RuntimeError('Encoding failed')
print('Public rehearsal rendered',flush=True)
