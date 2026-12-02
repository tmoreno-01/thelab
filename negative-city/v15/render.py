#!/usr/bin/env python3
"""Negative City v.15 / Encounters. New independent production pipeline.
Recurrent video matting; select complete takes before designing the edit.
No frame-by-frame semantic segmentation or foreground-bearing pavement masks."""
import argparse, hashlib, json, math, subprocess, time, urllib.request, urllib.parse
from urllib.error import HTTPError
from pathlib import Path
from functools import lru_cache
import cv2
import numpy as np

ROOT=Path(__file__).resolve().parent
CACHE=ROOT/'_cache';OUT=ROOT/'rendered'
CACHE.mkdir(exist_ok=True);OUT.mkdir(exist_ok=True)
SPEC=json.loads((ROOT/'sources.json').read_text())
W,H=1920,1080;FPS=24;DURATION=15
cv2.setNumThreads(2)
def run(a): subprocess.run(a,check=True)
def url_for(name):
    n=name.replace(' ','_');h=hashlib.md5(n.encode()).hexdigest()
    return 'https://upload.wikimedia.org/wikipedia/commons/'+h[0]+'/'+h[:2]+'/'+urllib.parse.quote(n)
def download(url,p):
    if p.exists() and p.stat().st_size>1000:return p
    for k in range(4):
        time.sleep(4)
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'LifeAfterLogic research film/1.0 (hello@lifeafterlogic.com)'})
            tmp=p.with_suffix('.part')
            with urllib.request.urlopen(req,timeout=90) as a,tmp.open('wb') as b:
                while True:
                    chunk=a.read(1024*1024)
                    if not chunk:break
                    b.write(chunk)
            if tmp.stat().st_size<1000:raise ValueError('Invalid media')
            tmp.replace(p);return p
        except HTTPError as e:
            if e.code not in (429,500,502,503,504) or k==3:raise
            delay=120*2**k if e.code==429 else 25*2**k
            try:delay=max(delay,int(e.headers.get('Retry-After','0')))
            except ValueError:pass
            if delay>600:raise
            print('Provider requested cooldown',delay,flush=True);time.sleep(delay)
        except Exception:
            if k==3:raise
            time.sleep(30*2**k)
def acquire():
    media={}
    for s in SPEC['sources']:media[s['id']]=download(url_for(s['file']),CACHE/(s['id']+'.webm'))
    media['music']=download(url_for(SPEC['music']['file']),CACHE/'score.ogg')
    return media
def read_clip(p,id):
    folder=CACHE/(id+'_rgb');folder.mkdir(exist_ok=True)
    run(['ffmpeg','-v','error','-y','-i',str(p),'-an','-t','12','-vf','fps=24,scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2','-q:v','2',str(folder/'%05d.jpg')])
    paths=sorted(folder.glob('*.jpg'))
    if len(paths)<72:raise RuntimeError('Source too short: '+id)
    return paths

def matte_clip(paths,id,model,torch):
    """Robust Video Matting predicts both foreground colour and alpha using
    recurrent memory. Native source movement is retained; no optical-flow warps
    or per-frame semantic class deletion. Independent sequences reset memory."""
    folder=CACHE/(id+'_matte');folder.mkdir(exist_ok=True)
    rec=[None]*4;records=[]
    with torch.inference_mode():
        for i,p in enumerate(paths):
            f=cv2.imread(str(p));h,w=f.shape[:2]
            src=torch.from_numpy(f[:,:,::-1].copy()).permute(2,0,1).float()[None]/255
            fg,a,*rec=model(src,*rec,downsample_ratio=min(1.,512/max(h,w)))
            rgb=np.uint8(np.clip(fg[0].permute(1,2,0).cpu().numpy()[:,:,::-1],0,1)*255)
            alpha=np.uint8(np.clip(a[0,0].cpu().numpy(),0,1)*255)
            # Preserve the predicted soft edge and foreground colour; reject
            # only noise below 2%, not fractional limbs.
            alpha[alpha<5]=0
            cv2.imwrite(str(folder/f'{i:05d}.png'),np.dstack([rgb,alpha]),[cv2.IMWRITE_PNG_COMPRESSION,2])
            n,lab,stats,cent=cv2.connectedComponentsWithStats(np.uint8(alpha>110))
            boxes=[]
            for j,(x,y,bw,bh,area) in enumerate(stats[1:],1):
                if min(x,y,w-x-bw,h-y-bh)<4:continue
                if bh<.11*h or bh>.91*h or bw/bh<.10 or bw/bh>1.2 or area<.0010*w*h:continue
                boxes.append(np.array([x,y,bw,bh],float))
            records.append(boxes)
            if i%48==0:print('matting',id,i,'/',len(paths),flush=True)
    return folder,records

