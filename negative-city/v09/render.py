#!/usr/bin/env python3
"""Negative City v.09: offline film compositor. No reference material is used."""
import argparse, concurrent.futures, hashlib, json, math, os, re, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path
from urllib.error import HTTPError
from email.utils import parsedate_to_datetime
from datetime import datetime, timezone
from functools import lru_cache
import cv2
import numpy as np

ROOT=Path(__file__).resolve().parent
SPEC=json.loads((ROOT/'sources.json').read_text())
FPS=24
DURATION=78
W,H=1920,1080
CACHE=ROOT/'_cache'
OUT=ROOT/'rendered'
CACHE.mkdir(exist_ok=True); OUT.mkdir(exist_ok=True)
cv2.setNumThreads(2)
HEADERS={'User-Agent':'LifeAfterLogic-NegativeCity/1.0 (creative research, hello@lifeafterlogic.com)'}
def run(cmd, **kw):
    return subprocess.run(cmd,check=True,**kw)
def url_for(name):
    name=name.replace(' ','_')
    h=hashlib.md5(name.encode('utf-8')).hexdigest()
    return 'https://upload.wikimedia.org/wikipedia/commons/'+h[0]+'/'+h[:2]+'/'+urllib.parse.quote(name,safe="()'_.-")
def download(url,p):
    if p.exists() and p.stat().st_size>1000: return p
    req=urllib.request.Request(url,headers=HEADERS)
    tmp=p.with_suffix(p.suffix+'.part')
    for attempt in range(4):
        time.sleep(5)
        try:
            with urllib.request.urlopen(req,timeout=90) as r, tmp.open('wb') as f:
                while True:
                    b=r.read(1024*1024)
                    if not b: break
                    f.write(b)
            if tmp.stat().st_size<1000: raise ValueError('Media too small')
            tmp.replace(p); return p
        except Exception as e:
            if tmp.exists(): tmp.unlink()
            print('download',url,attempt,e,flush=True)
            if isinstance(e,HTTPError) and e.code not in (429,500,502,503,504):raise
            if attempt==3: raise
            delay=30*2**attempt
            if isinstance(e,HTTPError) and e.code==429:
                delay=120*2**attempt
                retry=e.headers.get('Retry-After')
                if retry:
                    try: delay=max(delay,float(retry))
                    except ValueError:
                        try:delay=max(delay,(parsedate_to_datetime(retry)-datetime.now(timezone.utc)).total_seconds())
                        except (ValueError,TypeError):pass
                if delay>600:raise RuntimeError('Provider requested longer cooldown; preserving downloads') from e
            print('Backing off for',round(delay),'seconds',flush=True)
            time.sleep(delay)
def ffprobe(p):
    return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(p)]))
def acquire(s):
    p=CACHE/(s['id']+'.webm')
    download(url_for(s['file']),p)
    info=ffprobe(p)
    v=next(x for x in info['streams'] if x['codec_type']=='video')
    print(s['id'],v['width'],v['height'],info['format'].get('duration'),flush=True)
    return s['id'],p
def norm(x): return np.clip(x,0,1)
def ease(x):
    x=float(np.clip(x,0,1)); return x*x*(3-2*x)
def mix(a,b,t): return np.array(a)*(1-t)+np.array(b)*t
def rect(x,y,w,h): return np.float32([[x,y],[x+w,y],[x+w,y+h],[x,y+h]])
def crop(x,y,w,h): return (x,y,w,h)
def poly(*points): return np.float32(points)
def q(*points): return np.float32(points)
def box(x,y,w,h): return rect(x,y,w,h)
class FrameStore:
    """Losslessly timed, high-quality JPEG decode cache; bounded in-memory frames."""
    def __init__(self,paths):
        self.paths=paths
    @lru_cache(maxsize=18)
    def read(self,i):
        f=cv2.imread(str(self.paths[i]),cv2.IMREAD_COLOR)
        if f is None:raise ValueError('Cannot decode cached frame '+str(self.paths[i]))
        return f
    def __getitem__(self,i):
        if np.isscalar(i):return self.read(int(i))
        return np.stack([self.read(int(j)) for j in i])

