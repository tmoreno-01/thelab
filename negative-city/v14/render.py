#!/usr/bin/env python3
"""Negative City v.14: offline film compositor. No reference material is used."""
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
DURATION=28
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
    idx=min(clip.n-1,max(0,int(t*FPS+1e-6)))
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









# Passage: one continuous visual proposition, rather than a montage of effects.
# Every shot is composed in native photographic coordinates. The same source
# time continues across each pair of shots; foreground bridges survive the cut.
NOMINAL=[0,5,9,13,17,23,28]
NAMES=['01 / A street','02 / The second clock','03 / The passage','04 / Approaching','05 / Crossing','06 / Return']
CUES=[[0,2.25,4],[0,1.5,3],[0,1.25,3],[0,1.75,3],[0,2,4.5],[0,2,4]]
def plan(hits=None):
    return [dict(name=n,start=NOMINAL[i],end=NOMINAL[i+1],cues=CUES[i]) for i,n in enumerate(NAMES)]

class Plate:
    def __init__(self,f,a):
        self.f=f;self.a=a;self.h,self.w=f.shape[:2]
    def at(self,t,loop=False):return self.f
    def matte(self,t):return self.a

def put(dst,f,a,center=(.5,.5),width=.78):
    c=Plate(f,a);dh=width*W/H*c.h/c.w
    compose(dst,c,0,(0,0,1,1),box(center[0]-width/2,center[1]-dh/2,width,dh),matte=True,look='sun')

def shape(cl,pts):
    a=np.zeros((cl.h,cl.w),np.uint8)
    cv2.fillPoly(a,[np.int32(np.array(pts)*[cl.w-1,cl.h-1])],255,lineType=cv2.LINE_AA)
    return a

@lru_cache(maxsize=32)
def complete(cl,k,classes):
    a=subject_mask(cl,k/FPS,classes)
    n,lab,stats,_=cv2.connectedComponentsWithStats(np.uint8(a>45))
    keep=np.zeros(n,np.uint8)
    for j,(x,y,w,h,area) in enumerate(stats[1:],1):
        if area<cl.w*cl.h*.00025 or h<cl.h*.04:continue
        if y<=2 or y+h>=cl.h-2 or x<=2 or x+w>=cl.w-2:continue
        keep[j]=1
    return a*cv2.dilate(keep[lab],np.ones((3,3),np.uint8))

def matte(cl,t,classes=(15,),whole=True):
    if not hasattr(cl,'n'):return cl.matte(t)
    k=min(cl.n-1,max(0,int(t*FPS)))
    return complete(cl,k,tuple(classes)) if whole else subject_mask(cl,k/FPS,tuple(classes))

def time_at(cl,t):
    return float(np.clip(t,0,max(0,getattr(cl,'n',FPS*30)/FPS-.1)))

# The ground masks follow specific features inspected in the source rushes.
# No simulated perspective, no separate pavement pasted underneath a cutout.
MUNICH=[(.09,.76),(.29,.76),(.29,.71),(.74,.71),(.74,.76),(.91,.76),(.91,.96),(.09,.96)]
ALLEY=[(.12,.77),(.36,.62),(.59,.48),(.75,.48),(.89,.68),(.94,.95),(.07,.95)]
TRAFFIC=[(.07,.95),(.07,.82),(.27,.72),(.42,.57),(.59,.57),(.76,.72),(.93,.82),(.93,.95)]
TOKYO=[(.10,.95),(.10,.80),(.29,.75),(.36,.66),(.65,.66),(.73,.75),(.90,.80),(.90,.95)]
CROSS=[(.08,.94),(.08,.79),(.29,.66),(.42,.54),(.63,.54),(.76,.64),(.92,.79),(.92,.94)]

def registered(dst,cl,t,ground,classes=(15,),extras=(),whole=True,center=(.5,.5),width=.78):
    t=time_at(cl,t);f=cl.at(t)
    a=shape(cl,ground)
    # The same timestamp and camera are used for both street and subject.
    a=np.maximum(a,matte(cl,t,classes,whole))
    put(dst,f,a,center,width)
    # Extra times share camera coordinates and have no separate ground.
    for lag in extras:
        tt=time_at(cl,t+lag)
        put(dst,cl.at(tt),matte(cl,tt,classes,True),center,width)
    # Actual present-time subjects occlude the earlier/later silhouettes.
    if extras:put(dst,f,matte(cl,t,classes,whole),center,width)