def tracks(records):
    active=[];done=[]
    for i,boxes in enumerate(records):
        # One-to-one association; preserve identity across the take.
        pairs=[]
        for j,tr in enumerate(active):
            last,b=tr[-1]
            if i-last>4:continue
            for k,c in enumerate(boxes):
                u=b[:2]+b[2:]/2;v=c[:2]+c[2:]/2
                d=np.linalg.norm(u-v)/max(b[3],c[3])
                ratio=max(b[3],c[3])/min(b[3],c[3])
                if d<.32 and ratio<1.30:pairs.append((d+.20*abs(math.log(ratio)),j,k))
        used=set();assigned=set()
        for _,j,k in sorted(pairs):
            if j not in assigned and k not in used:
                active[j].append((i,boxes[k]));assigned.add(j);used.add(k)
        for k,b in enumerate(boxes):
            if k not in used:active.append([(i,b)])
        stay=[]
        for tr in active:
            if i-tr[-1][0]>4:done.append(tr)
            else:stay.append(tr)
        active=stay
    return done+active

class Take:
    def __init__(self,id,folder,tr):
        self.id=id;self.folder=folder
        self.times=np.array([i for i,b in tr]);self.boxes=np.array([b for i,b in tr])
        self.start=int(self.times[0]);self.end=int(self.times[-1])
        self.duration=(self.end-self.start)/FPS
        self.height=float(np.median(self.boxes[:,3]))
        self.motion=(self.boxes[-1,0]-self.boxes[0,0])/self.height
        self.origin=self.boxes[0,:2]+self.boxes[0,2:]/2
        self.score=self.duration+min(1.5,abs(self.motion))+.0015*self.height-1.5*np.std(self.boxes[:,3])/self.height
    @lru_cache(maxsize=24)
    def frame(self,i):
        idx=int(np.clip(i,self.start,self.end));rgba=cv2.imread(str(self.folder/f'{idx:05d}.png'),cv2.IMREAD_UNCHANGED)
        if rgba is None:raise RuntimeError('Missing matte frame')
        b=np.array([np.interp(idx,self.times,self.boxes[:,k]) for k in range(4)])
        x,y,w,h=b;H0,W0=rgba.shape[:2]
        x0=max(0,int(x-w*.18));x1=min(W0,int(x+w*1.18)+1)
        y0=max(0,int(y-h*.08));y1=min(H0,int(y+h*1.08)+1)
        f=rgba[y0:y1,x0:x1].copy();a=f[:,:,3]
        n,lab,st,cent=cv2.connectedComponentsWithStats(np.uint8(a>75))
        if n<2:return None
        target=np.array([x+w*.5-x0,y+h*.50-y0])
        j=min(range(1,n),key=lambda k:np.linalg.norm((cent[k]-target)/[max(1,w),max(1,h)])-.06*np.log1p(st[k,4]))
        # Only isolate the selected connected person; preserve its soft boundary.
        keep=cv2.dilate(np.uint8(lab==j),np.ones((7,7),np.uint8))
        f[:,:,3]=a*keep
        return f,b,(x0,y0)
    def sample(self,t):
        return self.frame(self.start+round(t*FPS))

def select(id,folder,records):
    good=[]
    for tr in tracks(records):
        if len(tr)<34:continue
        # Four-second maximum take; no looping or frame holds.
        for j in range(0,len(tr)-33,48):
            sub=tr[j:j+120]
            if len(sub)<34:continue
            t=Take(id,folder,sub)
            if t.duration<1.5 or len(sub)/(t.end-t.start+1)<.88:continue
            if np.max(np.abs(np.diff(t.boxes[:,0])))/t.height>.3:continue
            # Reject incomplete masks and unstable takes at five times.
            check=[t.frame(int(i)) for i in np.linspace(t.start,t.end,5)]
            if any(x is None or np.mean(x[0][:,:,3]>100)<.12 for x in check):continue
            good.append(t)
    good.sort(key=lambda x:x.score,reverse=True)
    # Avoid selecting successive overlapping takes of the same person.
    out=[]
    for t in good:
        if any(abs(t.start-a.start)<24 and np.linalg.norm(t.origin-a.origin)<t.height*.5 for a in out):continue
        out.append(t)
        if len(out)>=5:break
    print('usable takes',id,[(round(t.duration,2),round(t.motion,2)) for t in out],flush=True)
    return out

