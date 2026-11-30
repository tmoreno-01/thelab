#!/usr/bin/env python3
"""Negative City v.08: offline film compositor. No reference material is used."""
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
DURATION=96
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
    # Subtle photographic palettes. No arbitrary flicker or generative glow.
    if mode=='warm': gains=np.array([.88,1.01,1.07])
    elif mode=='cool': gains=np.array([1.06,1.02,.96])
    elif mode=='green': gains=np.array([.87,1.06,1.00])
    else:gains=np.array([1.,1.,1.])
    return np.uint8(np.clip((f.astype(np.float32)-14)*1.06*gains+11,0,255))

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




# No simulated geometry. Each shot is a designed image-space relationship.
# A horizontal band / aperture is a deliberate editorial matte, not a 3D surface.
NOMINAL=[0,4.8,10.6,16.1,21.7,27.4,32.2,38.5,43.0,49.0,54.4,60.1,65.6,71.8,78.0,84.0,90.0,96]
NAMES=['01 / Crossing','02 / Strangers','03 / Counterflow','04 / Surface','05 / The bicycle','06 / Down','07 / Waterline','08 / Flight','09 / Junction','10 / Train interval','11 / Constellation','12 / After dark','13 / Signal','14 / Parallel minutes','15 / Discontinuity','16 / Departure','17 / Residue']
CUES=[[0,1.0,2.8],[0,.85,2.0,3.9],[0,1.3,2.7,4.2],[0,1.4,3.5],[0,.8,2.4,4.0],[0,1.1,2.8],[0,1.5,3.6],[0,1.0,2.7],[0,1.1,2.8,4.4],[0,.8,2.5,4.2],[0,.7,1.9,3.4],[0,1.3,3.7],[0,1.1,3.2],[0,.8,2.0,3.6,4.9],[0,.7,1.8,3.4,4.8],[0,1.1,3.1,4.4],[0,1.7,3.7]]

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
    s=scenes[i];l=t-s['start'];u=norm(l/(s['end']-s['start']));cs=s['cues']
    # If an in-point exceeds a short source, select an earlier one rather than freezing on its last frame.
    def time_for(id,at,offset,speed):
        c=clips[id];age=l-at
        span=max(.12,(s['end']-s['start']-at)*speed)
        if hasattr(c,'n'):
            dur=c.n/FPS
            offset=min(offset,max(0,dur-span-.08))
            speed=min(speed,max(.15,(dur-offset-.08)/max(.15,s['end']-s['start']-at)))
        return max(0,offset+age*speed)
    def part(id,c,src,center,width,offset=0,speed=1,classes=None,mask=None,look='neutral',alpha=1,luma=None,mirror=False,until=None):
        at=cs[c] if isinstance(c,int) else c
        if l<at or (until is not None and l>=until):return
        flat(dst,clips[id],time_for(id,at,offset,speed),src,center,width,alpha,classes,mask,look,luma,mirror)
    def strip(id,c,src,center,width,offset=0,speed=1,**kw):
        part(id,c,src,center,width,offset,speed,**kw)
    def people(id,c,center,width,offset=0,src=(0,0,1,1),**kw):
        part(id,c,src,center,width,offset,.92,classes=(15,),**kw)
    # A source-space reveal from the same image. Pixel coordinates stay registered.
    def reveal(id,c,src,center,width,offset=0,speed=1,look='neutral',axis=0,duration=.6):
        at=cs[c] if isinstance(c,int) else c
        if l<at:return
        v=ease((l-at)/duration)
        m=aperture(0,0,max(.002,v),1) if axis==0 else aperture(0,0,1,max(.002,v))
        part(id,c,src,center,width,offset,speed,mask=m,look=look)
    def slices(id,src,center,width,offset,n,lag,cue,axis=0):
        # Continuous rectangular image reconstructed from time-displaced strips.
        # Every strip shares the source aspect, registration and scale; no extrusion.
        x,y,w,h=src;clip=clips[id];height=width*W/H*(h*clip.h)/(w*clip.w)
        for j in range(n):
            at=cs[min(cue+j//max(1,n//3),len(cs)-1)]
            if l<at:continue
            f=(j+.5)/n
            if axis==0:
                sub=(x+j*w/n,y,w/n,h);cen=(center[0]+(f-.5)*width,center[1]);ww=width/n
            else:
                sub=(x,y+j*h/n,w,h/n);cen=(center[0],center[1]+(f-.5)*height);ww=width
            part(id,float(at),sub,cen,ww,offset+j*lag,.9,look='neutral')
    if i==0:
        # One real surface, a pedestrian enters the same registered frame on a later cue.
        part('ped',0,(0,.76,1,.24),(.5,.66),.46,0,.92,look='warm')
        # Whole source uses the identical scale and x position. Ground and feet stay aligned.
        clip=clips['ped'];hh=.46*W/H*clip.h/clip.w
        people('ped',1,(.5,.66-(.88-.5)*hh),.46,1.0*.92,look='warm')
        part('signal',2,(.05,.08,.9,.84),(.68,.40),.045,0,.8,luma=(28,75),look='warm')
    elif i==1:
        # Actual isolated figures cross black independently; no floating background fragments.
        people('ped',0,(.37,.49),.40,0,look='warm')
        people('cobbles',1,(.66,.49),.35,1.1,look='neutral')
        strip('cobbles',2,(.03,.69,.94,.25),(.66,.66),.35,2.4,.92,look='neutral')
        people('ped',3,(.22,.56),.20,3.4,look='warm',until=s['end']-s['start'])
    elif i==2:
        # Street view at native proportions. Two apertures expose different regions of one camera.
        part('cross',0,(.04,.32,.92,.55),(.5,.54),.60,2,.9,mask=aperture(0,.53,1,1),look='neutral')
        part('cross',1,(.04,.32,.92,.55),(.5,.54),3,.9,classes=(15,2,7,14),look='neutral')
        # Narrow upright source in the right corner, not a faux wall.
        reveal('hanoi',2,(.19,.08,.48,.80),(.77,.35),.15,.4,.9,look='warm',axis=1)
        part('traffic',3,(.06,.42,.88,.46),(.28,.24),.20,2,.92,classes=(7,6,14),look='neutral')
    elif i==3:
        # Horizontal ground detail becomes a macro photograph of moving rain, via a matched edge.
        part('cobbles',0,(.07,.56,.86,.38),(.5,.51),.66,2.5,.8,mask=aperture(0,.16,1,.86),look='warm',until=cs[2])
        part('water',1,(.06,.15,.88,.68),(.5,.51),.66,1,.76,mask=aperture(0,.28,1,.73),look='cool',until=cs[2])
        part('rain',2,(.03,.10,.94,.80),(.49,.51),.53,4,.75,look='green')
    elif i==4:
        # Bicycles and people are separated from recorded street scenes. Natural movement, not animation.
        strip('cycle',0,(.02,.75,.96,.22),(.5,.72),.72,2,.9,look='neutral')
        clip=clips['cycle'];hh=.72*W/H*clip.h/clip.w/.96
        part('cycle',1,(.02,0,.96,1),(.5,.72-(.86-.5)*hh),.72,2.72,.9,classes=(2,15),look='warm')
        part('brake',2,(.03,.04,.94,.92),(.27,.37),.27,2,.86,classes=(2,15),look='neutral')
        part('brake',3,(.08,.54,.84,.36),(.76,.35),.18,4,.9,look='neutral')
    elif i==5:
        # A single moving escalator, then a second clock within the same vanishing point.
        reveal('stairs',0,(.12,.02,.76,.96),(.5,.5),.37,5,.9,axis=1)
        slices('stairs',(.12,.02,.76,.96),(.5,.5),.37,7,6,.29,1,axis=1)
        part('stairs',2,(.24,.29,.52,.46),(.19,.51),.16,13,.9,classes=(15,),look='warm')
    elif i==6:
        # Moving fountain spray is extracted photometrically; the water texture enters separately.
        part('fountain',0,(.06,.08,.88,.84),(.5,.46),.43,3,.72,luma=(55,125),look='neutral')
        strip('water',1,(.03,.22,.94,.56),(.5,.70),.49,5,.7,luma=(38,98),look='cool')
        part('rain',2,(.17,.12,.66,.76),(.72,.31),.17,7,.76,look='green')
    elif i==7:
        # Birds remain actual recorded moving subjects; hold the real pavement only beneath them.
        strip('birds',0,(.05,.65,.9,.34),(.47,.64),.48,0,.9,look='warm')
        clip=clips['birds'];hh=.48*W/H*clip.h/clip.w/.9
        part('birds',1,(.05,0,.9,1),(.47,.64-(.82-.5)*hh),.48,.9,.9,classes=(3,),look='warm')
        reveal('trees',2,(.13,.10,.74,.78),(.73,.34),.19,4,.7,look='green',axis=1)
    elif i==8:
        # Whole crossing fragmented in time, but no gap between the image strips.
        slices('tokyo',(.03,.15,.94,.75),(.5,.48),.66,1,9,.42,0)
        part('cross',2,(.11,.1,.78,.8),(.5,.48),.28,4,.9,classes=(15,),look='neutral')
        strip('traffic',3,(.06,.49,.88,.42),(.5,.78),.54,3,.85,look='warm')
    elif i==9:
        # Real rail movement leads a long narrow shot; offset time cuts are integrated, not extruded.
        part('east',0,(.02,.22,.96,.58),(.5,.46),.78,0,.93,look='neutral')
        part('tram',1,(.04,.16,.92,.68),(.5,.69),.45,1,.85,classes=(19,6),look='neutral')
        part('hanoi',2,(.10,.13,.80,.73),(.5,.46),.28,5,.86,classes=(19,15,14),look='warm')
        strip('rail',3,(.05,.42,.9,.46),(.5,.46),.78,15,.95,look='neutral')
    elif i==10:
        # Discontinuous city atlas: distinct pieces at deliberately different scales.
        part('traffic',0,(.06,.13,.88,.76),(.22,.51),.34,3,.87,classes=(7,6,14),look='warm')
        part('cobbles',1,(.02,.1,.96,.8),(.64,.36),.37,4,.9,classes=(15,2,7),look='neutral')
        part('signal',2,(0,0,1,1),(.51,.53),.055,0,.85,luma=(27,68))
        part('trees',3,(.04,.1,.92,.78),(.53,.72),.43,7,.72,mask=aperture(0,.44,1,.86),look='green')
    elif i==11:
        # Night roads become a continuous moving network of actual lights.
        part('night',0,(.02,.04,.96,.92),(.5,.5),.84,3,.86,luma=(19,66),look='neutral')
        strip('dusk',1,(.04,.40,.92,.53),(.5,.69),.78,4,.9,luma=(24,76),look='warm')
        part('night',2,(.16,.25,.68,.57),(.5,.45),.44,10,.81,luma=(38,95),look='neutral')
    elif i==12:
        # Match the point of light with physical traffic and spray, clean black in between.
        part('signal',0,(.08,.05,.84,.9),(.50,.46),.10,0,.75,luma=(20,70),until=cs[2])
        part('fountain',1,(.10,.08,.80,.84),(.5,.46),.42,9,.78,luma=(70,145),look='neutral',until=cs[2])
        part('night',2,(.03,.06,.94,.88),(.5,.46),.64,16,.85,luma=(30,95),look='cool')
    elif i==13:
        # Three clocks, different image fragments occupying one photographic corridor.
        reveal('hanoi',0,(.06,.06,.88,.88),(.5,.5),.52,1,.9,look='warm')
        slices('hanoi',(.06,.06,.88,.88),(.5,.5),.52,4,7,.7,1,axis=0)
        part('hanoi',3,(.06,.06,.88,.88),(.5,.5),.52,8,.92,classes=(15,14,19),look='warm')
        part('cycle',4,(.02,.04,.96,.92),(.78,.54),.28,6,.9,classes=(2,15),look='neutral')
    elif i==14:
        # Climax: no fake camera. Reconstruct real motion using independent subject passes.
        part('tokyo',0,(.04,.54,.92,.38),(.5,.73),.86,9,.9,look='neutral')
        part('cross',1,(.04,.06,.92,.88),(.5,.49),.86,7,.9,classes=(15,2,7,14),look='neutral')
        part('cycle',2,(.03,.04,.94,.92),(.29,.51),.42,7,.92,classes=(15,2),look='warm')
        part('traffic',3,(.04,.09,.92,.80),(.73,.31),.45,6,.88,classes=(7,6,14),look='warm')
        part('night',4,(.06,.12,.88,.76),(.5,.28),.76,9,.9,luma=(28,76),look='cool')
    elif i==15:
        # The city departs in pieces. Each has an actual end point, not a global fade.
        part('east',0,(.03,.21,.94,.60),(.5,.47),.70,4,.92,look='neutral',until=cs[2])
        part('ped',1,(.02,.04,.96,.92),(.5,.47),.46,2,.9,classes=(15,),look='warm',until=cs[3])
        part('dusk',2,(.03,.39,.94,.56),(.5,.70),.52,9,.85,luma=(28,79),look='warm')
        part('water',3,(.08,.12,.84,.76),(.5,.38),.15,8,.7,luma=(42,95),look='cool')
    else:
        # Opening street returns, then one small residual light. No random last-frame jump.
        a=1-ease((u-.77)/.23)
        part('ped',0,(0,.76,1,.24),(.5,.66),.46,3,.8,look='warm',alpha=a,until=cs[2])
        part('ped',1,(0,0,1,1),(.5,.66-.38*.46*W/H*clips['ped'].h/clips['ped'].w),.46,3.8,.8,classes=(15,),look='warm',alpha=a,until=cs[2])
        part('signal',2,(.05,.05,.90,.90),(.5,.46),.035,0,.7,luma=(26,65),alpha=a)
    if i in (5,6,11,12,14,16):glow(dst,.16 if i!=14 else .23)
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
    print('compositor, matte and all 17 scene tests passed',flush=True)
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
    if SEMANTIC is None:raise RuntimeError('v.08 requires semantic subject masks; refusing to publish a degraded version')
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
    cv2.imwrite(str(OUT/'poster.jpg'),frames[42],[cv2.IMWRITE_JPEG_QUALITY,92])
    (OUT/'manifest.json').write_text(json.dumps({'width':W,'height':H,'fps':FPS,'duration':DURATION,'music':credits,'excerptStart':offset,'onsets':len(hits),'semanticMask':SEMANTIC is not None,'scenes':scenes,'sourceCount':len(SPEC['sources']),'review':review,'bytes':target.stat().st_size},indent=2))
    print('complete',target.stat().st_size,flush=True)
if __name__=='__main__':main()