def draw(t,clips,scenes):
    dst=np.zeros((H,W,3),np.uint8)
    i=next((j for j,s in enumerate(scenes) if t<s['end']),len(scenes)-1)
    l=t-NOMINAL[i]
    if i==0:
        # Open with one coherent real street and let the people move naturally.
        # A second time enters without changing the frame or cutting off feet.
        c=clips['ped'];tt=time_at(c,3.1+t*.88)
        registered(dst,c,tt,MUNICH,extras=() if l<2.25 else (.8,))
    elif i==1:
        # Same shot, same motion, same framing. The edit happens inside the
        # street: remove architecture, then exchange one group's recorded time.
        c=clips['ped'];tt=time_at(c,3.1+t*.88);f=c.at(tt)
        ground=shape(c,MUNICH)
        current=matte(c,tt);later=time_at(c,tt+1.45);g=c.at(later)
        # The temporal cut is at a photographed seam, not an arbitrary new image.
        # Keep all subjects intact: assign each component to a side by its centroid.
        a=matte(c,later)
        def side(m,left):
            n,lab,st,cent=cv2.connectedComponentsWithStats(np.uint8(m>40))
            keep=np.zeros(n,np.uint8)
            for j in range(1,n):
                if (cent[j,0]<c.w*.5)==left:keep[j]=1
            return m*cv2.dilate(keep[lab],np.ones((3,3),np.uint8))
        if l<1.5:
            put(dst,f,np.maximum(ground,current))
        else:
            put(dst,f,ground)
            put(dst,g,side(a,True))
            put(dst,f,side(current,False))
    elif i==2:
        # Match the pavement line to an actual alley, then preserve its own
        # masonry opening and passing people. One composed scene, not panels.
        c=clips['delivery'];tt=time_at(c,1.8+l*.87);f=c.at(tt)
        a=shape(c,ALLEY)
        a=np.maximum(a,shape(c,[(.09,.28),(.21,.28),(.21,.61),(.38,.61),(.38,.66),(.15,.77),(.09,.77)]))
        a=np.maximum(a,matte(c,tt,(15,7),False))
        put(dst,f,a)
        # Foreground bridge: retain the real preceding walk across the cut,
        # then end that layer without fading. Source motion never restarts.
        if l<.42:
            q=clips['ped'];st=time_at(q,3.1+t*.88)
            put(dst,q.at(st),matte(q,st))
    elif i==3:
        # Graphic match from the alley's vanishing point to approaching buses.
        # A real bus front, its own roadway, and no unrelated overlays.
        c=clips['traffic'];tt=time_at(c,1.7+l*.9)
        registered(dst,c,tt,TRAFFIC,(6,7,14),whole=False)
    elif i==4:
        # The road opens into a single overhead crossing. The actual street
        # continues between its architectural shoulders; no stacked city cards.
        c=clips['tokyo'];tt=time_at(c,1.6+l*.88);f=c.at(tt)
        a=shape(c,TOKYO)
        a=np.maximum(a,shape(c,[(.10,.22),(.27,.22),(.27,.65),(.36,.66),(.29,.75),(.10,.80)]))
        a=np.maximum(a,shape(c,[(.73,.22),(.90,.22),(.90,.80),(.73,.75),(.65,.66),(.73,.65)]))
        # Independent time within the physically connected central crossing.
        if l>=2:
            g=c.at(time_at(c,tt+1.8))
            region=shape(c,[(.35,.66),(.65,.66),(.73,.75),(.87,.95),(.13,.95),(.27,.75)])
            f=np.where((region>127)[:,:,None],g,f)
        put(dst,f,a)
        # Actual people appear at street level in the latter part of this shot.
        # Their own original road/camera remains registered to them.
        if l>=4.5:
            dst[:]=0;c=clips['cross'];tt=time_at(c,7+(l-4.5)*.88)
            registered(dst,c,tt,CROSS,whole=True)
    else:
        # Resolve to the opening camera. No flickering, zooms, texture fills or
        # artificial crowd movement. A single time outlives the others.
        c=clips['ped'];tt=time_at(c,9.8+l*.88);f=c.at(tt)
        if l<2:
            registered(dst,c,tt,MUNICH,extras=(.8,))
        elif l<4:
            registered(dst,c,tt,MUNICH)
        else:
            put(dst,f,matte(c,tt))
    return dst

