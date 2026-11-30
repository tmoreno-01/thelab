#!/usr/bin/env python3
"""Negative City v.05: offline film compositor. No reference material is used."""
import argparse, concurrent.futures, hashlib, json, math, os, re, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path
import cv2
import numpy as np

ROOT=Path(__file__).resolve().parent
SPEC=json.loads((ROOT/'sources.json').read_text())
FPS=24
DURATION=64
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
        d=np.max(cv2.absdiff(f,self.bg),axis=2)
        m=np.uint8(d>28)*255
        m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
        m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((7,5),np.uint8),iterations=2)
        n,labels,stats,_=cv2.connectedComponentsWithStats(m)
        keep=np.zeros(n,np.uint8)
        for i in range(1,n):
            x,y,w,h,a=stats[i]
            if a>self.w*self.h*.0015 and h>self.h*.075 and w<self.w*.85:keep[i]=255
        m=keep[labels]
        # Fill holes in silhouette, retain outline rather than showing a rectangular panel.
        contours,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(m,contours,-1,255,cv2.FILLED)
        return cv2.GaussianBlur(m,(3,3),.65)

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

# 8 sections, each built around a different spatial/temporal operation. Negative space is intentional.
ROAD=poly((0,.25),(.25,.18),(.49,.12),(.71,.11),(1,.03),(1,.74),(.76,.81),(.62,.92),(.18,1),(0,.87))
COLUMN=poly((.11,0),(.95,0),(1,.81),(.71,.81),(.71,1),(.04,1),(0,.15))
STAIR=poly((0,0),(.78,0),(.78,.12),(1,.12),(1,.83),(.84,.83),(.84,1),(.15,1),(.15,.88),(0,.88))
LEAF=poly((.16,0),(.84,0),(1,.22),(.94,.68),(.70,1),(.30,1),(0,.76),(.06,.26))
# Scene boundaries and individual entrance cues can be nudged by the detected soundtrack attacks.
NOMINAL=[0,7.8,15.7,24.2,32.5,41,49.5,57.2,64]
CUES=[[0,.95,3.0,5.4],[0,1.8,4.2,6.0],[0,1.15,3.6,5.6],[0,2.0,4.5,6.6],[0,2.6,5.4],[0,.95,2.65,4.2,6.2],[0,1.5,3.5,5.1],[0,2.1,4.6]]
NAMES=['Prologue / crossing','Delay / pedestrians','Two directions','Transit / suspended platform','Interlude / foliage','Assembly / impossible junction','Dispersal','Residual light']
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
    for i in range(8):
        st,en=bounds[i:i+2];c=[0]
        for j,t in enumerate(CUES[i][1:],1):
            v=snap(st+t,j%3,.30)-st
            c.append(max(c[-1]+.15,min(en-st-.12,v)))
        out.append({'name':NAMES[i],'start':st,'end':en,'cues':c})
    return out

