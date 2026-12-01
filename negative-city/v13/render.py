#!/usr/bin/env python3
"""Negative City v.13: offline film compositor. No reference material is used."""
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
DURATION=32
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
        from torchvision.models.segmentation import deeplabv3_resnet50, DeepLabV3_ResNet50_Weights
        torch.set_num_threads(2)
        net=deeplabv3_resnet50(weights=DeepLabV3_ResNet50_Weights.DEFAULT).eval()
        SEMANTIC=(torch,net)
        print('Semantic pedestrian masks: DeepLabV3 ResNet50',flush=True)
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
    f=np.asarray(clip.frames[index]);h,w=f.shape[:2];k=min(1,640/max(w,h))
    ww=max(32,round(w*k/16)*16);hh=max(32,round(h*k/16)*16)
    rgb=cv2.resize(f[:,:,::-1],(ww,hh),interpolation=cv2.INTER_AREA).copy()
    x=torch.from_numpy(rgb).permute(2,0,1).float().div(255)
    x=(x-torch.tensor([.485,.456,.406])[:,None,None])/torch.tensor([.229,.224,.225])[:,None,None]
    with torch.inference_mode(): prob=net(x[None])['out'].softmax(1)[0,list(classes)].sum(0).numpy().astype(np.float32)
    MASKS[key]=prob
    if len(MASKS)>120:MASKS.popitem(last=False)
    return prob
def subject_mask(clip,t,classes):
    if not hasattr(clip,'frames'):return clip.matte(t)
    idx=min(clip.n-1,max(0,round(t*FPS)))
    return cached_subject_mask(clip,idx,tuple(classes))
@lru_cache(maxsize=36)
def cached_subject_mask(clip,idx,classes):
    t=idx/FPS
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
    # Guided edge refinement against the original luminance. Keep opaque interiors
    # and zero exterior; do not let a soft neural mask blur the whole person.
    guide=cv2.cvtColor(np.asarray(clip.frames[idx]),cv2.COLOR_BGR2GRAY).astype(np.float32)/255
    a=alpha.astype(np.float32)
    mean=lambda x:cv2.boxFilter(x,-1,(9,9),normalize=True)
    I=mean(guide);P=mean(a);cov=mean(guide*a)-I*P;var=mean(guide*guide)-I*I
    A=cov/(var+.002);B=P-A*I
    refined=np.clip(mean(A)*guide+mean(B),0,1)
    core=cv2.erode(np.uint8(a>.86),np.ones((3,3),np.uint8))
    support=cv2.dilate(np.uint8(a>.06),np.ones((5,5),np.uint8))
    return np.uint8(np.maximum(core,refined*support)*255)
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








# Phase: the city is a time field, not a stack of video cards.
# Scene boundaries have unequal durations, authored around the visual events.
NOMINAL=[0,3.5,7.5,11,14,18.5,22,26,29,32]
NAMES=['01 / Accumulation','02 / Countertime','03 / The crossing','04 / A train of moments','05 / Folded time','06 / Small lives','07 / Night current','08 / Collision','09 / Release']
CUES=[[0,1,2.5],[0,1,2,3],[0,.5,2],[0,.5,1.5],[0,1.5,3],[0,1,2.5],[0,1,2.5],[0,1,2],[0,1,2]]
def plan(hits=None):
    return [dict(name=n,start=NOMINAL[i],end=NOMINAL[i+1],cues=CUES[i]) for i,n in enumerate(NAMES)]

@lru_cache(maxsize=40)
def clean_mask(clip,frame,classes,whole):
    t=frame/FPS
    a=subject_mask(clip,t,classes)
    if not whole:return a
    # Reject cut-off foreground heads/bodies and edge debris. Preserve real full figures.
    n,lab,stats,_=cv2.connectedComponentsWithStats(np.uint8(a>45))
    keep=np.zeros(n,np.uint8)
    for j,(x,y,w,h,area) in enumerate(stats[1:],1):
        if x<3 or y<3 or x+w>=clip.w-3 or y+h>=clip.h-3:continue
        if area<clip.w*clip.h*.00045 or h<clip.h*.045:continue
        keep[j]=1
    m=cv2.dilate(keep[lab],np.ones((3,3),np.uint8))
    return a*m

def sample(clip,t,classes=None,whole=False):
    f=clip.at(t)
    if classes is None:return f,np.full(f.shape[:2],255,np.uint8)
    if not hasattr(clip,'n'):return f,clip.matte(t)
    idx=min(clip.n-1,max(0,int(t*FPS)))
    return f,clean_mask(clip,idx,tuple(classes),whole)