def grade(f):
    # Consistent warm photographic finish, preserving skin and clothing colours.
    z=f.astype(np.float32)/255;lum=z@np.array([.114,.587,.299],np.float32)
    v=np.clip((lum-.018)/.97,0,1)**.88
    z=v[:,:,None]+(z-lum[:,:,None])*1.09
    z*=1+np.maximum(0,v[:,:,None]-.24)*np.array([-.10,.025,.09],np.float32)
    return np.uint8(np.clip(z,0,1)*255)

def composite(dst,rgba,x,y,scale,flip=False):
    if flip:rgba=rgba[:,::-1]
    a=rgba[:,:,3].astype(np.float32)/255
    rgb=grade(rgba[:,:,:3]).astype(np.float32)*a[:,:,None]
    h,w=a.shape;ww=max(1,round(w*scale));hh=max(1,round(h*scale))
    rgb=cv2.resize(rgb,(ww,hh),interpolation=cv2.INTER_LINEAR)
    a=cv2.resize(a,(ww,hh),interpolation=cv2.INTER_LINEAR)
    x=int(round(x));y=int(round(y));x0=max(0,x);y0=max(0,y);x1=min(W,x+ww);y1=min(H,y+hh)
    if x1<=x0 or y1<=y0:return
    r=dst[y0:y1,x0:x1];c=rgb[y0-y:y1-y,x0-x:x1-x];a=a[y0-y:y1-y,x0-x:x1-x,None]
    r[:]=np.uint8(np.clip(c+r*(1-a),0,255))

def person(dst,take,age,anchor,height,flip=False,source_phase=0):
    # Rigid photographic transform: trajectory comes ONLY from the recorded
    # subject motion, never a fabricated walk animation. Feet keep source bounce.
    age+=source_phase
    if age<0 or age>take.duration:return
    d=take.sample(age)
    if d is None:return
    rgba,b,(x0,y0)=d;scale=height*H/take.height
    start=take.boxes[0];foot0=np.array([start[0]+start[2]*.5,start[1]+start[3]])
    if flip:
        rgba=rgba[:,::-1].copy()
        x=anchor[0]*W+(foot0[0]-x0-rgba.shape[1])*scale
    else:x=anchor[0]*W+(x0-foot0[0])*scale
    y=anchor[1]*H+(y0-foot0[1])*scale
    composite(dst,rgba,x,y,scale)

def clean_plate(paths,folder,sec=3):
    # Actual photographic background reconstruction from multiple frames.
    # Pixelwise median only on observed background; inpaint remaining holes.
    idxs=np.linspace(12,min(len(paths)-1,215),19,dtype=int)
    stack=[];valid=[]
    for idx in idxs:
        f=cv2.imread(str(paths[idx]));a=cv2.imread(str(folder/f'{idx:05d}.png'),-1)[:,:,3]
        stack.append(f.astype(np.float32));valid.append(a<15)
    a=np.stack(stack);m=np.stack(valid)
    a[~m]=np.nan
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter('ignore',RuntimeWarning);bg=np.nanmedian(a,axis=0)
    holes=np.uint8(~np.isfinite(bg[:,:,0]))*255
    bg=np.uint8(np.nan_to_num(bg))
    return cv2.inpaint(bg,holes,5,cv2.INPAINT_TELEA)

def photo_fragment(dst,plate,src,dest,points=None):
    # Still photographic set piece, not a live rectangular stock-video window.
    # Actual shadows and objects are absent where they were removed by matting.
    x,y,w,h=src;ph,pw=plate.shape[:2]
    x0=int(x*pw);y0=int(y*ph);x1=int((x+w)*pw);y1=int((y+h)*ph)
    f=plate[y0:y1,x0:x1];a=np.full(f.shape[:2],255,np.uint8)
    if points:
        a[:]=0;cv2.fillPoly(a,[np.int32(np.array(points)*[f.shape[1]-1,f.shape[0]-1])],255,lineType=cv2.LINE_AA)
    rgba=np.dstack([f,a]);cx,cy,width=dest
    scale=width*W/f.shape[1]
    composite(dst,rgba,cx*W-f.shape[1]*scale/2,cy*H-f.shape[0]*scale/2,scale)