def draw(t,clips,scenes):
    dst=np.zeros((H,W,3),np.uint8)
    i=next((i for i,s in enumerate(scenes) if t<s['end']),7);s=scenes[i];l=t-s['start'];u=norm(l/(s['end']-s['start']));cs=s['cues']
    def part(id,c,src,quad,offset=0,speed=1,mask=None,matte=False,alpha=1,mirror=False,look='neutral',entry=0,loop=False):
        start=cs[c] if isinstance(c,int) else c
        if l<start:return
        age=l-start
        op=alpha*(ease(age/entry) if entry else 1)
        compose(dst,clips[id],offset+age*speed,src,quad,mask,matte,op,mirror,look,loop)
    if i==0:
        # A piece of asphalt, then human movement from the same source universe. Keep the road low and narrow.
        part('cross',0,crop(.03,.53,.91,.40),q((.47,.43),(.53,.43),(.67,.73),(.32,.73)),.4,.85,ROAD,look='cool',entry=.5)
        part('signal',1,crop(.23,.08,.54,.86),box(.43,.26,.036,.14),0,.8,COLUMN,loop=True)
        part('ped',2,crop(.04,.03,.92,.94),box(.34,.24,.32,.44),1.2,.9,matte=True,look='warm')
        part('cross',3,crop(.18,.20,.29,.30),box(.58,.33,.079,.14),4,.9,STAIR)
    elif i==1:
        # Same physical walk in three offset moments. Only moving foreground persists above a narrow strip of pavement.
        part('ped',0,crop(.02,.73,.96,.24),q((.22,.65),(.78,.65),(.83,.72),(.17,.72)),0,.9,ROAD,look='warm')
        for j,(x,offset,mirror) in enumerate([(.21,0,False),(.47,2.1,False),(.36,4.0,True)]):
            part('ped',j+1,crop(.03,.02,.94,.94),box(x,.22,.32,.45),offset,.86,matte=True,mirror=mirror,look='warm')
    elif i==2:
        # Opposing streets with their own source time. A physical route spans the gap.
        part('city',0,crop(.08,.12,.66,.78),q((.21,.25),(.37,.31),(.37,.65),(.21,.73)),.3,.85,STAIR,look='warm')
        part('cross',1,crop(.29,.08,.64,.77),q((.63,.31),(.79,.25),(.79,.73),(.63,.65)),1.5,.85,STAIR,look='cool')
        part('cross',2,crop(.05,.65,.88,.25),q((.37,.65),(.63,.65),(.79,.73),(.21,.73)),4,.9,ROAD,look='cool')
        part('ped',3,crop(.05,.03,.90,.94),box(.35,.25,.30,.42),4,.8,matte=True,look='warm')
    elif i==3:
        # A moving tram appears in a narrow central plane, with a separate strip of passing road below.
        part('tram',0,crop(.08,.08,.84,.84),box(.455,.20,.09,.39),0,.8,COLUMN,look='cool',entry=.3)
        part('cross',1,crop(.08,.52,.84,.40),q((.36,.58),(.64,.58),(.76,.72),(.24,.72)),8,.75,ROAD,look='cool')
        part('city',2,crop(.20,.17,.62,.60),q((.18,.39),(.33,.42),(.33,.59),(.18,.63)),4,.78,STAIR,look='warm')
        part('city',3,crop(.20,.17,.62,.60),q((.67,.42),(.82,.39),(.82,.63),(.67,.59)),6,.78,STAIR,mirror=True,look='warm')
    elif i==4:
        # An organic interruption: a canopy, foliage cutout and narrow road reflection. No repeated city collage.
        part('trees',0,crop(.04,.05,.92,.86),box(.36,.17,.28,.39),0,.75,LEAF,look='green',entry=.6)
        part('trees',1,crop(.21,.08,.61,.68),q((.44,.56),(.56,.56),(.68,.70),(.32,.70)),4,.65,ROAD,look='green')
        part('ped',2,crop(.08,.08,.84,.86),box(.385,.37,.23,.31),3,.8,matte=True,look='warm')
    elif i==5:
        # Dense section: five planes make a disconnected junction. Delayed movement crosses front and back.
        part('cross',0,crop(.03,.54,.93,.38),q((.45,.39),(.55,.39),(.78,.79),(.22,.79)),7,.92,ROAD,look='cool')
        part('city',1,crop(.11,.10,.68,.70),q((.13,.26),(.35,.33),(.35,.60),(.13,.69)),.4,.9,STAIR,look='warm')
        part('cross',2,crop(.34,.11,.61,.66),q((.65,.33),(.87,.26),(.87,.69),(.65,.60)),4,.9,STAIR,look='cool')
        part('ped',3,crop(.04,.04,.92,.93),box(.30,.20,.40,.53),3,.95,matte=True,look='warm')
        part('signal',4,crop(.22,.08,.58,.84),box(.57,.29,.027,.11),.2,1,COLUMN,loop=True)
    elif i==6:
        # A wider fragment opens briefly, then strips away. Characters remain in independent time.
        a=1-ease((u-.73)/.18)
        part('city',0,crop(.05,.1,.90,.80),box(.29,.23,.42,.49),4,.78,STAIR,alpha=a,look='warm')
        part('ped',1,crop(.04,.03,.92,.94),box(.27,.20,.30,.48),1,.82,matte=True,look='warm')
        part('ped',2,crop(.04,.03,.92,.94),box(.48,.20,.30,.48),4,.82,matte=True,mirror=True,look='warm')
        part('cross',3,crop(.12,.65,.73,.22),q((.34,.68),(.66,.68),(.72,.76),(.28,.76)),13,.75,ROAD,look='cool')
    else:
        a=1-ease((u-.75)/.25)
        part('cross',0,crop(.08,.59,.84,.31),q((.48,.46),(.52,.46),(.61,.65),(.39,.65)),15,.65,ROAD,alpha=a,look='cool')
        part('ped',1,crop(.04,.03,.92,.94),box(.35,.27,.30,.39),6,.75,matte=True,alpha=a,look='warm')
        part('signal',2,crop(.23,.08,.54,.86),box(.49,.35,.019,.085),0,.8,COLUMN,alpha=a,loop=True)
    return dst