def merge(dst,alpha,src,a):
    # Source-space premultiplied compositing preserves silhouettes without ghosting.
    af=a.astype(np.float32)/255
    dst[:]=np.uint8(np.clip(src.astype(np.float32)*af[:,:,None]+dst.astype(np.float32)*(1-af[:,:,None]),0,255))
    alpha[:]=np.maximum(alpha,a)

class Plate:
    def __init__(self,f,a):
        self.f=f;self.a=a;self.h,self.w=f.shape[:2]
    def at(self,t,loop=False):return self.f
    def matte(self,t):return self.a

def put(dst,f,a,center,width,src=(0,0,1,1),look='neutral',mirror=False):
    c=Plate(f,a);x,y,w,h=src
    dh=width*W/H*h*c.h/(w*c.w)
    d=box(center[0]-width/2,center[1]-dh/2,width,dh)
    compose(dst,c,0,src,d,matte=True,mirror=mirror,look=look)

def time_field(clip,t,classes,axis=0,amount=1.2,bands=12,reverse=False,whole=False):
    # Different coordinates of one frame refer to different source times.
    # Use 6 temporal samples and assign narrow strips to them without blending.
    f0=clip.at(t);h,w=f0.shape[:2]
    f=np.zeros_like(f0);a=np.zeros((h,w),np.uint8)
    count=6
    phases=[.5-.5*math.cos(math.pi*j/(count-1)) for j in range(count)]
    if reverse:phases=phases[::-1]
    samples=[sample(clip,t+amount*u,classes,whole) for u in phases]
    for j in range(bands):
        pos=(j+.5)/bands
        # Two temporal waves flow across a single composition.
        q=.5+.5*math.sin(pos*math.pi*2-math.pi*.5)
        k=min(count-1,round(q*(count-1)))
        c,m=samples[k]
        if axis==0:
            u=round(j*w/bands);v=round((j+1)*w/bands)
            f[:,u:v]=c[:,u:v];a[:,u:v]=m[:,u:v]
        else:
            u=round(j*h/bands);v=round((j+1)*h/bands)
            f[u:v]=c[u:v];a[u:v]=m[u:v]
    return f,a