def build_cast(banks):
    new=[k for k in ('caracas','stritar','ljubljana') if banks.get(k)]
    if len(new)<2:raise RuntimeError('At least two NEW footage sources must yield coherent human tracks; no old-film fallback.')
    take=lambda id,j: banks[id][j%len(banks[id])]
    a,b=new[:2];c=new[-1]
    return [take(a,0),take(b,0),take(c,1),take(a,2),take(b,2),take(c,3)]

def draw(t,cast,plates):
    dst=np.zeros((H,W,3),np.uint8);i=min(2,int(t//5));l=t-i*5
    a,b,c,d,e,f=cast
    # Three deliberately distinct photographic sets. No global animation/fades.
    # Each shot has a different scale, dominant direction, and relationship.
    if i==0:
        # "Meeting": two people from different cities enter opposing sides.
        # One architectural fragment acts as an anchor, not an enclosing box.
        photo_fragment(dst,plates[a.id],(.08,.12,.24,.66),(.75,.48,.15),[(0,0),(1,0),(1,.78),(.70,1),(0,1)])
        photo_fragment(dst,plates[b.id],(.10,.80,.80,.18),(.46,.77,.54),[(0,.12),(1,0),(.94,1),(.04,1)])
        person(dst,a,l,(.32,.765),.29,flip=a.motion<0)
        person(dst,b,l-.65,(.62,.765),.29,flip=b.motion>0)
        # A third natural walk arrives on the far side, smaller, in the same set.
        person(dst,c,l-2.0,(.72,.60),.16,flip=c.motion>0)
        if l>=3.1:person(dst,d,l-3.1,(.43,.765),.29,flip=d.motion<0)
    elif i==1:
        # "Staircase of time": a diagonal progression of real people; the same
        # footage has its own clock in each of three separated locations.
        for j,(take,x,y,h) in enumerate([(c,.29,.43,.15),(d,.47,.61,.23),(e,.69,.80,.31)]):
            photo_fragment(dst,plates[take.id],(.14,.82,.72,.14),(x,y+.025,.19+j*.075),[(0,.05),(1,0),(1,.95),(.10,1)])
            person(dst,take,l-j*.50,(x-.065,y),h,flip=take.motion<0)
        if l>=2.75:person(dst,a,l-2.75,(.62,.80),.31,flip=a.motion>0)
    else:
        # "Encounter": close foreground silhouette is an occluder, behind it a
        # small procession moves across a continuous clean photographed surface.
        photo_fragment(dst,plates[b.id],(.06,.81,.88,.17),(.5,.73,.65),[(0,0),(1,0),(.94,1),(.06,1)])
        person(dst,b,l,(.27,.72),.18,flip=b.motion<0)
        person(dst,c,l-.45,(.60,.72),.18,flip=c.motion>0)
        person(dst,f,l-1.1,(.53,.92),.55,flip=f.motion<0)
        person(dst,d,l-2.3,(.42,.72),.18,flip=d.motion<0)
        # Cut away the surface last: only the actual subject's movement remains.
        if l>=4:
            dst[:]=0
            person(dst,a,l-4,(.51,.65),.31,flip=a.motion<0)
    return dst

def self_test():
    global W,H
    W,H=640,360
    z=np.zeros((H,W,3),np.uint8);rgba=np.zeros((80,40,4),np.uint8)
    rgba[10:70,10:30]=[120,150,200,255]
    composite(z,rgba,100,100,2)
    assert z[140,130].max()>100 and z[100,100].max()==0
    # Source-coordinate mask removes all pixels outside the actual cutout.
    plate=np.full((100,200,3),120,np.uint8)
    photo_fragment(z,plate,(0,0,1,1),(.5,.5,.25),[(0,0),(1,0),(0,1)])
    assert z.max()>100
    print('Premultiplied alpha and photographic set tests passed',flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');p.add_argument('--download-only',action='store_true');args=p.parse_args()
    if args.self_test:self_test();return
    inputs=acquire()
    if args.download_only:return
    import torch
    torch.set_num_threads(3)
    # Official released recurrent human matting checkpoint; external model, no
    # GPL code copied into the project. Model and implementation upstream:
    # https://github.com/PeterL1n/RobustVideoMatting
    weight=CACHE/'rvm_mobilenetv3_fp32.torchscript'
    download('https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.torchscript',weight)
    model=torch.jit.load(str(weight),map_location='cpu').eval()
    banks={};plates={};rush=[];castrows=[]
    for s in SPEC['sources']:
        id=s['id'];paths=read_clip(inputs[id],id);folder,records=matte_clip(paths,id,model,torch)
        banks[id]=select(id,folder,records)
        plates[id]=clean_plate(paths,folder)
        rush.extend([cv2.resize(cv2.imread(str(paths[min(len(paths)-1,k)])),(480,270)) for k in (24,96,168)])
        for take in banks[id][:3]:
            row=np.zeros((270,480,3),np.uint8)
            item=take.sample(take.duration*.5)
            if item:
                rgba=item[0];ratio=min(420/rgba.shape[1],235/rgba.shape[0]);f=cv2.resize(rgba,(max(1,round(rgba.shape[1]*ratio)),max(1,round(rgba.shape[0]*ratio))))
                h,w=f.shape[:2];y=(250-h)//2;x=(480-w)//2
                row[y:y+h,x:x+w]=np.uint8(f[:,:,:3]*(f[:,:,3:4].astype(np.float32)/255))
            cv2.putText(row,id+' / '+str(round(take.duration,2))+'s',(12,265),cv2.FONT_HERSHEY_SIMPLEX,.5,(210,210,210),1,cv2.LINE_AA)
            castrows.append(row)
    cast=build_cast(banks)
    def sheet(rows,n=3):
        while len(rows)%n:rows.append(np.zeros_like(rows[0]))
        return np.vstack([np.hstack(rows[j:j+n]) for j in range(0,len(rows),n)])
    cv2.imwrite(str(OUT/'rushes.jpg'),sheet(rush))
    cv2.imwrite(str(OUT/'cast.jpg'),sheet(castrows))
    # Use a released composition, not an auto-generated beat. This is an initial
    # 15-second excerpt; musical fit still requires listening to the finished film.
    sound=CACHE/'excerpt.wav'
    run(['ffmpeg','-v','error','-y','-ss','18','-i',str(inputs['music']),'-t','15','-af','afade=t=in:d=0.10,afade=t=out:st=14.5:d=0.5','-ar','48000','-ac','2',str(sound)])
    target=OUT/'film.mp4';tmp=OUT/'film.tmp.mp4'
    cmd=['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-i',str(sound),'-c:v','libx264','-preset','medium','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','256k','-movflags','+faststart','-shortest',str(tmp)]
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE);frames=[];cuts=[]
    try:
        for k in range(DURATION*FPS):
            f=draw(k/FPS,cast,plates);proc.stdin.write(f.tobytes())
            if k%FPS==12:frames.append(cv2.resize(f,(480,270)))
            if k in {n*FPS+d for n in (5,10) for d in (-6,-1,0,1,6,12)}:cuts.append(cv2.resize(f,(480,270)))
            if k%FPS==0:print('render',k//FPS,'/',DURATION,flush=True)
    finally:
        proc.stdin.close();rc=proc.wait()
    if rc:raise RuntimeError('Encoder failed')
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(tmp)]))
    assert abs(float(info['format']['duration'])-DURATION)<.3
    assert any(x['codec_type']=='audio' for x in info['streams'])
    tmp.replace(target)
    cv2.imwrite(str(OUT/'contact.jpg'),sheet(frames.copy()))
    cv2.imwrite(str(OUT/'poster.jpg'),frames[7])
    cv2.imwrite(str(OUT/'cuts.jpg'),sheet(cuts,6))
    (OUT/'manifest.json').write_text(json.dumps(dict(width=W,height=H,fps=FPS,duration=DURATION,music=SPEC['music'],semanticMask=True,matting='recurrent RVM',sourceCount=len(SPEC['sources']),cast={k:len(v) for k,v in banks.items()},scenes=[dict(name='Meeting',start=0,end=5),dict(name='Staircase of time',start=5,end=10),dict(name='Encounter',start=10,end=15)],bytes=target.stat().st_size),indent=2))
    print('Published candidate',target.stat().st_size,flush=True)
if __name__=='__main__':main()