def pick_music():
    # Prefer the new glitch/electronica track from artist's CC-BY FMA release.
    # Never scrape arbitrary unrelated MP3s from a page; only exact track asset metadata.
    page='https://freemusicarchive.org/music/Soularflair/cc-by-free-to-use-for-anything-1/clockwork-electronica-chilled-would-suit-montage-scene/'
    p=CACHE/'clockwork.mp3'
    try:
        text=urllib.request.urlopen(urllib.request.Request(page,headers=HEADERS),timeout=20).read().decode('utf-8','replace')
        candidates=re.findall(r'https?[^"\'\s<>]+\.mp3(?:\?[^"\'\s<>]*)?',text,re.I)
        urls=[x.replace('&amp;','&') for x in candidates if 'clockwork' in urllib.parse.unquote(x).lower() and 'soularflair' in urllib.parse.unquote(x).lower()]
        if not urls:raise ValueError('No verified exact-track MP3 URL in page')
        download(urls[0],p);ffprobe(p)
        return p,{'name':'CLOCKWORK','author':'Soularflair','page':page,'license':'CC BY 4.0','licenseURL':'https://creativecommons.org/licenses/by/4.0/'}
    except Exception as e:
        print('CLOCKWORK unavailable; using licensed Machina excerpt:',e,flush=True)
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
    p=plan([]);assert len(p)==8 and p[-1]['end']==DURATION
    c={s['id']:Fake() for s in SPEC['sources']}
    for s in p:
        a=draw((s['start']+s['end'])/2,c,p)
        assert a.shape==(H,W,3) and a.max()>10 and np.mean(a.max(2)>10)<.65
    print('compositor, matte and all 8 scene tests passed',flush=True)
def main():
    global W,H
    parser=argparse.ArgumentParser();parser.add_argument('--self-test',action='store_true');parser.add_argument('--width',type=int,default=1920);args=parser.parse_args()
    if args.self_test:self_test();return
    W=args.width;H=round(W*9/16/2)*2
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex: inputs=dict(ex.map(acquire,SPEC['sources']))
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
    if len(frames)!=8:raise ValueError('Incomplete contact sheet')
    sheet=np.vstack([np.hstack(frames[k:k+2]) for k in range(0,8,2)])
    cv2.imwrite(str(OUT/'contact.jpg'),sheet,[cv2.IMWRITE_JPEG_QUALITY,87])
    cv2.imwrite(str(OUT/'poster.jpg'),frames[5],[cv2.IMWRITE_JPEG_QUALITY,92])
    (OUT/'manifest.json').write_text(json.dumps({'width':W,'height':H,'fps':FPS,'duration':DURATION,'music':credits,'excerptStart':offset,'onsets':len(hits),'scenes':scenes,'bytes':target.stat().st_size},indent=2))
    print('complete',target.stat().st_size,flush=True)
if __name__=='__main__':main()
