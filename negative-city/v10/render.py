#!/usr/bin/env python3
"""Negative City v.10: offline film compositor. No reference material is used."""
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
DURATION=68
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


# Subject-level casting. The matte is derived from actual footage, not a generated figure.
# Track complete silhouettes at 6 Hz; render original moving pixels at 24 Hz.
CAST={}
def track_components(clip,t):
    idx=min(clip.n-1,round(t*FPS))
    p=probabilities(clip,idx,(15,))
    h,w=p.shape
    mask=np.uint8(p>.42)
    n,labels,stats,_=cv2.connectedComponentsWithStats(mask)
    boxes=[]
    for x,y,bw,bh,area in stats[1:]:
        if x<3 or y<3 or x+bw>w-3 or y+bh>h-3:continue
        if bh<.105*h or bh>.76*h or bw<.025*w or bw/bh>1.03 or bw/bh<.16:continue
        if area/(bw*bh)<.23:continue
        boxes.append(np.array([x/w,y/h,bw/w,bh/h],np.float32))
    return boxes

def build_cast(clip):
    tracks=[];ongoing=[]
    for idx in range(0,clip.n,4):
        t=idx/FPS;boxes=track_components(clip,t);pairs=[]
        for j,tr in enumerate(ongoing):
            a=tr[-1][1]
            if t-tr[-1][0]>.36:continue
            for k,b in enumerate(boxes):
                ca=a[:2]+a[2:]/2;cb=b[:2]+b[2:]/2
                d=np.linalg.norm((ca-cb)*[1,.8]);ratio=max(a[3],b[3])/max(.001,min(a[3],b[3]))
                if d<.095 and ratio<1.50:pairs.append((d+.055*abs(np.log(ratio)),j,k))
        used=set();assigned=set()
        for _,j,k in sorted(pairs):
            if j in assigned or k in used:continue
            ongoing[j].append((t,boxes[k]));assigned.add(j);used.add(k)
        for k,b in enumerate(boxes):
            if k not in used:ongoing.append([(t,b)])
        live=[]
        for tr in ongoing:
            if t-tr[-1][0]>.36:tracks.append(tr)
            else:live.append(tr)
        ongoing=live
    tracks+=ongoing
    result=[]
    for tr in tracks:
        if len(tr)<9:continue
        # Split longer tracks into natural gestures; never loop a walk in place.
        for j in range(0,max(1,len(tr)-8),max(9,min(24,len(tr)-1))):
            sub=tr[j:j+30]
            if len(sub)<9:continue
            times=np.array([a for a,b in sub]);boxes=np.array([b for a,b in sub])
            span=times[-1]-times[0]
            if span<1.25:continue
            # Median filters suppress detector jitter without removing the original movement.
            sm=boxes.copy()
            for k in range(len(boxes)):sm[k]=np.median(boxes[max(0,k-1):k+2],axis=0)
            height=float(np.median(sm[:,3]))
            feet=sm[:,1]+sm[:,3];cx=sm[:,0]+sm[:,2]*.5
            if np.max(np.abs(np.diff(cx)))>.14 or np.max(np.abs(np.diff(feet)))>.16:continue
            score=span+height*3.5-2*np.std(sm[:,3])/max(height,.001)
            result.append(dict(clip=clip,times=times,boxes=sm,height=height,score=score))
    result.sort(key=lambda z:z['score'],reverse=True)
    print('Cast',clip.id,len(result),'usable moving silhouettes',flush=True)
    return result

def sample_actor(track,elapsed):
    clip=track['clip'];times=track['times'];boxes=track['boxes']
    tt=times[0]+elapsed
    if tt>times[-1]:return None
    b=np.array([np.interp(tt,times,boxes[:,i]) for i in range(4)])
    x,y,w,h=b
    # Use a padded, moving window and keep only the connected person near its centre.
    x0=max(0,int((x-w*.18)*clip.w));x1=min(clip.w,int((x+w*1.18)*clip.w)+1)
    y0=max(0,int((y-h*.08)*clip.h));y1=min(clip.h,int((y+h*1.10)*clip.h)+1)
    f=clip.at(tt)[y0:y1,x0:x1]
    a=subject_mask(clip,tt,(15,))[y0:y1,x0:x1]
    if not f.size or a.max()<50:return None
    n,labels,stats,cent=cv2.connectedComponentsWithStats(np.uint8(a>40))
    if n<=1:return None
    target=np.array([(x+w*.5)*clip.w-x0,(y+h*.53)*clip.h-y0])
    k=min(range(1,n),key=lambda j:np.linalg.norm((cent[j]-target)/[max(1,w*clip.w),max(1,h*clip.h)])-.07*np.log1p(stats[j,4]))
    keep=np.uint8(labels==k)
    keep=cv2.dilate(keep,np.ones((3,3),np.uint8))
    a=a*keep
    return f,a,b,(x0,y0)