def draw(t,clips,scenes):
    dst=np.zeros((H,W,3),np.uint8)
    i=next((j for j,s in enumerate(scenes) if t<s['end']),len(scenes)-1)
    s=scenes[i];l=t-s['start'];dur=s['end']-s['start'];u=l/dur
    def st(id,off,age,speed):
        n=getattr(clips[id],'n',FPS*30)/FPS
        return max(0,min(n-.08,off+age*speed))
    def photo(id,src,center,width,off=0,speed=.9,mask=None,look='neutral',luma=None):
        flat(dst,clips[id],st(id,off,l,speed),src,center,width,1,None,mask,look,luma)
    def human(id,center,width,off=0,speed=.9,src=(0,0,1,1),classes=(15,),whole=True,mirror=False,look='sun'):
        f,a=sample(clips[id],st(id,off,l,speed),classes,whole)
        put(dst,f,a,center,width,src,look,mirror)
    def trace(id,center,width,off,offsets,classes=(15,),whole=True,look='sun'):
        cl=clips[id];f=np.zeros_like(cl.at(0));a=np.zeros(f.shape[:2],np.uint8)
        # Different moments share EXACT camera coordinates. No moved or scaled duplicate people.
        for lag in offsets:
            q,m=sample(cl,st(id,off,l,.86)+lag,classes,whole)
            merge(f,a,q,m)
        put(dst,f,a,center,width,look=look)
    def field(id,center,width,off,classes=None,axis=0,amount=1.5,bands=12,reverse=False,whole=False,look='neutral'):
        f,a=time_field(clips[id],st(id,off,l,.86),classes,axis,amount,bands,reverse,whole)
        put(dst,f,a,center,width,look=look)
    R=aperture
    if i==0:
        # Strong image from frame one: a crowd at separate moments shares the same ground.
        # First a narrow photographed pavement, then a dense time-exposure, then a single group.
        C=(.5,.52);w=.92
        photo('ped',(0,0,1,1),C,w,4.3,.86,R(.05,.77,.95,.93),'sun')
        if l<1:trace('ped',C,w,4.3,[0,1.35],look='sun')
        elif l<2.5:trace('ped',C,w,4.3,[0,.55,1.15,2.1],look='sun')
        else:human('ped',C,w,6.2,.86)
    elif i==1:
        # A central moving seam with different time directions. Both halves keep original scale.
        cl=clips['ped'];f=np.zeros_like(cl.at(0));a=np.zeros(f.shape[:2],np.uint8)
        w=cl.w; seam=int(w*(.50+.14*math.sin(l*math.pi*.65)))
        q,m=sample(cl,st('ped',2,l,1.0),(15,),True);f[:,:seam]=q[:,:seam];a[:,:seam]=m[:,:seam]
        q,m=sample(cl,st('ped',10.5,dur-l,.8),(15,),True);f[:,seam:]=q[:,seam:];a[:,seam:]=m[:,seam:]
        put(dst,f,a,(.5,.50),.92,look='sun')
        if l>=2:
            # The same seam divides a narrow photograph of pavement beneath the figures.
            photo('ped',(0,.87,1,.08),(.5,.855),.92,2,.9,look='sun')
    elif i==2:
        # Change perspective, not just scale: overhead crowd and street-level bodies meet
        # along one horizon. Preserve the moving subjects, keep the street camera intact.
        photo('tokyo',(.03,.30,.94,.60),(.5,.32),.72,3,.86,mask=poly((0,.11),(1,0),(1,.84),(0,1)))
        human('cross',(.5,.70),.84,7,.9,whole=True)
        if l>=2:field('cross',(.5,.70),.84,8,(15,),axis=0,amount=1.6,bands=14,whole=True)
    elif i==3:
        # Match horizontal moving traffic with one long rail movement.
        # Time strips are spatially registered; there are no floaty extrusions.
        photo('east',(.02,.16,.96,.68),(.5,.48),.91,1,.96,mask=R(0,.19,1,.77))
        if l>=.5:
            field('traffic',(.5,.66),.88,2,(7,6,14),axis=0,amount=1.5,bands=10,whole=False)
        if l>=1.5:
            photo('east',(.02,.18,.96,.62),(.5,.25),.66,6,.92,mask=R(0,.23,1,.67))
    elif i==4:
        # One shot becomes a moving time sculpture. Progressively increase the difference
        # between the top and bottom of the body, then cut back to the photographed people.
        if l<3.5:
            a=.7+1.8*min(1,l/2.5)
            field('ped',(.5,.5),.95,4,(15,),axis=1,amount=a,bands=22,whole=True)
            if l>=1.5:
                field('ped',(.5,.5),.95,7,(15,),axis=0,amount=1.6,bands=14,reverse=True,whole=True)
        else:human('ped',(.5,.5),.95,6,.92)
    elif i==5:
        # A quiet but visually dense interruption: real birds and their previous positions.
        # Distinct photographic ground, no footage-filled bodies.
        photo('birds',(.02,.55,.96,.43),(.5,.68),.60,1,.86,mask=R(.03,.16,.97,.88))
        trace('birds',(.5,.48),.60,1,[0,.50,1.20],(3,),False,'sun')
        if l>=1:photo('water',(.06,.20,.88,.60),(.5,.24),.50,3,.75,luma=(65,150))
        if l>=2.5:human('birds',(.5,.48),.60,2,.86,classes=(3,),whole=False)
    elif i==6:
        # Night is rendered as actual illuminated photographic matter.
        # A ribbon of independently clocked traffic crosses the lower horizon.
        field('night',(.5,.48),.85,5,None,axis=0,amount=2.1,bands=18,look='night')
        # Keep actual bright pixels, remove the rectangular night backdrop.
        lum=cv2.cvtColor(dst,cv2.COLOR_BGR2GRAY).astype(np.float32)
        a=np.clip((lum-12)/40,0,1);dst[:]=np.uint8(dst.astype(np.float32)*a[:,:,None])
        if l>=1:photo('dusk',(.02,.35,.96,.58),(.5,.73),.88,2,.9,luma=(26,85),look='night')
        if l>=2.5:human('ped',(.5,.50),.82,4.2,.9,look='night')
    elif i==7:
        # Climax: foreground people interrupt the temporal field, not a layer of transparent texture.
        # One wide crowd underneath, a second set of independent temporal slices above.
        trace('ped',(.5,.53),.93,5,[0,1.2,2.8],look='sun')
        if l>=1:field('cross',(.5,.48),.90,7,(15,),axis=0,amount=2.5,bands=20,whole=True)
        if l>=2:human('snow',(.80,.58),.38,0,.8,src=(.1,.05,.8,.9),whole=False,look='neutral')
    else:
        # Hold one real gesture; the other times are removed on precise cuts.
        if l<1:trace('ped',(.5,.52),.90,5,[0,.75,1.5,2.3],look='sun')
        elif l<2:trace('ped',(.5,.52),.90,5,[0,1.4],look='sun')
        else:human('ped',(.5,.52),.90,5,.9)
        if l>dur-.16:dst[:]=np.uint8(dst.astype(np.float32)*(1-ease((l-dur+.16)/.16)))
    return dst

