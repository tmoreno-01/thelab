#!/usr/bin/env python3
"""Negative City v.07: offline film compositor. No reference material is used."""
import argparse, concurrent.futures, hashlib, json, math, os, re, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path
from functools import lru_cache
import cv2
import numpy as np

ROOT=Path(__file__).resolve().parent
SPEC=json.loads((ROOT/'sources.json').read_text())
FPS=24
DURATION=88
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
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req,timeout=35) as r, tmp.open('wb') as f:
                while True:
                    b=r.read(1024*1024)
                    if not b: break
                    f.write(b)
            if tmp.stat().st_size<1000: raise ValueError('Media too small')
            tmp.replace(p); return p
        except Exception as e:
            if tmp.exists(): tmp.unlink()
            print('download',url,attempt,e,flush=True)
            if attempt==2: raise
            time.sleep(1+attempt)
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
    @lru_cache(maxsize=32)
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
        k=min(1,1280/max(w,h)); self.w=max(2,int(w*k)//2*2);self.h=max(2,int(h*k)//2*2)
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



# An authored film with changing horizons, density and spatial topology.
ROAD=poly((0,.20),(.16,.15),(.24,.04),(.57,0),(.81,.09),(1,.03),(1,.70),(.83,.83),(.68,.91),(.33,1),(.14,.90),(0,.76))
STEP=poly((0,.16),(.12,.16),(.12,0),(.73,0),(.73,.08),(1,.08),(1,.81),(.83,.81),(.83,1),(.19,1),(.19,.90),(0,.90))
RIB=poly((0,.05),(1,0),(1,.90),(.8,1),(.16,.96),(0,.83))
LEAF=poly((.13,.05),(.44,0),(.68,.09),(.85,.03),(1,.22),(.94,.63),(.76,.85),(.51,1),(.20,.92),(0,.62),(.05,.34))
NOMINAL=[0,5.5,11.2,18,24.3,30,37.8,43.2,49.8,56.2,62.9,69.5,76.5,82,88]
CUES=[[0,1.25,3.3],[0,.75,2.1,4.1],[0,.9,2.6,4.7],[0,1.2,3.5,4.9],[0,1.4,3.1],[0,1.3,3.5,5.7],[0,1.0,3.4],[0,.9,2.6,4.8],[0,1.5,3.4],[0,.65,1.8,3.5,5.1],[0,1.1,3.4,4.9],[0,.85,2.3,4.1,5.6],[0,1.25,3.5],[0,1.75,3.6]]
NAMES=['01 / The signal','02 / Pavement','03 / Crossings in parallel','04 / Corridor','05 / Weather','06 / Time displaced','07 / Small lives','08 / The train','09 / Dusk','10 / Night network','11 / Dislocated horizon','12 / Confluence','13 / Emptying','14 / Residual']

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
    def part(id,c,src,quad,offset=0,speed=1,mask=None,matte=False,alpha=1,mirror=False,look='neutral',entry=0,loop=False,until=None,reverse=False,fit=True,luma=None):
        start=cs[c] if isinstance(c,int) else c
        if l<start or (until is not None and l>=until):return
        age=l-start;opacity=alpha*(ease(age/entry) if entry else 1);clip=clips[id]
        tt=offset+age*speed if not reverse else max(0,offset-age*speed)
        if hasattr(clip,'n') and not loop and tt*FPS>=clip.n:return
        compose(dst,clip,tt,src,quad,mask,matte,opacity,mirror,look,loop,fit,luma)
    def ground(id,c,src,quad,offset=0,speed=1,**kw):
        part(id,c,src,quad,offset,speed,mask=ROAD,fit=False,**kw)
    def person(c,x,y,w,h,offset=0,mirror=False,until=None):
        part('ped',c,crop(.04,.04,.92,.92),box(x,y,w,h),offset,.87,matte=True,mirror=mirror,look='warm',fit=True,until=until)
    if i==0:
        # Close-up light is replaced by a shallow strip of actual crossing; no group of people yet.
        part('signal',0,crop(0,0,1,1),box(.477,.28,.046,.10),0,.75,STEP,loop=True,until=cs[2],luma=(26,75))
        r=ease((l-cs[1])/1.1)
        ground('cross',1,crop(.03,.59,.94,.32),mix(q((.48,.54),(.52,.54),(.53,.56),(.47,.56)),q((.42,.49),(.58,.49),(.75,.69),(.25,.69)),r),1.5,.8,look='cool')
        part('tokyo',2,crop(.14,.38,.72,.42),box(.44,.27,.12,.16),2,.8,STEP,look='neutral')
    elif i==1:
        # Correctly proportioned isolated real walkers. Long low street, clear silhouette.
        ground('ped',0,crop(.01,.76,.98,.20),q((.09,.73),(.83,.73),(.89,.80),(.06,.80)),0,.9,look='warm')
        person(1,.14,.25,.36,.48,0)
        person(2,.55,.31,.27,.42,2.1,True)
        ground('cross',3,crop(.10,.62,.70,.30),q((.67,.45),(.87,.42),(.93,.54),(.62,.58)),4,.86,look='cool')
    elif i==2:
        # Two cities sharing one ground seam; wide aerial crowd clip with strong depth.
        ground('tokyo',0,crop(.03,.09,.94,.83),q((.09,.28),(.47,.36),(.47,.75),(.09,.83)),2,.8,look='neutral')
        ground('cross',1,crop(.02,.12,.96,.80),q((.53,.36),(.91,.28),(.91,.83),(.53,.75)),5,.82,look='cool')
        part('traffic',2,crop(.10,.19,.80,.58),box(.43,.13,.14,.20),1.3,.83,STEP,look='warm')
        # A cut-out slice travels through the gap and connects the streets.
        r=ease((l-cs[3])/1.2)
        ground('tokyo',3,crop(.20,.51,.60,.32),mix(q((.46,.72),(.54,.72),(.54,.74),(.46,.74)),q((.38,.72),(.62,.72),(.72,.83),(.28,.83)),r),9,.8,look='neutral')
    elif i==3:
        # Hanoi's compressed alley opens vertically, contrasted against two very distant planes.
        r=ease(l/2.6)
        part('hanoi',0,crop(.02,.03,.96,.92),mix(box(.40,.18,.20,.62),box(.33,.10,.34,.80),r),.0,.83,STEP,look='warm')
        part('timelapse',1,crop(.10,.08,.78,.83),q((.12,.29),(.30,.36),(.30,.65),(.12,.72)),2,.8,RIB,look='cool')
        part('rail',2,crop(.08,.18,.82,.65),q((.70,.36),(.88,.29),(.88,.72),(.70,.65)),17,.95,STEP,look='neutral')
        ground('cross',3,crop(.06,.65,.89,.26),q((.30,.72),(.70,.72),(.83,.85),(.17,.85)),7,.8,look='cool')
    elif i==4:
        # Weather: green leaf and water close-up, abrupt changes in physical scale.
        part('rain',0,crop(.06,.12,.88,.76),box(.12,.21,.45,.55),5,.65,LEAF,look='green')
        part('water',1,crop(.04,.05,.92,.89),box(.64,.17,.22,.60),1.4,.78,RIB,look='cool')
        if l>=cs[2]:
            dst[:]=0
            part('rain',2,crop(.22,.19,.56,.56),box(.39,.35,.22,.26),10,.72,LEAF,look='green')
    elif i==5:
        # Temporal displacement inside one coherent road: adjacent sections have separate clocks.
        # The strips are NOT decorative copies: each shows a different time from one camera.
        n=7; x0=.14; total=.72; gap=.006
        for j in range(n):
            start=0 if j<2 else cs[1] if j<4 else cs[2] if j<6 else cs[3]
            if l<start:continue
            x=x0+j*(total/n);w=total/n-gap
            # floor/top follow one continuous vanishing-point perspective.
            yt=.25+.13*j/(n-1);yb=.76-.05*j/(n-1)
            part('tokyo',float(start),crop(.04+j*.13,.10,.125,.80),q((x,yt),(x+w,yt+.013),(x+w,yb-.008),(x,yb)),3+j*1.85,.78,None,look='neutral',fit=False)
        if l>=cs[3]:
            part('traffic',3,crop(.06,.35,.88,.40),box(.34,.81,.32,.065),4,.85,RIB,look='warm')
    elif i==6:
        # One small subject, a long pause, then a much closer texture of the same physical event.
        part('birds',0,crop(.12,.15,.76,.75),box(.385,.36,.23,.28),0,.85,LEAF,look='warm')
        if l>=cs[1]:
            part('trees',1,crop(.12,.08,.76,.80),q((.06,.15),(.32,.20),(.32,.70),(.06,.78)),4,.65,LEAF,look='green')
        if l>=cs[2]:
            dst[:]=0
            part('birds',2,crop(.22,.26,.58,.45),box(.31,.23,.38,.48),3,.78,LEAF,look='warm')
    elif i==7:
        # Continuous real train movement; a delayed, thin temporal echo emerges above it.
        part('east',0,crop(.02,.16,.96,.65),box(.08,.34,.84,.31),1,.88,RIB,look='neutral')
        part('tram',1,crop(.03,.16,.94,.65),box(.22,.71,.56,.17),1.2,.82,RIB,look='cool')
        part('rail',2,crop(.09,.10,.82,.81),box(.64,.11,.17,.19),20,.92,STEP,look='warm')
        if l>=cs[3]:
            # Reveal a temporal cut through the moving carriage, rather than changing brightness.
            part('east',3,crop(.02,.16,.96,.65),box(.08,.34,.84,.31),9,.89,RIB,look='neutral')
    elif i==8:
        # Dusk: a single bright stream of cars suspended like a physical bridge.
        r=ease(l/2.0)
        ground('dusk',0,crop(.02,.12,.96,.82),mix(q((.17,.58),(.83,.58),(.83,.64),(.17,.64)),q((.12,.43),(.88,.37),(.83,.72),(.17,.77)),r),1,.88,look='warm')
        part('night',1,crop(.08,.10,.84,.79),box(.16,.14,.27,.23),3,.76,STEP,look='cool',luma=(18,54))
        part('night',2,crop(.18,.19,.70,.70),box(.62,.20,.22,.21),9,.8,STEP,look='cool',luma=(20,65))
    elif i==9:
        # An almost immaterial city, isolated points and trails extracted from ACTUAL night footage.
        part('night',0,crop(.06,.07,.88,.86),box(.12,.11,.76,.74),4,.8,STEP,look='neutral',luma=(22,72))
        for j,(x,y,w,h,offset) in enumerate([(.12,.72,.26,.12,5),(.41,.64,.22,.12,8),(.68,.76,.20,.09,11)]):
            part('dusk',j+1,crop(.10+j*.18,.35,.45,.55),box(x,y,w,h),offset,.9,RIB,look='warm',luma=(23,70))
        part('signal',4,crop(0,0,1,1),box(.485,.09,.03,.08),0,.7,STEP,look='warm',loop=True,luma=(30,92))
    elif i==10:
        # Split horizon: daytime traffic below, organic surface above. No "walls" at all.
        ground('timelapse',0,crop(.04,.40,.92,.52),q((.08,.52),(.92,.52),(.86,.79),(.14,.79)),3,.80,look='cool')
        part('trees',1,crop(.04,.04,.92,.84),q((.20,.08),(.68,.14),(.78,.44),(.12,.40)),5,.72,LEAF,look='green')
        part('water',2,crop(.12,.15,.76,.70),box(.74,.24,.15,.25),4,.7,LEAF,look='cool')
        person(3,.39,.25,.20,.26,4)
    elif i==11:
        # Climax: a large, deliberately composed three-level junction. Coherent depth and strong asymmetry.
        ground('cross',0,crop(.02,.52,.96,.42),q((.35,.36),(.65,.36),(.94,.84),(.06,.84)),9,.85,look='cool')
        part('hanoi',1,crop(.03,.03,.94,.94),q((.10,.10),(.28,.22),(.28,.65),(.10,.74)),.4,.82,STEP,look='warm')
        part('tokyo',2,crop(.04,.08,.92,.82),q((.72,.22),(.90,.10),(.90,.74),(.72,.65)),13,.82,STEP,look='neutral')
        part('tram',3,crop(.04,.12,.92,.75),box(.34,.10,.32,.20),1,.8,RIB,look='neutral')
        person(4,.31,.25,.38,.51,2.0)
        part('traffic',4,crop(.10,.18,.80,.66),box(.78,.78,.13,.10),7,.84,STEP,look='warm')
    elif i==12:
        # Dismantle architecture one at a time. A corridor continues after its city disappears.
        part('night',0,crop(.08,.08,.84,.84),box(.18,.17,.64,.54),12,.76,STEP,look='neutral',luma=(18,62),until=cs[1])
        ground('dusk',1,crop(.05,.22,.90,.65),q((.25,.47),(.75,.47),(.84,.72),(.16,.72)),9,.78,look='warm')
        if l>=cs[2]:
            dst[:]=0
            part('water',2,crop(.14,.14,.72,.72),box(.44,.40,.12,.18),9,.75,LEAF,look='cool')
    else:
        # Closing echo: traffic gives way to one narrow remaining piece of light.
        a=1-ease((u-.78)/.22)
        ground('cross',0,crop(.08,.61,.84,.30),q((.46,.47),(.54,.47),(.67,.69),(.33,.69)),15,.70,look='cool',alpha=a)
        part('tokyo',1,crop(.14,.40,.72,.42),box(.44,.28,.12,.15),15,.74,STEP,look='neutral',alpha=a)
        part('signal',2,crop(0,0,1,1),box(.49,.34,.02,.055),0,.8,STEP,loop=True,alpha=a,luma=(25,70))
    if i==len(scenes)-1 and u>.92:dst=np.uint8(dst.astype(np.float32)*(1-ease((u-.92)/.08)))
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
        assert a.shape==(H,W,3) and a.max()>10 and np.mean(a.max(2)>10)<.85
    print('compositor, matte and all 14 scene tests passed',flush=True)
def main():
    global W,H
    parser=argparse.ArgumentParser();parser.add_argument('--self-test',action='store_true');parser.add_argument('--width',type=int,default=1920);args=parser.parse_args()
    if args.self_test:self_test();return
    W=args.width;H=round(W*9/16/2)*2
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex: inputs=dict(ex.map(acquire,SPEC['sources']))
    init_semantic()
    clips={id:Clip(p,id) for id,p in inputs.items()}
    soundtrack,credits=pick_music();sound,offset=prepare_music(soundtrack);hits=onset_grid(sound);scenes=plan(hits)
    print('soundtrack',credits['name'],'source offset',offset,'onsets',len(hits),flush=True)
    # Native H.264/AAC film, not a screen recording. All planes sampled on one timebase.
    target=OUT/'film.mp4';tmp=OUT/'film.tmp.mp4'
    cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-i',str(sound),'-c:v','libx264','-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-threads','3','-c:a','aac','-b:a','256k','-movflags','+faststart','-shortest',str(tmp)]
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    frames=[]
    try:
        for i in range(DURATION*FPS):
            t=i/FPS;f=draw(t,clips,scenes);proc.stdin.write(f.tobytes())
            if i%FPS==0:print('render',i//FPS,'/',DURATION,flush=True)
            if any(abs(t-(s['start']+(s['end']-s['start'])*frac))<.5/FPS for s in scenes for frac in (.34,.74)):frames.append(cv2.resize(f,(480,270),interpolation=cv2.INTER_AREA))
    finally:
        proc.stdin.close();rc=proc.wait()
    if rc:raise RuntimeError('Encoder failed '+str(rc))
    tmp.replace(target);meta=ffprobe(target)
    if not any(x['codec_type']=='audio' for x in meta['streams']):raise ValueError('No audio')
    if abs(float(meta['format']['duration'])-DURATION)>.3:raise ValueError('Duration mismatch')
    if target.stat().st_size>90*1024**2:raise ValueError('Film exceeds repository limit')
    if len(frames)!=2*len(NAMES):raise ValueError('Incomplete contact sheet')
    while len(frames)%4:frames.append(np.zeros_like(frames[0]))
    sheet=np.vstack([np.hstack(frames[k:k+4]) for k in range(0,len(frames),4)])
    cv2.imwrite(str(OUT/'contact.jpg'),sheet,[cv2.IMWRITE_JPEG_QUALITY,87])
    cv2.imwrite(str(OUT/'poster.jpg'),frames[23],[cv2.IMWRITE_JPEG_QUALITY,92])
    (OUT/'manifest.json').write_text(json.dumps({'width':W,'height':H,'fps':FPS,'duration':DURATION,'music':credits,'excerptStart':offset,'onsets':len(hits),'semanticMask':SEMANTIC is not None,'scenes':scenes,'sourceCount':len(SPEC['sources']),'bytes':target.stat().st_size},indent=2))
    print('complete',target.stat().st_size,flush=True)
if __name__=='__main__':main()