def soundtrack(inputs):
    # Sparse, phrase-led electroacoustic arrangement. Preserve field textures
    # rather than attaching a synthetic hit to every visual cut.
    sr=48000;n=DURATION*sr;out=np.zeros((n,2),np.float32)
    def load(id):
        raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(inputs[id]),'-t','24','-map','0:a:0','-ac','2','-ar',str(sr),'-f','f32le','-'])
        x=np.frombuffer(raw,np.float32).reshape(-1,2).copy()
        return x/max(.025,float(np.percentile(abs(x),97)))
    a=load('delivery');b=load('cobbles')
    def add(at,x,amp=1,pan=0):
        k=int(at*sr);m=min(len(x),n-k)
        if m<=0:return
        if x.ndim==1:x=np.column_stack([x,x])
        out[k:k+m]+=amp*x[:m]*np.array([math.sqrt(1-pan),math.sqrt(1+pan)])
    def cut(x,st,d):
        nn=int(d*sr);k=max(0,min(int(st*sr),len(x)-nn));z=x[k:k+nn].copy()
        f=min(len(z)//2,int(sr*.08))
        if f:z[:f]*=np.linspace(0,1,f)[:,None];z[-f:]*=np.linspace(1,0,f)[:,None]
        return z
    for j,(start,end) in enumerate(zip(NOMINAL,NOMINAL[1:])):
        d=end-start
        add(start,cut(a if j%2==0 else b,1+j*2.0,d+.2),.19,(-.15,.15)[j%2])
        x=np.arange(int(sr*(d+.25)))/sr
        env=(1-np.exp(-x*3))*np.exp(-x*.35)*np.clip((d+.25-x)*3,0,1)
        for k,f in enumerate([(110,164.81,220),(98,146.83,196),(82.41,123.47,164.81)][j%3]):
            tone=env*(np.sin(2*np.pi*f*x+.19*np.sin(2*np.pi*.37*x))+.12*np.sin(2*np.pi*f*2.003*x))
            add(start,tone,.055,(k-1)*.43)
    for j,t in enumerate([0,2.25,4,5,6.5,8,9,10.25,12,13,14.75,16,17,19,21.5,23,25,27]):
        z=cut(a if j%2 else b,1.4+(j%8)*.6,.22 if j%3 else .52)
        z[1:]=z[1:]-.89*z[:-1]
        add(t,z,.23 if j%3 else .36,(-.43,.31,.0)[j%3])
    for t in NOMINAL[:-1]:
        x=np.arange(int(sr*.5))/sr
        z=np.sin(2*np.pi*(44*x+1.0*(1-np.exp(-x*23))))*np.exp(-x*7)*(1-np.exp(-x*130))
        add(t,z,.26)
    out[-int(sr*.4):]*=np.linspace(1,0,int(sr*.4))[:,None]
    out=np.tanh(out*1.45)*.88
    import wave
    p=CACHE/'passage-score.wav'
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
    for at in NOMINAL[1:-1]:
        for dt in (-1/FPS,0,1/FPS,.4,.5):
            f=draw(at+dt,c,p)
            assert f.shape==(H,W,3) and np.isfinite(f).all()
    print('compositor, 6 scenes and edit boundaries passed',flush=True)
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
    if SEMANTIC is None:raise RuntimeError('v.14 requires semantic subject masks; refusing to publish a degraded version')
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
    cuts=[]
    cutindices={round(s*FPS)+d for s in NOMINAL[1:-1] for d in (-6,-1,0,1,6,12)}
    try:
        for i in range(DURATION*FPS):
            t=i/FPS;f=draw(t,clips,scenes);proc.stdin.write(f.tobytes())
            if i in cutindices:cuts.append(cv2.resize(f,(480,270),interpolation=cv2.INTER_AREA))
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
    cv2.imwrite(str(OUT/'cuts.jpg'),np.vstack([np.hstack(cuts[k:k+6]) for k in range(0,len(cuts),6)]),[cv2.IMWRITE_JPEG_QUALITY,90])
    cv2.imwrite(str(OUT/'contact.jpg'),sheet,[cv2.IMWRITE_JPEG_QUALITY,87])
    cv2.imwrite(str(OUT/'poster.jpg'),frames[1],[cv2.IMWRITE_JPEG_QUALITY,92])
    (OUT/'manifest.json').write_text(json.dumps({'width':W,'height':H,'fps':FPS,'duration':DURATION,'music':credits,'excerptStart':offset,'onsets':len(hits),'edit':'6 linked movements; registered continuity edit','semanticMask':SEMANTIC is not None,'scenes':scenes,'sourceCount':len(SPEC['sources']),'review':review,'bytes':target.stat().st_size},indent=2))
    print('complete',target.stat().st_size,flush=True)
if __name__=='__main__':main()