def soundtrack(inputs):
    # An original, rhythmically articulated 120 BPM electronic study. Actual street
    # textures provide percussion, supported by a tuned sub and evolving tonal harmony.
    sr=48000;n=DURATION*sr;out=np.zeros((n,2),np.float32)
    def load(id):
        raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(inputs[id]),'-t','24','-map','0:a:0','-ac','2','-ar',str(sr),'-f','f32le','-'])
        a=np.frombuffer(raw,np.float32).reshape(-1,2).copy()
        a/=max(.025,float(np.percentile(abs(a),97)))
        return a
    a=load('delivery');b=load('cobbles')
    def add(at,x,amp=1,pan=0):
        k=int(at*sr);m=min(len(x),n-k)
        if m<=0:return
        if x.ndim==1:x=np.column_stack([x,x])
        out[k:k+m]+=amp*x[:m]*np.array([math.sqrt(1-pan),math.sqrt(1+pan)])
    def take(x,at,dur):
        nn=int(dur*sr);p=min(int(at*sr),max(0,len(x)-nn));z=x[p:p+nn].copy()
        f=min(len(z)//2,int(sr*.015))
        if f:z[:f]*=np.linspace(0,1,f)[:,None];z[-f:]*=np.linspace(1,0,f)[:,None]
        return z
    rng=np.random.default_rng(28)
    freq=lambda note:440*2**((note-69)/12)
    chords=[(38,45,53,57),(35,42,50,54),(36,43,51,55),(33,40,48,52),(38,45,53,57),(38,45,55,60)]
    for bar in range(16):
        t=bar*2;ch=chords[(bar//2)%len(chords)]
        # Two-bar evolving chords. Slight detuning gives a warm stereo field.
        if bar%2==0:
            x=np.arange(int(sr*3.9))/sr;env=np.minimum(1,x*2.7)*np.minimum(1,(3.9-x)*1.1)
            for j,note in enumerate(ch):
                f=freq(note+12);z=env*(np.sin(2*np.pi*f*x+.19*np.sin(x*2+j))+.24*np.sin(2*np.pi*f*2.004*x))
                add(t,z,.035,(j-1.5)*.43)
        for j,beat in enumerate(([0,1.25] if bar in (7,8) else [0,.75,1.5])):
            at=t+beat;x=np.arange(int(sr*.35))/sr
            kick=np.sin(2*np.pi*(44*x+2.2*(1-np.exp(-x*33))))*np.exp(-x*13)*(1-np.exp(-x*180))
            add(at,kick,.43 if j==0 else .28)
            f=freq(ch[0]-12+(7 if j==2 else 0));x=np.arange(int(sr*.40))/sr
            bass=np.sin(2*np.pi*f*x+.12*np.sin(2*np.pi*f*2*x))*np.minimum(1,x*100)*np.exp(-x*6)
            add(at,bass,.21)
        # Syncopated real-world percussion, with short spatial echoes.
        for j,beat in enumerate([.25,.5,1,1.375,1.75]):
            z=take(a if (j+bar)%2 else b,1.7+((j*3+bar*2)%10)*.49,.105 if j%2 else .22)
            z[1:]=z[1:]-.94*z[:-1]
            add(t+beat,z,.17 if j%2 else .30,(-.60,.38,.12)[j%3])
            add(t+beat+.1875,z,.035,.45 if j%2 else -.45)
        # Short pitched metallic phrases, not a generic amplitude pulse.
        if bar not in (7,8):
            for j,beat in enumerate([.5,1.375]):
                x=np.arange(int(sr*.65))/sr;f=freq(ch[(bar+j)%4]+24)
                z=np.sin(2*np.pi*f*x+1.8*np.sin(2*np.pi*f*2.71*x)*np.exp(-x*8))*np.exp(-x*6)*np.minimum(1,x*180)
                add(t+beat,z,.12,(-.4,.4)[j]);add(t+beat+.375,z,.032,(.4,-.4)[j])
        add(t,take(a if bar%2 else b,2+bar*.6,2),.045)
    for t in NOMINAL[:-1]:
        x=np.arange(int(sr*.42))/sr
        z=np.sin(2*np.pi*(49*x+1.4*(1-np.exp(-x*27))))*np.exp(-x*8)*(1-np.exp(-x*130))
        add(t,z,.17)
    # Final stop is deliberate. Soft limiter leaves headroom for the stereo image.
    out[:int(sr*.012)]*=np.linspace(0,1,int(sr*.012))[:,None]
    out[-int(sr*.30):]*=np.linspace(1,0,int(sr*.30))[:,None]
    out=np.tanh(out*1.35)*.88
    import wave
    p=CACHE/'phase-score.wav'
    with wave.open(str(p),'wb') as f:
        f.setnchannels(2);f.setsampwidth(2);f.setframerate(sr);f.writeframes(np.int16(out*32767).tobytes())
    return p

def rushes(clips):
    # Raw source frames before masks/colour: makes it possible to actually curate and revise.
    tiles=[]
    for id,cl in clips.items():
        for sec in (2,6,10):
            f=cv2.resize(cl.at(sec),(320,180),interpolation=cv2.INTER_AREA)
            tile=np.zeros((208,320,3),np.uint8);tile[:180]=f
            cv2.putText(tile,f'{id}  /  {sec:02d}s',(9,199),cv2.FONT_HERSHEY_SIMPLEX,.48,(230,230,230),1,cv2.LINE_AA)
            tiles.append(tile)
    cv2.imwrite(str(OUT/'rushes.jpg'),np.vstack([np.hstack(tiles[i:i+3]) for i in range(0,len(tiles),3)]),[cv2.IMWRITE_JPEG_QUALITY,90])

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
        assert a.shape==(H,W,3) and a.max()>10 and np.mean(a.max(2)>10)<.98
    f,a=time_field(Fake(),0,(15,),axis=1,bands=12)
    assert f.shape==(180,320,3) and a.max()==255
    print('compositor, time-field and all 9 scene tests passed',flush=True)
def main():
    global W,H
    parser=argparse.ArgumentParser();parser.add_argument('--self-test',action='store_true');parser.add_argument('--download-only',action='store_true');parser.add_argument('--width',type=int,default=1920);args=parser.parse_args()
    if args.self_test:self_test();return
    W=args.width;H=round(W*9/16/2)*2
    inputs=dict(acquire(s) for s in SPEC['sources'])
    if args.download_only:
        print('All source footage and music downloaded',flush=True)
        return
    init_semantic()
    if SEMANTIC is None:raise RuntimeError('v.13 requires semantic subject masks; refusing to publish a degraded version')
    clips={id:Clip(p,id) for id,p in inputs.items()}
    rushes(clips)
    sound=soundtrack(inputs);credits=SPEC['music'];offset=0;hits=[];scenes=plan()
    print('soundtrack',credits['name'],'authored timeline',flush=True)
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
    if sum(v['visibleFraction']<.0004 for v in review)>2:raise ValueError('Excessive empty frames; refusing publication')
    tmp.replace(target);meta=ffprobe(target)
    if not any(x['codec_type']=='audio' for x in meta['streams']):raise ValueError('No audio')
    if abs(float(meta['format']['duration'])-DURATION)>.3:raise ValueError('Duration mismatch')
    if target.stat().st_size>90*1024**2:raise ValueError('Film exceeds repository limit')
    if len(frames)!=3*len(NAMES):raise ValueError('Incomplete contact sheet')
    while len(frames)%4:frames.append(np.zeros_like(frames[0]))
    sheet=np.vstack([np.hstack(frames[k:k+4]) for k in range(0,len(frames),4)])
    cv2.imwrite(str(OUT/'contact.jpg'),sheet,[cv2.IMWRITE_JPEG_QUALITY,87])
    cv2.imwrite(str(OUT/'poster.jpg'),frames[4],[cv2.IMWRITE_JPEG_QUALITY,92])
    (OUT/'manifest.json').write_text(json.dumps({'width':W,'height':H,'fps':FPS,'duration':DURATION,'music':credits,'excerptStart':offset,'onsets':len(hits),'edit':'9 unequal movements; spatial time field','semanticMask':SEMANTIC is not None,'scenes':scenes,'sourceCount':len(SPEC['sources']),'review':review,'bytes':target.stat().st_size},indent=2))
    print('complete',target.stat().st_size,flush=True)
if __name__=='__main__':main()
