#!/usr/bin/env python3
"""Negative City v.06: offline film compositor. No reference material is used."""
import argparse, concurrent.futures, hashlib, json, math, os, re, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path
import cv2
import numpy as np

ROOT=Path(__file__).resolve().parent
SPEC=json.loads((ROOT/'sources.json').read_text())
FPS=24
DURATION=72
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
class Clip:
    def __init__(self,p,id):
        self.id=id
        v=next(x for x in ffprobe(p)['streams'] if x['codec_type']=='video')
        w,h=int(v['width']),int(v['height'])
        # 960 px decode size; individual moving planes are generally much smaller on the 1080p master.
        k=min(1,960/max(w,h)); self.w=max(2,int(w*k)//2*2);self.h=max(2,int(h*k)//2*2)
        raw=CACHE/(id+'.bgr')
        run(['ffmpeg','-hide_banner','-loglevel','error','-y','-threads','2','-i',str(p),'-an','-t','28','-vf',f'fps={FPS},scale={self.w}:{self.h}:flags=lanczos','-pix_fmt','bgr24','-f','rawvideo',str(raw)])
        n=raw.stat().st_size//(self.w*self.h*3)
        if n<12: raise ValueError('Not enough video frames: '+id)
        self.frames=np.memmap(raw,dtype=np.uint8,mode='r',shape=(n,self.h,self.w,3));self.n=n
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

def compose(dst,clip,t,src,dest,mask=None,matte=False,opacity=1,mirror=False,look='neutral',loop=False):
    """Crop source space, build a per-pixel alpha matte, project onto a world plane.
       Restrict warp to ROI for 1080p throughput."""
    if opacity<.003:return
    f=clip.at(t,loop)
    if matte: alpha=clip.matte(t)
    else: alpha=np.full(f.shape[:2],255,np.uint8)
    x,y,w,h=src; x0=max(0,int(x*clip.w));y0=max(0,int(y*clip.h));x1=min(clip.w,max(x0+2,int((x+w)*clip.w)));y1=min(clip.h,max(y0+2,int((y+h)*clip.h)))
    f=f[y0:y1,x0:x1];alpha=alpha[y0:y1,x0:x1].copy()
    hh,ww=f.shape[:2]
    if mask is not None:
        m=np.zeros_like(alpha);cv2.fillPoly(m,[np.int32(mask*np.float32([ww-1,hh-1]))],255,lineType=cv2.LINE_AA)
        alpha=cv2.multiply(alpha,m,scale=1/255)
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


# v.06: eleven authored movements. Different visual grammars, one recurring crossing motif.
ROAD=poly((0,.18),(.22,.12),(.41,.18),(.70,.05),(1,0),(1,.78),(.74,.81),(.64,1),(.13,.96),(0,.77))
TALL=poly((.08,0),(.88,0),(.88,.08),(1,.08),(1,.91),(.72,.91),(.72,1),(0,1),(0,.25),(.08,.25))
LEAF=poly((.19,0),(.77,.02),(.98,.20),(1,.48),(.81,.79),(.63,1),(.19,.88),(0,.55),(.06,.24))
SLICE=poly((0,0),(1,0),(1,.87),(.73,1),(0,1))
NOMINAL=[0,5.9,12.6,19.3,25.7,32.4,38.8,45.4,52.1,59,65.4,72]
CUES=[[0,1.2,3.5],[0,.85,2.8,4.8],[0,1.4,3.0,4.8],[0,1.1,3.7],[0,.85,2.3,4.4],[0,1.7,3.8],[0,1.1,3.2,5],[0,.8,2.5,4.6],[0,.65,1.8,3.0,4.8],[0,1.5,3.5,5],[0,2.2,4.3]]
NAMES=['I / Signal','II / Passage','III / Split time','IV / Counterflow','V / Vertical city','VI / Small life','VII / Through the canopy','VIII / Transport','IX / Convergence','X / Unmaking','XI / Afterimage']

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
    # Native footage layers. Layout transitions are deliberate, never audio amplitude zoom.
    def part(id,c,src,quad,offset=0,speed=1,mask=None,matte=False,alpha=1,mirror=False,look='neutral',entry=0,loop=False,until=None,reverse=False):
        start=cs[c] if isinstance(c,int) else c
        if l<start or (until is not None and l>=until):return
        age=l-start
        opacity=alpha*(ease(age/entry) if entry else 1)
        # Keep motion natural until the cut; select earlier in-points if source is short.
        clip=clips[id];tt=offset+age*speed if not reverse else max(0,offset-age*speed)
        if hasattr(clip,'n') and not loop and tt*FPS>=clip.n: return
        compose(dst,clip,tt,src,quad,mask,matte,opacity,mirror,look,loop)
    def person(c,x,y,w,h,offset=0,mirror=False,until=None,speed=.9):
        part('ped',c,crop(.03,.03,.94,.94),box(x,y,w,h),offset,speed,matte=True,mirror=mirror,look='warm',until=until)
    if i==0:
        # An almost empty image. The same signal returns at the end.
        part('signal',0,crop(.20,.06,.60,.88),box(.49,.33,.022,.10),0,.9,TALL,loop=True)
        r=ease((l-cs[1])/.9);quad=mix(q((.49,.55),(.51,.55),(.52,.56),(.48,.56)),q((.465,.48),(.535,.48),(.64,.71),(.36,.71)),r)
        part('cross',1,crop(.07,.61,.86,.32),quad,1,.82,ROAD,look='cool')
        person(2,.40,.28,.20,.34,1.2)
    elif i==1:
        # One long street rather than two walls: people cross above the low horizon.
        part('ped',0,crop(.02,.75,.96,.20),q((.12,.66),(.88,.66),(.95,.72),(.05,.72)),0,.90,ROAD,look='warm')
        person(1,.12,.27,.42,.42,0)
        person(2,.49,.25,.40,.44,2.2,True)
        # A tiny isolated opposite-side street appears high in the frame.
        part('cross',3,crop(.29,.23,.31,.32),box(.77,.17,.08,.10),6,.88,SLICE,look='cool')
    elif i==2:
        # Temporal triptych: three fragments of ONE event, at different instants, distinct sizes.
        part('traffic',0,crop(.11,.25,.79,.66),q((.10,.32),(.41,.28),(.41,.67),(.10,.76)),0,.88,SLICE,look='cool')
        part('traffic',1,crop(.11,.25,.79,.66),q((.44,.39),(.66,.34),(.66,.63),(.44,.68)),3,.86,SLICE,look='cool')
        part('traffic',2,crop(.11,.25,.79,.66),q((.70,.45),(.88,.41),(.88,.61),(.70,.64)),6,.83,SLICE,look='cool')
        person(3,.36,.29,.24,.40,3.5)
    elif i==3:
        # Two worlds rotate apart around one shared pavement seam.
        r=ease(l/2.6);left=q((.34-.16*r,.20+.11*r),(.48,.30),(.48,.66),(.34-.16*r,.78))
        right=q((.52,.30),(.66+.16*r,.20+.11*r),(.66+.16*r,.78),(.52,.66))
        part('city',0,crop(.04,.10,.84,.80),left,2,.82,TALL,look='warm')
        part('cross',1,crop(.22,.07,.66,.84),right,4,.80,TALL,look='cool')
        part('cross',2,crop(.06,.65,.88,.25),q((.48,.66),(.52,.66),(.72,.78),(.28,.78)),9,.85,ROAD,look='cool')
    elif i==4:
        # Scale reversal: vertical aerial towers built from time-lapse, long narrow moving slices.
        for j,(x,y,w,h,off) in enumerate([(.28,.18,.10,.62,0),(.41,.10,.11,.73,2.4),(.55,.24,.08,.50,4.8),(.66,.35,.057,.28,6.3)]):
            part('timelapse',min(j,len(cs)-1),crop(.10+j*.14,.08,.24,.84),box(x,y,w,h),off,.72,TALL,look='cool')
        part('traffic',3,crop(.13,.52,.72,.37),q((.28,.79),(.73,.79),(.84,.87),(.15,.87)),6,.84,ROAD,look='warm')
    elif i==5:
        # Birds make an actual small-scale event. Large near-ground plate, natural colours, nothing else.
        part('birds',0,crop(.04,.18,.92,.72),q((.28,.34),(.66,.30),(.77,.70),(.18,.74)),0,.82,LEAF,look='warm')
        part('birds',1,crop(.23,.32,.54,.40),box(.68,.20,.13,.15),2.4,.65,LEAF,look='warm',until=cs[2]+.5)
        # Cut rather than dissolve: drop the surrounding plate and leave a tiny separate crop.
        if l>=cs[2]:
            dst[:]=0
            part('birds',2,crop(.17,.25,.70,.48),box(.42,.43,.16,.19),5,.8,LEAF,look='warm')
    elif i==6:
        # Foliage fills a much larger fraction, inverting the city scale. An asymmetrical silhouette.
        r=ease(l/2.5);quad=mix(box(.27,.13,.46,.63),q((.18,.18),(.73,.08),(.80,.72),(.30,.83)),r)
        part('trees',0,crop(.05,.04,.90,.90),quad,1,.73,LEAF,look='green',entry=.35)
        part('trees',1,crop(.12,.28,.73,.45),q((.14,.74),(.51,.68),(.66,.85),(.08,.89)),5,.68,ROAD,look='green')
        part('signal',2,crop(.20,.06,.60,.88),box(.78,.53,.021,.10),1,.8,TALL,loop=True)
        person(3,.61,.38,.25,.37,4)
    elif i==7:
        # Horizontal transit: three staggered excerpts, separated by hard black slots. 
        part('tram',0,crop(.03,.16,.94,.65),q((.12,.32),(.88,.30),(.88,.54),(.12,.56)),0,.87,SLICE,look='neutral')
        part('traffic',1,crop(.05,.46,.90,.40),q((.18,.59),(.84,.57),(.88,.70),(.12,.72)),3,.9,ROAD,look='cool')
        part('tram',2,crop(.12,.18,.76,.61),box(.66,.12,.18,.14),2.1,.78,SLICE,mirror=True)
        if l>=cs[3]:
            # An architectural shutter removes the upper half without bright flashes.
            cutoff=int(H*(.32+.19*ease((l-cs[3])/.75)));dst[:cutoff]=0
    elif i==8:
        # Climax: multi-scale junction, distributed across the frame rather than clustered centrally.
        r=ease((l-cs[2])/.85)
        part('cross',0,crop(.02,.54,.95,.39),q((.36,.37),(.64,.37),(.88,.82),(.12,.82)),8,.88,ROAD,look='cool')
        part('timelapse',1,crop(.08,.08,.70,.84),q((.10,.15),(.31,.27),(.31,.64),(.10,.71)),7,.76,TALL,look='cool')
        part('city',2,crop(.17,.09,.70,.82),q((.69,.27),(.90,.15),(.90,.71),(.69,.64)),4,.83,TALL,look='warm')
        person(3,.26,.18,.38,.53,3.1)
        person(4,.48,.19,.34,.50,5.1,True)
        part('signal',4,crop(.18,.08,.63,.86),box(.65,.21,.023,.12),0,1,TALL,loop=True)
    elif i==9:
        # Undo the city, not by fading the whole image: each piece has its own exit.
        part('traffic',0,crop(.07,.32,.86,.57),box(.19,.30,.35,.36),9,.78,SLICE,look='cool',until=cs[2])
        part('city',1,crop(.16,.08,.65,.82),q((.57,.21),(.75,.29),(.75,.63),(.57,.71)),5,.82,TALL,look='warm',until=cs[3])
        person(2,.28,.22,.31,.48,2.4,until=s['end']-s['start'])
        part('cross',3,crop(.14,.64,.76,.23),q((.32,.68),(.64,.68),(.68,.74),(.28,.74)),12,.76,ROAD,look='cool')
    else:
        # Return to the opening, but the road now contracts in place and the pedestrian outlives it.
        r=ease((l-cs[1])/2.7)
        quad=mix(q((.465,.48),(.535,.48),(.64,.71),(.36,.71)),q((.495,.55),(.505,.55),(.51,.56),(.49,.56)),r)
        part('cross',0,crop(.07,.61,.86,.32),quad,15,.7,ROAD,look='cool',alpha=1-ease((u-.72)/.24))
        person(1,.40,.27,.20,.36,6.0)
        part('signal',2,crop(.20,.06,.60,.88),box(.49,.33,.022,.10),0,.8,TALL,loop=True,alpha=1-ease((u-.83)/.17))
    # Near-silence closes the film in a single deliberate fade, not beat pulsing.
    if i==len(scenes)-1 and u>.90:dst=np.uint8(dst.astype(np.float32)*(1-ease((u-.90)/.10)))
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
        assert a.shape==(H,W,3) and a.max()>10 and np.mean(a.max(2)>10)<.65
    print('compositor, matte and all 11 scene tests passed',flush=True)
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
            if any(abs(t-(s['start']+(s['end']-s['start'])*.68))<.5/FPS for s in scenes):frames.append(cv2.resize(f,(480,270),interpolation=cv2.INTER_AREA))
    finally:
        proc.stdin.close();rc=proc.wait()
    if rc:raise RuntimeError('Encoder failed '+str(rc))
    tmp.replace(target);meta=ffprobe(target)
    if not any(x['codec_type']=='audio' for x in meta['streams']):raise ValueError('No audio')
    if abs(float(meta['format']['duration'])-DURATION)>.3:raise ValueError('Duration mismatch')
    if target.stat().st_size>90*1024**2:raise ValueError('Film exceeds repository limit')
    if len(frames)!=len(NAMES):raise ValueError('Incomplete contact sheet')
    while len(frames)%3:frames.append(np.zeros_like(frames[0]))
    sheet=np.vstack([np.hstack(frames[k:k+3]) for k in range(0,len(frames),3)])
    cv2.imwrite(str(OUT/'contact.jpg'),sheet,[cv2.IMWRITE_JPEG_QUALITY,87])
    cv2.imwrite(str(OUT/'poster.jpg'),frames[8],[cv2.IMWRITE_JPEG_QUALITY,92])
    (OUT/'manifest.json').write_text(json.dumps({'width':W,'height':H,'fps':FPS,'duration':DURATION,'music':credits,'excerptStart':offset,'onsets':len(hits),'semanticMask':SEMANTIC is not None,'scenes':scenes,'bytes':target.stat().st_size},indent=2))
    print('complete',target.stat().st_size,flush=True)
if __name__=='__main__':main()