class Clip:
    def __init__(self,p,id):
        self.id=id
        v=next(x for x in ffprobe(p)['streams'] if x['codec_type']=='video')
        w,h=int(v['width']),int(v['height'])
        # 1280 px decode size, compressed frame cache to bound disk use.
        k=min(1,1600/max(w,h)); self.w=max(2,int(w*k)//2*2);self.h=max(2,int(h*k)//2*2)
        folder=CACHE/(id+'_frames')
        folder.mkdir(exist_ok=True)
        run(['ffmpeg','-hide_banner','-loglevel','error','-y','-threads','2','-i',str(p),'-an','-t','28','-vf',f'fps={FPS},scale={self.w}:{self.h}:flags=lanczos','-q:v','2','-threads','2',str(folder/'%06d.jpg')])
        paths=sorted(folder.glob('*.jpg'));n=len(paths)
        if n<12:raise ValueError('Not enough video frames: '+id)
        self.frames=FrameStore(paths);self.n=n
        self.bg=None
        if id=='ped':
            # The source is documented as a fixed-camera pedestrian scene. Use a temporal median,
            # then remove stationary background and retain coherent moving silhouettes.
            sample=np.array(self.frames[np.linspace(0,n-1,min(n,31),dtype=int)])
            self.bg=np.median(sample,axis=0).astype(np.uint8)
        print('decoded',id,n,self.w,self.h,flush=True)
    def at(self,t,loop=False):
        i=max(0,int(t*FPS))
        if loop: i=i%self.n
        return np.asarray(self.frames[min(i,self.n-1)])
    def matte(self,t):
        f=self.at(t)
        if self.bg is None: raise ValueError('No fixed-camera plate for '+self.id)
        index=min(self.n-1,max(0,int(t*FPS)))
        if hasattr(self,'mask_cache') and index in self.mask_cache:return self.mask_cache[index]
        if not hasattr(self,'mask_cache'):self.mask_cache={}
        diff=np.max(cv2.absdiff(f,self.bg),axis=2)
        motion=cv2.morphologyEx(np.uint8(diff>25)*255,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
        motion=cv2.morphologyEx(motion,cv2.MORPH_CLOSE,np.ones((5,3),np.uint8),iterations=1)
        if SEMANTIC is not None:
            # Semantic person prior suppresses shopfronts and static texture. Propagate nearby
            # keyframe probabilities using dense optical flow, then refine at native resolution.
            key=min(self.n-1,(index//3)*3)
            if not hasattr(self,'priors'):self.priors={}
            if key not in self.priors:self.priors[key]=person_prior(np.asarray(self.frames[key]))
            prob=self.priors[key]
            if key!=index:
                gray=lambda x:cv2.cvtColor(x,cv2.COLOR_BGR2GRAY)
                f0=cv2.resize(gray(np.asarray(self.frames[key])),(prob.shape[1],prob.shape[0]))
                f1=cv2.resize(gray(f),(prob.shape[1],prob.shape[0]))
                flow=cv2.calcOpticalFlowFarneback(f1,f0,None,.5,3,15,3,5,1.2,0)
                yy,xx=np.mgrid[:prob.shape[0],:prob.shape[1]].astype(np.float32)
                prob=cv2.remap(prob,xx+flow[:,:,0],yy+flow[:,:,1],cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
            prob=cv2.resize(prob,(self.w,self.h),interpolation=cv2.INTER_LINEAR)
            core=np.uint8(prob>.56)*255
            surround=cv2.dilate(core,np.ones((5,5),np.uint8))
            m=np.maximum(core,cv2.bitwise_and(np.uint8(prob>.27)*255,cv2.bitwise_and(motion,surround)))
        else:
            # Conservative fallback: tall coherent moving components only; do not fill
            # surrounding architectural contours or large connected areas.
            m=motion
        n,labels,stats,_=cv2.connectedComponentsWithStats(m)
        keep=np.zeros(n,np.uint8)
        for i in range(1,n):
            x,y,w,h,a=stats[i]
            if a>self.w*self.h*.0005 and h>self.h*.045 and w<self.w*.58 and h>w*.65:keep[i]=255
        m=keep[labels]
        m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8))
        m=cv2.GaussianBlur(m,(3,3),.55)
        self.mask_cache[index]=m
        if len(self.mask_cache)>190:self.mask_cache.pop(next(iter(self.mask_cache)))
        return m


SEMANTIC=None
def init_semantic():
    global SEMANTIC
    try:
        import torch
        from torchvision.models.segmentation import lraspp_mobilenet_v3_large, LRASPP_MobileNet_V3_Large_Weights
        torch.set_num_threads(2)
        net=lraspp_mobilenet_v3_large(weights=LRASPP_MobileNet_V3_Large_Weights.DEFAULT).eval()
        SEMANTIC=(torch,net)
        print('Semantic pedestrian masks: MobileNet LR-ASPP',flush=True)
    except Exception as e:
        print('Semantic model unavailable, conservative motion masks:',e,flush=True)
def person_prior(f):
    torch,net=SEMANTIC
    h,w=f.shape[:2]; k=min(1,640/w); w1=max(32,int(w*k)//32*32);h1=max(32,int(h*k)//32*32)
    rgb=cv2.resize(f[:,:,::-1],(w1,h1),interpolation=cv2.INTER_AREA).copy()
    x=torch.from_numpy(rgb).permute(2,0,1).float().div(255)
    x=(x-torch.tensor([.485,.456,.406])[:,None,None])/torch.tensor([.229,.224,.225])[:,None,None]
    with torch.inference_mode():p=net(x[None])['out'].softmax(1)[0,15].numpy()
    return p.astype(np.float32)


# Image-space mattes. Classes are Pascal VOC indices; retain the actual colour of the source.
from collections import OrderedDict
MASKS=OrderedDict()
def probabilities(clip, index, classes):
    key=(clip.id,index,tuple(classes))
    if key in MASKS:
        MASKS.move_to_end(key);return MASKS[key]
    torch,net=SEMANTIC
    f=np.asarray(clip.frames[index]);h,w=f.shape[:2];k=min(1,704/max(w,h))
    ww=max(32,round(w*k/16)*16);hh=max(32,round(h*k/16)*16)
    rgb=cv2.resize(f[:,:,::-1],(ww,hh),interpolation=cv2.INTER_AREA).copy()
    x=torch.from_numpy(rgb).permute(2,0,1).float().div(255)
    x=(x-torch.tensor([.485,.456,.406])[:,None,None])/torch.tensor([.229,.224,.225])[:,None,None]
    with torch.inference_mode(): prob=net(x[None])['out'].softmax(1)[0,list(classes)].sum(0).numpy().astype(np.float32)
    MASKS[key]=prob
    if len(MASKS)>120:MASKS.popitem(last=False)
    return prob
def subject_mask(clip,t,classes):
    if SEMANTIC is None or not hasattr(clip,'frames'):
        return clip.matte(t) if getattr(clip,'id','')=='ped' or not hasattr(clip,'frames') else np.zeros((clip.h,clip.w),np.uint8)
    idx=min(clip.n-1,max(0,round(t*FPS)));a=idx//3*3;b=min(clip.n-1,a+3)
    p=probabilities(clip,a,classes)
    if idx!=a and b>a:
        # Interpolate independently flow-warped keyframes instead of unwarped alpha blends.
        h,w=p.shape
        gray=lambda f:cv2.resize(cv2.cvtColor(f,cv2.COLOR_BGR2GRAY),(w,h),interpolation=cv2.INTER_AREA)
        current=gray(clip.frames[idx]);yy,xx=np.mgrid[:h,:w].astype(np.float32)
        def warp(i,prob):
            flow=cv2.calcOpticalFlowFarneback(current,gray(clip.frames[i]),None,.5,3,15,3,5,1.2,0)
            return cv2.remap(prob,xx+flow[:,:,0],yy+flow[:,:,1],cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
        u=(idx-a)/(b-a);p=warp(a,p)*(1-u)+warp(b,probabilities(clip,b,classes))*u
    p=cv2.resize(p,(clip.w,clip.h),interpolation=cv2.INTER_LINEAR)
    # Remove small isolated islands; do not fill holes between legs, wheels or people.
    support=np.uint8(p>.22)
    n,labels,stats,_=cv2.connectedComponentsWithStats(support)
    keep=np.zeros(n,np.uint8)
    for i in range(1,n):
        if stats[i,cv2.CC_STAT_AREA]>=max(40,clip.w*clip.h*.00012) and np.max(p[labels==i])>.46:keep[i]=1
    alpha=np.clip((p-.22)/.55,0,1);alpha=alpha*alpha*(3-2*alpha)*keep[labels]
    return np.uint8(alpha*255)
class FlatClip:
    # Forward original colour pixels; only alpha changes.
    def __init__(self,clip,classes):
        self.clip=clip;self.w=clip.w;self.h=clip.h;self.classes=classes
    def at(self,t,loop=False):return self.clip.at(t,loop)
    def matte(self,t):return subject_mask(self.clip,t,self.classes)

def flat(dst,clip,t,src,center,width,alpha=1,classes=None,mask=None,look='neutral',luma=None,mirror=False):
    """Image-space placement: aspect is calculated from the actual crop, never invented."""
    x,y,w,h=src;dh=width*W/H*(h*clip.h)/(w*clip.w)
    dest=box(center[0]-width/2,center[1]-dh/2,width,dh)
    c=FlatClip(clip,classes) if classes else clip
    compose(dst,c,t,src,dest,mask,classes is not None,alpha,mirror,look,False,False,luma)
    return dest
def aperture(x0,y0,x1,y1):
    return poly((x0,y0),(x1,y0),(x1,y1),(x0,y1))
def glow(dst,strength):
    # Optical diffusion only around the actual exposed photographic highlights.
    if strength<=0:return
    src=dst.astype(np.float32)/255.
    light=np.maximum(src-.71,0)*2.5
    s=max(1,W/1920)
    b=cv2.GaussianBlur(light,(0,0),2.2*s)+.55*cv2.GaussianBlur(light,(0,0),9*s)
    dst[:]=np.uint8(np.clip(src+b*strength,0,1)*255)

def grade(f,mode):
    # Photographic contrast with restrained amber highlights and olive greens.
    # Preserve real colours, deepen shadows; no tint or border in the black space.
    z=f.astype(np.float32)/255.
    lum=z[:,:,0]*.114+z[:,:,1]*.587+z[:,:,2]*.299
    y=np.clip((lum-.045)/.93,0,1)
    y=y*y*(3-2*y)*.22+y*.78
    chroma=z-lum[:,:,None]
    sat=.83 if mode=='night' else .94
    z=y[:,:,None]+chroma*sat
    if mode in ('sun','leaf'):
        highlight=np.clip((y-.25)/.75,0,1)[:,:,None]
        z=z*(1+highlight*np.array([-.14,.045,.105],np.float32))
    if mode=='leaf':
        z[:,:,1]*=1.075
    if mode=='night':
        z[:,:,0]*=.96;z[:,:,2]*=1.035
    return np.uint8(np.clip(z,0,1)*255)

def compose(dst,clip,t,src,dest,mask=None,matte=False,opacity=1,mirror=False,look='neutral',loop=False,fit=False,luma=None):
    """Crop source space, build a per-pixel alpha matte, project onto a world plane.
       Restrict warp to ROI for 1080p throughput."""
    if opacity<.003:return
    f=clip.at(t,loop)
    if matte: alpha=clip.matte(t)
    else: alpha=np.full(f.shape[:2],255,np.uint8)
    x,y,w,h=src
    if fit:
        # Keep natural subject proportions on upright plates, rather than squashing a full clip into a slit.
        p=np.asarray(dest)*np.array([W,H]); target=(np.linalg.norm(p[1]-p[0])+np.linalg.norm(p[2]-p[3]))/max(1e-6,np.linalg.norm(p[3]-p[0])+np.linalg.norm(p[2]-p[1]))
        ratio=w*clip.w/(h*clip.h)
        if ratio>target:
            new=w*target/ratio; x+=(w-new)*.5;w=new
        else:
            new=h*ratio/target;y+=(h-new)*.5;h=new
    x0=max(0,int(x*clip.w));y0=max(0,int(y*clip.h));x1=min(clip.w,max(x0+2,int((x+w)*clip.w)));y1=min(clip.h,max(y0+2,int((y+h)*clip.h)))
    f=f[y0:y1,x0:x1];alpha=alpha[y0:y1,x0:x1].copy()
    hh,ww=f.shape[:2]
    if mask is not None:
        m=np.zeros_like(alpha);cv2.fillPoly(m,[np.int32(mask*np.float32([ww-1,hh-1]))],255,lineType=cv2.LINE_AA)
        alpha=cv2.multiply(alpha,m,scale=1/255)
    if luma is not None:
        lum=cv2.cvtColor(f,cv2.COLOR_BGR2GRAY).astype(np.float32)
        low,high=luma; k=np.clip((lum-low)/max(1,high-low),0,1);k=k*k*(3-2*k)
        alpha=np.uint8(alpha.astype(np.float32)*k)
    if mirror:f=f[:,::-1];alpha=alpha[:,::-1]
    f=grade(f,look)
    pts=np.float32(dest)*np.float32([W,H])
    xx0=max(0,int(np.floor(pts[:,0].min()))-2);yy0=max(0,int(np.floor(pts[:,1].min()))-2)
    xx1=min(W,int(np.ceil(pts[:,0].max()))+3);yy1=min(H,int(np.ceil(pts[:,1].max()))+3)
    if xx1<=xx0 or yy1<=yy0:return
    target=pts-np.float32([xx0,yy0]);M=cv2.getPerspectiveTransform(np.float32([[0,0],[ww-1,0],[ww-1,hh-1],[0,hh-1]]),target)
    # Premultiplication before filtering prevents black/white fringes.
    a=alpha.astype(np.float32)/255*opacity; premul=f.astype(np.float32)*a[:,:,None]
    size=(xx1-xx0,yy1-yy0)
    col=cv2.warpPerspective(premul,M,size,flags=cv2.INTER_LINEAR)
    a=cv2.warpPerspective(a,M,size,flags=cv2.INTER_LINEAR)
    roi=dst[yy0:yy1,xx0:xx1]
    roi[:]=np.uint8(np.clip(col+roi.astype(np.float32)*(1-a[:,:,None]),0,255))





# V09: a unified visual system: registered photographs, specific masks, deliberate scale.
# The ground is cut from a camera's own image, not stretched into a simulated 3D panel.
NOMINAL=[0,6.4,13.1,19.5,26.0,32.5,39.0,46.5,53.0,60.0,67.0,73.0,78]
NAMES=['01 / The seam','02 / Parallel paths','03 / Through the city','04 / Garden','05 / Descent','06 / A small event','07 / Junction','08 / A passing train','09 / Rain','10 / The city becomes light','11 / Assembly','12 / Remaining']
CUES=[[0,1.1,2.9,4.6],[0,.8,2.5,4.4],[0,1.2,3.0,4.8],[0,1.3,3.2,4.9],[0,.9,2.5,4.6],[0,1.0,2.8,4.5],[0,.85,2.4,4.7,6.1],[0,1.1,2.8,4.7],[0,1.5,3.5,5.2],[0,.9,2.5,4.4,5.7],[0,.85,2.1,3.5,5.1],[0,1.0,2.7]]

def onset_grid(path):
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-t',str(DURATION),'-f','f32le','-ac','1','-ar','22050','-'])
    a=np.frombuffer(raw,np.float32); hop=220; n=1024; win=np.hanning(n)
    spec=[]
    for i in range(0,max(1,len(a)-n),hop):
        spec.append(np.abs(np.fft.rfft(a[i:i+n]*win)))
    z=np.log1p(np.array(spec)*7); flux=np.maximum(0,np.diff(z,axis=0,prepend=z[:1]))
    hz=np.arange(z.shape[1])*22050/n
    bands=np.stack([flux[:,(hz>=30)&(hz<190)].mean(1),flux[:,(hz>=190)&(hz<2400)].mean(1),flux[:,(hz>=2400)&(hz<8500)].mean(1)],axis=1)
    hits=[]
    for k in range(3):
        b=bands[:,k]; ref=max(float(np.percentile(b,78)),1e-5); prev=-999
        for i in range(2,len(b)-2):
            if b[i]>=max(b[i-2:i+3]) and b[i]>ref*1.17 and i-prev>12:
                hits.append((i*hop/22050,k,float(b[i]/ref)));prev=i
    return hits
def plan(hits):
    def snap(t,kind,tol=.28):
        q=[h for h in hits if h[1]==kind and abs(h[0]-t)<=tol]
        return min(q,key=lambda h:abs(h[0]-t)-min(h[2],4)*.025)[0] if q else t
    bounds=[0]+[snap(t,0,.35) for t in NOMINAL[1:-1]]+[DURATION]
    out=[]
    for i in range(len(NAMES)):
        st,en=bounds[i:i+2];c=[0]
        for j,t in enumerate(CUES[i][1:],1):
            v=snap(st+t,j%3,.30)-st
            c.append(max(c[-1]+.15,min(en-st-.12,v)))
        out.append({'name':NAMES[i],'start':st,'end':en,'cues':c})
    return out

def draw(t,clips,scenes):
    dst=np.zeros((H,W,3),np.uint8)
    i=next((i for i,s in enumerate(scenes) if t<s['end']),len(scenes)-1)
    s=scenes[i];l=t-s['start'];dur=s['end']-s['start'];u=norm(l/dur);cs=s['cues']
    # Layouts below are based on the actual v.08 footage review.
    # A plate's transform is always a uniform image-space scaling, never a skewed video card.
    def source_time(id,offset,age,speed=1):
        clip=clips[id]
        if hasattr(clip,'n'):
            available=clip.n/FPS-.10
            if id=='signal':return (offset+age*speed)%max(.1,available)
            offset=min(offset,max(0,available-dur*speed))
            speed=min(speed,max(.08,(available-offset)/max(.1,dur)))
        return max(0,offset+age*speed)
    def active(c,until=None):
        return l>=cs[c] and (until is None or l<cs[until])
    def R(a,b,c,d):return aperture(a,b,c,d)
    def P(*pts):return poly(*pts)
    def frame(id,c,center,width,offset=0,speed=.86,mask=None,look='sun',classes=None,luma=None,mirror=False,until=None,alpha=1,phase=None):
        if not active(c,until):return
        age=l if phase is None else l-cs[c]+phase
        tt=source_time(id,offset,age,speed)
        flat(dst,clips[id],tt,(0,0,1,1),center,width,alpha,classes,mask,look,luma,mirror)
    def detail(id,c,src,center,width,offset=0,speed=.84,mask=None,look='sun',luma=None,mirror=False,until=None,alpha=1):
        if not active(c,until):return
        tt=source_time(id,offset,l-cs[c],speed)
        flat(dst,clips[id],tt,src,center,width,alpha,None,mask,look,luma,mirror)
    def registered(id,c,center,width,offset=0,speed=.86,mask=None,look='sun',classes=None,mirror=False,until=None,alpha=1):
        # Identical transform and source timestamp across masks = pixel-perfect registration.
        frame(id,c,center,width,offset,speed,mask,look,classes,None,mirror,until,alpha)
    def pathmask(x=.5,top=.39,bottom=.93,near=.21,far=.035,curve=0):
        # An image-space cut along a physical route, with no extrusion or perspective warp.
        ys=np.linspace(top,bottom,12)
        edges=[]
        for side in [-1,1]:
            pp=[]
            for j,y in enumerate(ys):
                a=j/(len(ys)-1);cx=x+curve*np.sin(a*np.pi*.9)
                w=far+(near-far)*a**1.2
                pp.append((cx+side*w,y))
            edges.append(pp)
        return P(*(edges[0]+edges[1][::-1]))
    def floor_and_people(id,c,center,width,offset,mask,look='sun',mirror=False):
        registered(id,c,center,width,offset,mask=mask,look=look,mirror=mirror)
        registered(id,c,center,width,offset,mask=R(.04,.14,.96,.95),classes=(15,),look=look,mirror=mirror)
    if i==0:
        # One narrow path into a far-away city; additions stay on the same camera plane.
        C=(.50,.50);w=.67
        registered('tokyo',0,C,w,3,mask=pathmask(.49,.45,.99,.23,.018,-.035))
        registered('tokyo',1,C,w,3,mask=R(.41,.13,.57,.45))
        registered('tokyo',2,C,w,3,mask=P((.57,.47),(.65,.47),(.79,.98),(.66,.98)))
        detail('signal',3,(.08,.05,.84,.9),(.38,.48),.023,0,.8,luma=(25,80))
    elif i==1:
        # Two real walks in parallel, at one controlled scale. Open the space from the centre outwards.
        left=(.32,.51);right=(.68,.51);w=.37
        ground=P((.11,.77),(.89,.77),(.98,.96),(.02,.96))
        floor_and_people('ped',0,left,w,4,ground)
        floor_and_people('ped',1,right,w,5.4,ground,mirror=True)
        registered('ped',2,left,w,4,mask=R(.30,.24,.55,.77),until=3)
        registered('ped',2,right,w,5.4,mask=R(.30,.24,.55,.77),mirror=True,until=3)
        # Matched central seam, genuinely recorded paving, same height as both street edges.
        detail('cobbles',3,(.15,.78,.70,.16),(.50,.654),.17,2,.8,mask=P((0,.12),(1,.12),(.87,.90),(.13,.90)))
    elif i==2:
        # Crossing: one photographed scene becomes a single cross-shaped environment.
        C=(.5,.51);w=.69
        registered('cross',0,C,w,5,mask=P((.04,.74),(.96,.74),(.96,.93),(.04,.93)))
        registered('cross',1,C,w,5,mask=P((.39,.19),(.61,.19),(.61,.74),(.39,.74)))
        registered('cross',2,C,w,5,mask=R(.08,.42,.39,.74))
        registered('cross',2,C,w,5,mask=R(.61,.42,.92,.74))
        registered('cross',3,C,w,5,mask=R(.12,.18,.88,.93),classes=(15,2,7,14))
    elif i==3:
        # A green aperture; the foliage extends into a shared horizontal base, not a floating rectangle.
        C=(.50,.45);w=.45
        registered('trees',0,C,w,3,mask=R(.29,.06,.70,.86),look='leaf')
        registered('trees',1,C,w,3,mask=P((.08,.72),(.29,.72),(.29,.86),(.70,.86),(.70,.72),(.92,.72),(.92,.96),(.08,.96)),look='leaf')
        registered('trees',2,C,w,3,mask=R(.09,.15,.22,.72),look='leaf')
        registered('trees',2,C,w,3,mask=R(.77,.15,.90,.72),look='leaf')
        # One tiny human-scale counterpoint to the canopy; no duplicate crowd.
        detail('birds',3,(.05,.38,.90,.50),(.50,.74),.10,2,.72,mask=P((.06,.12),(.94,.12),(1,.88),(0,.88)))
    elif i==4:
        # Escalator: use the photographed vanishing point. Four openings from the same camera.
        C=(.50,.46);w=.39
        registered('stairs',0,C,w,7,mask=pathmask(.50,.13,.96,.40,.027,0))
        registered('stairs',1,C,w,7,mask=P((.06,.06),(.35,.06),(.43,.32),(.22,.72),(.06,.72)),until=3)
        registered('stairs',1,C,w,7,mask=P((.65,.06),(.94,.06),(.94,.72),(.78,.72),(.57,.32)),until=3)
        registered('stairs',2,C,w,9,mask=R(.36,.16,.64,.31),until=3)
        # Exact graphic-match into the bright vertical aperture of the train corridor.
        registered('hanoi',3,(.50,.47),.26,0,mask=R(.28,.04,.72,.92))
    elif i==5:
        # Small lives: hold a photographed bird on its own pavement; all other pixels are black.
        C=(.50,.48);w=.28
        registered('birds',0,C,w,3,mask=R(.13,.62,.87,.86),until=3)
        registered('birds',1,C,w,3,mask=R(.05,.05,.95,.94),classes=(3,),until=3)
        # A second, very small observation at the exact same baseline.
        registered('birds',2,(.76,.55),.13,5.1,mask=R(.12,.58,.88,.87),until=3)
        registered('birds',2,(.76,.55),.13,5.1,mask=R(.05,.06,.95,.95),classes=(3,),until=3)
        detail('rain',3,(.12,.10,.76,.80),(.50,.52),.18,4,.75,mask=P((.18,0),(.82,0),(1,.38),(.83,.84),(.49,1),(.14,.84),(0,.40)),look='leaf')
    elif i==6:
        # The hero junction. A single connected photograph, assembled in four sections.
        C=(.50,.49);w=.78
        registered('tokyo',0,C,w,10,mask=pathmask(.50,.35,.98,.34,.04,0))
        registered('tokyo',1,C,w,10,mask=P((.03,.13),(.31,.13),(.31,.43),(.39,.52),(.20,.79),(.03,.79)))
        registered('tokyo',2,C,w,10,mask=P((.69,.13),(.97,.13),(.97,.79),(.80,.79),(.61,.52),(.69,.43)))
        registered('tokyo',3,C,w,10,mask=R(.37,.06,.63,.35))
        # At the climax the left and right sections advance independently in time.
        registered('tokyo',4,C,w,13,mask=P((.03,.13),(.31,.13),(.31,.43),(.39,.52),(.20,.79),(.03,.79)))
        registered('tokyo',4,C,w,7,mask=P((.69,.13),(.97,.13),(.97,.79),(.80,.79),(.61,.52),(.69,.43)))
    elif i==7:
        # Real railway footage: tracks continue below an open horizon; no unrelated pasted-in people.
        C=(.50,.51);w=.69
        registered('east',0,C,w,2,mask=pathmask(.50,.40,.97,.38,.02,0))
        registered('east',1,C,w,2,mask=R(.27,.29,.73,.43))
        registered('east',2,C,w,2,mask=R(.11,.10,.31,.40),until=3)
        registered('east',2,C,w,2,mask=R(.69,.10,.89,.40),until=3)
        registered('hanoi',3,(.50,.43),.23,1,mask=R(.14,.10,.86,.91))
    elif i==8:
        # Reflective surfaces match each other by edge and movement; a pause in the urban rhythm.
        detail('water',0,(.03,.16,.94,.68),(.50,.55),.49,4,.74,mask=P((0,.18),(.35,.10),(.65,.10),(1,.18),(.76,.90),(.24,.90)),look='night')
        detail('fountain',1,(.05,.12,.90,.80),(.50,.37),.19,3,.75,luma=(65,150),look='sun',until=3)
        detail('rain',2,(.12,.10,.76,.82),(.22,.43),.13,6,.71,mask=R(.12,.06,.88,.94),look='leaf',until=3)
        detail('rain',2,(.12,.10,.76,.82),(.78,.43),.13,8,.71,mask=R(.12,.06,.88,.94),look='leaf',mirror=True,until=3)
        detail('water',3,(.24,.22,.52,.62),(.50,.50),.085,8,.68,luma=(65,155),look='night')
    elif i==9:
        # Black becomes part of the actual city photography: lights in a coherent expanding network.
        C=(.50,.51);w=.83
        frame('night',0,C,w,4,mask=pathmask(.44,.25,.98,.24,.06,.04),look='night',luma=(19,72))
        frame('night',1,C,w,4,mask=P((.08,.12),(.44,.12),(.44,.32),(.22,.68),(.08,.68)),look='night',luma=(18,64))
        frame('night',2,C,w,4,mask=P((.50,.12),(.92,.12),(.92,.78),(.67,.78),(.50,.44)),look='night',luma=(18,64))
        frame('night',3,C,w,7,mask=R(.27,.22,.73,.47),look='night',luma=(28,90))
        detail('dusk',4,(.05,.42,.90,.49),(.50,.69),.54,4,.82,mask=P((.05,.06),(.95,.06),(1,.73),(.85,.93),(.15,.93),(0,.73)),look='sun',luma=(20,65))
    elif i==10:
        # An architectural crescendo from one registered camera, not an accumulation of unrelated stock.
        C=(.50,.50);w=.79
        registered('cross',0,C,w,8,mask=pathmask(.50,.38,.97,.33,.035))
        registered('cross',1,C,w,8,mask=R(.10,.14,.35,.74))
        registered('cross',1,C,w,8,mask=R(.65,.14,.90,.74))
        registered('cross',2,C,w,8,mask=R(.35,.09,.65,.38))
        registered('cross',3,C,w,8,mask=R(.08,.12,.92,.95),classes=(15,2,7,14))
        # Time passes through the architectural openings in a coordinated sequence.
        registered('cross',4,C,w,11,mask=R(.10,.14,.35,.74))
        registered('cross',4,C,w,5,mask=R(.65,.14,.90,.74))
    else:
        # Return to the opening image, take pieces away rather than dimming the whole film.
        C=(.50,.50);w=.67
        registered('tokyo',0,C,w,15,mask=pathmask(.49,.45,.99,.23,.018,-.035),until=2)
        registered('tokyo',0,C,w,15,mask=R(.41,.13,.57,.45),until=1)
        detail('signal',1,(.08,.05,.84,.9),(.50,.46),.027,0,.8,luma=(23,70),alpha=1-ease((u-.73)/.27))
    if i in (4,8,9,11):glow(dst,.13)
    return dst

def pick_music():
    # Keep the successful soundtrack from v.05; use a different, longer edit of it.
    s=SPEC['music'];p=CACHE/'machina.oga';download(url_for(s['file']),p);return p,s
def prepare_music(path):
    # Choose an eventful 64-second window rather than automatically using the introduction.
    duration=float(ffprobe(path)['format']['duration'])
    if duration<DURATION:raise ValueError('Soundtrack shorter than film')
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-f','f32le','-ac','1','-ar','8000','-'])
    a=np.frombuffer(raw,np.float32);n=8000//10; b=a[:len(a)//n*n].reshape(-1,n)
    e=np.sqrt(np.mean(b*b,axis=1));d=np.maximum(0,np.diff(np.log1p(e*30),prepend=0))
    win=int(DURATION*10); candidates=range(0,max(1,len(e)-win+1),50)
    offset=max(candidates,key=lambda i: float(np.mean(d[i:i+win]))+.14*float(np.std(e[i:i+win])))/10
    result=CACHE/'score.wav'
    run(['ffmpeg','-v','error','-y','-ss',str(offset),'-i',str(path),'-t',str(DURATION),'-af',f'afade=t=in:d=0.55,afade=t=out:st={DURATION-2.0}:d=2,alimiter=limit=0.93','-ar','48000','-ac','2',str(result)])
    return result,offset
def self_test():
    # Validate compositing, homography, alpha and scene positions with deterministic test texture.
    class Fake:
        w,h=320,180
        def at(self,t,loop=False):
            a=np.zeros((180,320,3),np.uint8);a[:,:,1]=190;a[:,:,2]=90;return a
        def matte(self,t):
            a=np.zeros((180,320),np.uint8);cv2.circle(a,(160,90),44,255,-1);return a
    global W,H
    W,H=640,360
    f=np.zeros((H,W,3),np.uint8)
    compose(f,Fake(),0,crop(0,0,1,1),box(.25,.25,.5,.5),matte=True)
    assert f[180,320].max()>100 and f[0,0].max()==0 and f[95,165].max()==0
    p=plan([]);assert len(p)==len(NAMES) and p[-1]['end']==DURATION
    c={s['id']:Fake() for s in SPEC['sources']}
    for s in p:
        a=draw((s['start']+s['end'])/2,c,p)
        assert a.shape==(H,W,3) and a.max()>10 and np.mean(a.max(2)>10)<.92
    print('compositor, matte and all 12 scene tests passed',flush=True)
def main():
    global W,H
    parser=argparse.ArgumentParser();parser.add_argument('--self-test',action='store_true');parser.add_argument('--download-only',action='store_true');parser.add_argument('--width',type=int,default=1920);args=parser.parse_args()
    if args.self_test:self_test();return
    W=args.width;H=round(W*9/16/2)*2
    inputs=dict(acquire(s) for s in SPEC['sources'])
    if args.download_only:
        pick_music()
        print('All source footage and music downloaded',flush=True)
        return
    init_semantic()
    if SEMANTIC is None:raise RuntimeError('v.09 requires semantic subject masks; refusing to publish a degraded version')
    clips={id:Clip(p,id) for id,p in inputs.items()}
    soundtrack,credits=pick_music();sound,offset=prepare_music(soundtrack);hits=onset_grid(sound);scenes=plan(hits)
    print('soundtrack',credits['name'],'source offset',offset,'onsets',len(hits),flush=True)
    # Native H.264/AAC film, not a screen recording. All planes sampled on one timebase.
    target=OUT/'film.mp4';tmp=OUT/'film.tmp.mp4'
    cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-i',str(sound),'-c:v','libx264','-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-threads','3','-c:a','aac','-b:a','256k','-movflags','+faststart','-shortest',str(tmp)]
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    frames=[]
    review=[]
    try:
        for i in range(DURATION*FPS):
            t=i/FPS;f=draw(t,clips,scenes);proc.stdin.write(f.tobytes())
            if i%FPS==0:
                lit=float(np.mean(np.max(f,axis=2)>20));review.append({'t':t,'visibleFraction':round(lit,5)})
                print('render',i//FPS,'/',DURATION,'visible',round(lit,4),flush=True)
            if any(abs(t-(s['start']+(s['end']-s['start'])*frac))<.5/FPS for s in scenes for frac in (.23,.51,.81)):frames.append(cv2.resize(f,(480,270),interpolation=cv2.INTER_AREA))
    finally:
        proc.stdin.close();rc=proc.wait()
    if rc:raise RuntimeError('Encoder failed '+str(rc))
    if sum(v['visibleFraction']<.0004 for v in review)>9:raise ValueError('Excessive empty frames; refusing publication')
    tmp.replace(target);meta=ffprobe(target)
    if not any(x['codec_type']=='audio' for x in meta['streams']):raise ValueError('No audio')
    if abs(float(meta['format']['duration'])-DURATION)>.3:raise ValueError('Duration mismatch')
    if target.stat().st_size>90*1024**2:raise ValueError('Film exceeds repository limit')
    if len(frames)!=3*len(NAMES):raise ValueError('Incomplete contact sheet')
    while len(frames)%4:frames.append(np.zeros_like(frames[0]))
    sheet=np.vstack([np.hstack(frames[k:k+4]) for k in range(0,len(frames),4)])
    cv2.imwrite(str(OUT/'contact.jpg'),sheet,[cv2.IMWRITE_JPEG_QUALITY,87])
    cv2.imwrite(str(OUT/'poster.jpg'),frames[20],[cv2.IMWRITE_JPEG_QUALITY,92])
    (OUT/'manifest.json').write_text(json.dumps({'width':W,'height':H,'fps':FPS,'duration':DURATION,'music':credits,'excerptStart':offset,'onsets':len(hits),'semanticMask':SEMANTIC is not None,'scenes':scenes,'sourceCount':len(SPEC['sources']),'review':review,'bytes':target.stat().st_size},indent=2))
    print('complete',target.stat().st_size,flush=True)
if __name__=='__main__':main()