def actor(dst,bank,index,age,start,end,ground,height,mirror=False,speed=.93,look='sun'):
    # Each appearance is a distinct finite take. Walk continues after the musical cue.
    tracks=CAST.get(bank,[])
    if not tracks or age<0:return
    tr=tracks[index%len(tracks)]
    span=tr['times'][-1]-tr['times'][0]
    length=span/max(.1,speed)
    if age>=length:return
    data=sample_actor(tr,age*speed)
    if data is None:return
    f,a,b,origin=data;clip=tr['clip'];x,y,w,h=b
    u=age/length
    # One fixed scale for this shot; use observed feet to anchor the cropped image.
    s=height*H/(tr['height']*clip.h)
    xfoot=(x+w*.5)*clip.w-origin[0];yfoot=(y+h)*clip.h-origin[1]
    if mirror:f=f[:,::-1];a=a[:,::-1];xfoot=f.shape[1]-xfoot
    px=(start+(end-start)*u)*W
    # Keep a little of the observed vertical motion, without drifting off the stage.
    base=float(np.median(tr['boxes'][:,1]+tr['boxes'][:,3]))
    py=ground*H+np.clip((y+h-base)*clip.h*s,-H*.012,H*.012)
    xx=int(round(px-xfoot*s));yy=int(round(py-yfoot*s))
    ww=max(1,int(round(f.shape[1]*s)));hh=max(1,int(round(f.shape[0]*s)))
    # Premultiply before resampling; no edge halo, no rectangular background.
    a=a.astype(np.float32)/255
    f=grade(f,look).astype(np.float32)*a[:,:,None]
    a=cv2.resize(a,(ww,hh),interpolation=cv2.INTER_LINEAR)
    f=cv2.resize(f,(ww,hh),interpolation=cv2.INTER_LINEAR)
    # Deliberate clean editorial entry/exit, short enough not to look like an audio pulse.
    opacity=min(1,age/.09,(length-age)/.12)
    x0=max(0,xx);x1=min(W,xx+ww);y0=max(0,yy);y1=min(H,yy+hh)
    if x1<=x0 or y1<=y0:return
    col=f[y0-yy:y1-yy,x0-xx:x1-xx]*opacity
    alpha=a[y0-yy:y1-yy,x0-xx:x1-xx,None]*opacity
    roi=dst[y0:y1,x0:x1]
    roi[:]=np.uint8(np.clip(col+roi.astype(np.float32)*(1-alpha),0,255))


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






# People are the recurring visual motif, not a layer tacked onto a city montage.
NOMINAL=[0,6.3,13.0,20.0,27.3,34.0,40.5,47.3,54.5,61.0,68]
NAMES=['01 / First passage','02 / Double street','03 / Procession','04 / A change of scale','05 / The garden','06 / Passing through','07 / Counterpoint','08 / Crossing at night','09 / The gathering','10 / Exit']
CUES=[[0,.85,2.35,4.35],[0,.8,2.5,4.5],[0,.6,1.9,3.3,5.4],[0,1.1,2.7,4.9],[0,1.15,2.9,4.8],[0,.75,2.4,4.4],[0,.85,2.3,4.5],[0,1.0,2.8,4.9],[0,.65,1.6,2.9,4.3,5.5],[0,.8,2.6,4.5]]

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
    i=next((j for j,s in enumerate(scenes) if t<s['end']),len(scenes)-1)
    s=scenes[i];l=t-s['start'];dur=s['end']-s['start'];u=norm(l/dur);cs=s['cues']
    def P(*pts):return poly(*pts)
    def R(a,b,c,d):return aperture(a,b,c,d)
    def st(id,offset,age,speed):
        clip=clips[id]
        if hasattr(clip,'n'):
            available=clip.n/FPS-.12
            offset=min(offset,max(0,available-dur*speed))
            speed=min(speed,max(.08,(available-offset)/max(.1,dur)))
        return max(0,offset+age*speed)
    def photo(id,c,src,center,width,off=0,speed=.85,mask=None,classes=None,look='sun',luma=None,until=None,mirror=False,alpha=1):
        if l<cs[c] or (until is not None and l>=cs[until]):return
        flat(dst,clips[id],st(id,off,l,speed),src,center,width,alpha,classes,mask,look,luma,mirror)
    def ground(id,c,x,base,w,off=0,depth=.10,look='sun',until=None):
        # Ground comes from the real pavement, at one unwarped photographic scale.
        photo(id,c,(.04,.96-depth,.92,depth),(x,base),w,off,.9,
              P((.025,.04),(.975,.04),(1,.92),(0,.92)),look=look,until=until)
    def cast(bank,c,j,a,b,y,h,mirror=False,delay=0,speed=.92,look='sun'):
        age=l-cs[c]-delay
        if age<0:return
        chosen=bank if CAST.get(bank) else 'ped'
        if CAST.get(chosen):
            actor(dst,chosen,j,age,a,b,y,h,mirror,speed,look)
        elif not hasattr(clips['ped'],'frames'):
            # Only for the synthetic geometry test, never in a published film.
            photo('ped',c,(0,0,1,1),((a+b)/2,y-h*.5),h,classes=(15,),mirror=mirror)
    def walk(c,j,a,b,y,h,mirror=False,bank='ped',delay=0,speed=.92):
        cast(bank,c,j,a,b,y,h,mirror,delay,speed)
    def crowd(c,x,y,w,off=0,mirror=False,until=None,bank='ped'):
        # Same-camera matte and pavement are kept precisely registered.
        photo(bank,c,(0,0,1,1),(x,y),w,off,.84,R(.025,.75,.975,.955),until=until,mirror=mirror)
        photo(bank,c,(0,0,1,1),(x,y),w,off,.84,R(.025,.08,.975,.955),classes=(15,),until=until,mirror=mirror)
    if i==0:
        # A small procession crosses an otherwise empty stage. The second floor is a separate time.
        ground('ped',0,.43,.66,.46,2,.13)
        walk(1,0,.23,.46,.66,.25)
        walk(2,4,.60,.35,.66,.25,True)
        ground('ped',3,.70,.73,.23,7,.11)
        walk(3,6,.60,.79,.73,.17,delay=.12)
    elif i==1:
        # Two counterposed streets, one shared horizontal rhythm. Distinct depth and density.
        crowd(0,.33,.52,.35,4)
        crowd(1,.67,.52,.35,10,True)
        ground('cobbles',2,.50,.76,.42,3,.12)
        walk(2,3,.27,.52,.76,.21,bank='cross')
        walk(3,7,.76,.48,.76,.21,True)
    elif i==2:
        # A long diagonal succession: each figure walks at its own recorded time.
        for j,(x,y,w,off) in enumerate([(.26,.43,.22,2),(.47,.58,.27,6),(.70,.74,.33,9)]):
            c=min(j,2);ground('ped',c,x,y,w,off,.12)
            walk(c,j*3,x-w*.42,x+w*.42,y,.14+j*.04,delay=.18)
        walk(3,8,.30,.64,.58,.18,False,'cross')
        walk(4,1,.80,.54,.74,.22,True)
    elif i==3:
        # An enlarged human becomes architecture, while the tiny actual walkers remain on their own road.
        ground('cross',0,.50,.76,.62,3,.12)
        walk(0,5,.23,.63,.76,.14)
        walk(1,2,.70,.38,.76,.13,True,'cross')
        walk(2,9,.38,.60,.70,.60,False,'ped',speed=.73)
        # A narrow vertical excerpt reveals the source city behind the large figure, then is cut away.
        photo('cross',3,(.33,.10,.32,.82),(.76,.41),.17,7,.8,R(.12,.04,.88,.94))
    elif i==4:
        # One tiny garden with moving birds, contrasted with a separate human-scale walkway.
        photo('trees',0,(.06,.06,.88,.88),(.50,.35),.29,3,.72,P((.12,.22),(.22,.05),(.75,.04),(.93,.27),(.85,.82),(.66,.96),(.19,.85)),look='leaf')
        ground('ped',1,.50,.69,.39,5,.12)
        walk(1,4,.35,.65,.69,.22)
        photo('birds',2,(.03,.42,.94,.53),(.72,.72),.13,1,.82,R(.06,.10,.94,.90))
        walk(3,6,.70,.35,.69,.22,True,'cross')
    elif i==5:
        # A single street in different clocks. Keep the ground and subjects registered.
        crowd(0,.50,.49,.62,1)
        # A brief different moment appears across the same space, with a deliberately aligned seam.
        photo('ped',1,(0,0,1,1),(.50,.49),.62,7,.84,R(.08,.75,.46,.955))
        photo('ped',1,(0,0,1,1),(.50,.49),.62,7,.84,R(.08,.08,.46,.955),classes=(15,))
        walk(2,10,.22,.52,.72,.30)
        walk(3,2,.76,.47,.72,.30,True,'cross')
    elif i==6:
        # An asymmetrical composition: a narrow avenue of walking figures beside a large human cutout.
        ground('cobbles',0,.31,.64,.40,5,.12)
        walk(0,5,.12,.45,.64,.20)
        walk(1,7,.43,.15,.64,.20,True)
        walk(2,0,.68,.76,.74,.51,bank='ped',speed=.75)
        photo('water',3,(.15,.20,.70,.70),(.32,.30),.17,4,.72,R(.08,.10,.92,.90),look='night',luma=(48,120))
    elif i==7:
        # At night: actual headlights and distant city lights, with humans in the foreground.
        photo('night',0,(.06,.08,.88,.84),(.5,.47),.64,3,.82,P((.04,.13),(.81,.04),(.96,.70),(.72,.89),(.10,.94)),look='night',luma=(20,75))
        photo('dusk',1,(.05,.44,.90,.45),(.5,.69),.61,4,.84,R(.02,.10,.98,.91),look='night',luma=(23,68))
        ground('ped',2,.5,.77,.55,8,.10,look='night')
        cast('ped',2,3,.24,.56,.77,.23,look='night')
        cast('cross',3,6,.77,.43,.77,.23,True,look='night')
    elif i==8:
        # The climax, a carefully staged gathering in three levels. Counterpoint rather than a pile of panels.
        crowd(0,.50,.40,.37,3)
        ground('ped',1,.28,.61,.31,5,.13)
        ground('ped',1,.72,.61,.31,8,.13)
        walk(1,0,.13,.40,.61,.23)
        walk(2,6,.86,.60,.61,.23,True)
        ground('cross',3,.50,.82,.70,6,.11)
        walk(3,4,.19,.53,.82,.32,bank='cross')
        walk(4,8,.81,.43,.82,.32,True)
        walk(5,11,.42,.63,.82,.32)
    else:
        # Three exits, then one empty street. The world persists after the last person.
        ground('ped',0,.50,.67,.45,14,.12,until=3)
        walk(0,5,.39,.70,.67,.25)
        walk(1,1,.57,.31,.67,.25,True)
        walk(2,4,.47,.69,.67,.25,bank='cross')
        if u>.88:dst=np.uint8(dst.astype(np.float32)*(1-ease((u-.88)/.12)))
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
    print('compositor, matte and all 10 scene tests passed',flush=True)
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
    if SEMANTIC is None:raise RuntimeError('v.10 requires semantic subject masks; refusing to publish a degraded version')
    clips={id:Clip(p,id) for id,p in inputs.items()}
    for key in ('ped','cross'):
        CAST[key]=build_cast(clips[key])
    if len(CAST['ped'])<3:raise RuntimeError('Insufficient complete pedestrian takes; refusing to publish a degraded edit')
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
    cv2.imwrite(str(OUT/'poster.jpg'),frames[25],[cv2.IMWRITE_JPEG_QUALITY,92])
    (OUT/'manifest.json').write_text(json.dumps({'width':W,'height':H,'fps':FPS,'duration':DURATION,'music':credits,'excerptStart':offset,'onsets':len(hits),'semanticMask':SEMANTIC is not None,'scenes':scenes,'sourceCount':len(SPEC['sources']),'cast':{k:len(v) for k,v in CAST.items()},'review':review,'bytes':target.stat().st_size},indent=2))
    print('complete',target.stat().st_size,flush=True)
if __name__=='__main__':main()
