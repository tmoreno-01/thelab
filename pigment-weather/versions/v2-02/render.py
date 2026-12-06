#!/usr/bin/env python3
"""Pigment Weather II: offline directional pigment plates and tracked ribbon synthesis.
Input footage is analyzed in full before any artwork frames are synthesized.
CPU baseline uses OpenCV DIS. Optional RAFT uses a local CUDA GPU.
"""
import argparse, json, math, pathlib, subprocess, tempfile
import cv2
import numpy as np
from skimage.segmentation import felzenszwalb
from skimage.measure import regionprops
import imageio_ffmpeg

def args():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("input",type=pathlib.Path)
    p.add_argument("--out",type=pathlib.Path,default=pathlib.Path("renders"))
    p.add_argument("--seconds",type=float,default=12)
    p.add_argument("--start",type=float,default=0)
    p.add_argument("--fps",type=int,default=24)
    p.add_argument("--analysis-width",type=int,default=640)
    p.add_argument("--width",type=int,default=1920)
    p.add_argument("--keyframe",type=int,default=36,help="Region segmentation interval in frames")
    p.add_argument("--flow",choices=["dis","raft"],default="dis")
    p.add_argument("--strength",type=float,default=1.0)
    p.add_argument("--ribbons",type=float,default=.85,help="Density of directional pigment cuts, 0 to 2")
    p.add_argument("--abstraction",type=float,default=.9,help="Opacity and colour reduction, 0 to 1")
    p.add_argument("--palette",choices=["natural","nocturne"],default="natural")
    p.add_argument("--cache",type=pathlib.Path,help="Optional motion archive (.npz); regenerated on each render")
    return p.parse_args()

def read_clip(a):
    cap=cv2.VideoCapture(str(a.input))
    if not cap.isOpened(): raise RuntimeError("Cannot open source video")
    fps=cap.get(cv2.CAP_PROP_FPS) or 30
    total=cap.get(cv2.CAP_PROP_FRAME_COUNT)
    w=a.analysis_width; h=round(w*9/16/2)*2
    frames=[]
    # Sequential decode, sampling by source frame index. No random seeking per frame.
    first=round(a.start*fps)
    cap.set(cv2.CAP_PROP_POS_FRAMES,first)
    index=first-1; frame=None
    for n in range(round(a.seconds*a.fps)):
        target=first+round(n*fps/a.fps)
        if total>0 and target>=total: break
        while index<target:
            ok,frame=cap.read()
            if not ok: break
            index+=1
        if index<target or frame is None: break
        sh,sw=frame.shape[:2]; cw=min(sw,round(sh*16/9)); ch=round(cw*9/16)
        x=(sw-cw)//2;y=(sh-ch)//2
        frames.append(cv2.resize(frame[y:y+ch,x:x+cw],(w,h),interpolation=cv2.INTER_AREA))
    cap.release()
    if len(frames)<3: raise RuntimeError("Need at least three decoded frames")
    return np.stack(frames)

def flow_engine(name):
    if name=="dis":
        engine=cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        engine.setUseSpatialPropagation(True)
        def calc(a,b):
            return engine.calc(cv2.cvtColor(a,cv2.COLOR_BGR2GRAY),cv2.cvtColor(b,cv2.COLOR_BGR2GRAY),None)
        return calc
    import torch
    from torchvision.models.optical_flow import raft_small, Raft_Small_Weights
    device=torch.device("cuda" if torch.cuda.is_available() else "cpu")
    weights=Raft_Small_Weights.DEFAULT
    model=raft_small(weights=weights,progress=True).to(device).eval()
    preprocess=weights.transforms()
    def calc(a,b):
        h,w=a.shape[:2]; ph=(-h)%8;pw=(-w)%8
        def tensor(x):
            x=cv2.copyMakeBorder(x,0,ph,0,pw,cv2.BORDER_REFLECT_101)
            return torch.from_numpy(cv2.cvtColor(x,cv2.COLOR_BGR2RGB)).permute(2,0,1).unsqueeze(0).to(device)
        x,y=preprocess(tensor(a),tensor(b))
        with torch.inference_mode(): z=model(x,y,num_flow_updates=12)[-1]
        return z[0,:,:h,:w].permute(1,2,0).cpu().numpy()
    print("RAFT device:",device,flush=True)
    return calc

def sample(field,points):
    x=np.clip(points[:,0],0,field.shape[1]-1.001)
    y=np.clip(points[:,1],0,field.shape[0]-1.001)
    ix=x.astype(np.int32);iy=y.astype(np.int32);u=(x-ix)[:,None];v=(y-iy)[:,None]
    return ((1-u)*field[iy,ix]+u*field[iy,ix+1])*(1-v)+((1-u)*field[iy+1,ix]+u*field[iy+1,ix+1])*v

def analyze(frames,a):
    calc=flow_engine(a.flow); f=[]; b=[]
    for i in range(len(frames)-1):
        u=calc(frames[i],frames[i+1]);v=calc(frames[i+1],frames[i])
        # Forward/back consistency suppresses unreliable matches and occlusions.
        h,w=u.shape[:2]; yy,xx=np.mgrid[:h,:w].astype(np.float32)
        vb=cv2.remap(v,xx+u[...,0],yy+u[...,1],cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
        uf=cv2.remap(u,xx+v[...,0],yy+v[...,1],cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
        conf=np.exp(-np.linalg.norm(u+vb,axis=-1)/2.5)
        confb=np.exp(-np.linalg.norm(v+uf,axis=-1)/2.5)
        u=np.clip(u,-24,24)*conf[...,None];v=np.clip(v,-24,24)*confb[...,None]
        f.append(cv2.GaussianBlur(u,(0,0),.7));b.append(cv2.GaussianBlur(v,(0,0),.7))
        if i%24==0: print("Analysis",i+1,"/",len(frames)-1,flush=True)
    f=np.asarray(f,np.float32);b=np.asarray(b,np.float32)
    # Long-window local motion energy; remove dominant camera translation for the energy map only.
    med=np.median(f.reshape(len(f),-1,2),axis=1)
    energy=np.linalg.norm(f-med[:,None,None,:],axis=-1)
    energy=np.concatenate([energy,energy[-1:]],axis=0)
    activity=np.zeros_like(energy)
    for i in range(len(energy)):
        activity[i]=np.mean(energy[max(0,i-5):min(len(energy),i+6)],axis=0)
    activity=np.clip(activity/max(float(np.percentile(activity,90)),.35),0,1)
    if a.cache:
        a.cache.parent.mkdir(parents=True,exist_ok=True)
        np.savez_compressed(a.cache,forward=f.astype(np.float16),backward=b.astype(np.float16),activity=activity.astype(np.float16),fps=a.fps)
    return f,b,activity

def grade(im,palette):
    x=im.astype(np.float32)/255
    y=x[...,2]*.2126+x[...,1]*.7152+x[...,0]*.0722
    if palette=="nocturne":
        tone=np.power(y,1.75)*1.13; saturation=1.22
    else:
        tone=np.clip((y-.025)*1.10,0,1); saturation=1.15
    rgb=tone[...,None]+(x-y[...,None])*saturation*(tone[...,None]+.035)/(y[...,None]+.035)
    return np.clip(rgb*255,0,255).astype(np.uint8)

def extract(frame,activity,scale,min_size,level,flow,ribbon_density):
    rgb=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
    labels=felzenszwalb(rgb,scale=scale,sigma=.65,min_size=min_size)
    shapes=[]
    h,w=frame.shape[:2]
    grey=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY).astype(np.float32)
    gx=cv2.Sobel(grey,cv2.CV_32F,1,0,ksize=3)
    gy=cv2.Sobel(grey,cv2.CV_32F,0,1,ksize=3)
    def append_contour(contour,x,y,col,motion,spread,area,epsilon):
        if cv2.contourArea(contour)<3:return
        p=cv2.approxPolyDP(contour,epsilon,True).reshape(-1,2).astype(np.float32)
        if len(p)<3:return
        p+=np.array([x,y],np.float32)
        q=[]
        for j in range(len(p)):
            u,v=p[j],p[(j+1)%len(p)]
            n=max(1,min(24,math.ceil(float(np.linalg.norm(v-u))/3)))
            q.extend(u+(v-u)*t/n for t in range(n))
        shapes.append((np.asarray(q,np.float32),col,motion,spread,float(area)))
    for r in regionprops(labels+1):
        if r.area<min_size:continue
        y,x,y2,x2=r.bbox
        mask=r.image.astype(np.uint8)
        pixels=frame[y:y2,x:x2][r.image]
        col=np.median(pixels,axis=0).astype(np.float32)
        motion=float(np.mean(activity[y:y2,x:x2][r.image]))
        spread=float(np.std(pixels.astype(np.float32),axis=0).mean())
        contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        for c in contours:
            if cv2.contourArea(c)>=max(3,min_size*.2):
                append_contour(c,x,y,col,motion,spread,r.area,.55 if level==0 else .32)
        if level!=1 or ribbon_density<=0 or r.area<100 or (spread<8 and motion<.14):continue
        # Direction is an axial consensus of local image structure, region shape and measured motion.
        iy,ix=np.nonzero(mask); coords=np.column_stack((ix,iy)).astype(np.float32)
        center=coords.mean(axis=0);d=coords-center
        cov=d.T@d/max(len(d),1)
        vals,vecs=np.linalg.eigh(cov);axis=vecs[:,-1]
        a=math.atan2(float(axis[1]),float(axis[0]))
        coherence=float((vals[-1]-vals[0])/max(vals[-1]+vals[0],1))
        dx=gx[y:y2,x:x2][r.image];dy=gy[y:y2,x:x2][r.image]
        jxx=float(np.mean(dx*dx));jyy=float(np.mean(dy*dy));jxy=float(np.mean(dx*dy))
        theta=.5*math.atan2(2*jxy,jxx-jyy)+math.pi/2
        edge_coherence=math.hypot(jxx-jyy,2*jxy)/max(jxx+jyy,1)
        mv=np.mean(flow[y:y2,x:x2][r.image],axis=0)
        ma=math.atan2(float(mv[1]),float(mv[0]))
        mw=min(.75,float(np.linalg.norm(mv))*.5)*motion
        z=(.25+coherence)*np.exp(2j*a)+edge_coherence*np.exp(2j*theta)+mw*np.exp(2j*ma)
        angle=.5*np.angle(z);tangent=np.array([math.cos(angle),math.sin(angle)],np.float32)
        normal=np.array([-tangent[1],tangent[0]],np.float32)
        along=d@tangent;across=d@normal
        amin,amax=float(along.min()),float(along.max())
        bmin,bmax=float(across.min()),float(across.max())
        if amax-amin<9 or bmax-bmin<4:continue
        # Variable-width pigment ribbons stay inside the actual connected region.
        # Seed is fixed per keyframe region; every ribbon contour is tracked like its parent.
        rng=np.random.default_rng(int(r.label)*137+level*8191)
        spacing=max(3.0,9.0/(.4+ribbon_density)*(1-.35*motion))
        b=bmin+spacing*.45
        while b<bmax and spacing>0:
            width=spacing*rng.uniform(.25,.72)
            ts=np.linspace(amin-2,amax+2,max(5,min(35,int((amax-amin)/4))))
            wobble=np.sin(ts*.13+rng.uniform(0,6.28))*min(width*.48,1.7)
            widths=width*(.7+.3*np.sin(np.linspace(0,math.pi,len(ts))))
            top=center+ts[:,None]*tangent+(b+wobble+widths*.5)[:,None]*normal
            bot=center+ts[:,None]*tangent+(b+wobble-widths*.5)[:,None]*normal
            poly=np.rint(np.concatenate([top,bot[::-1]])).astype(np.int32)
            cut=np.zeros_like(mask);cv2.fillPoly(cut,[poly],1);cut&=mask
            sel=cut.astype(bool)
            if np.count_nonzero(sel)>=8:
                ccol=np.median(frame[y:y2,x:x2][sel],axis=0).astype(np.float32)
                # Contrast comes from actual pigment differences, not random hue or fake lighting.
                ccol=np.clip(col+(ccol-col)*1.6,0,255)
                cs,_=cv2.findContours(cut,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
                for c in cs:
                    if cv2.contourArea(c)>=5:
                        append_contour(c,x,y,ccol,motion,spread,-float(np.count_nonzero(sel)),.28)
            b+=spacing*rng.uniform(.8,1.35)
    # Paint broad areas before small details; cuts follow all parent bodies.
    return sorted(shapes,key=lambda q:(q[4]<0,-abs(q[4])))

def track_layers(layers,k,lo,hi,forward,backward):
    # Cache every trajectory, forward and backward from each segmentation keyframe.
    lengths=[len(p) for layer in layers for p,*_ in layer]
    if not lengths:return {}
    pts=np.concatenate([p for layer in layers for p,*_ in layer],axis=0)
    tracks={k:pts.copy()}
    for i in range(k,hi):
        pts=pts+sample(forward[i],pts);tracks[i+1]=pts.copy()
    pts=tracks[k].copy()
    for i in range(k-1,lo-1,-1):
        pts=pts+sample(backward[i],pts);tracks[i]=pts.copy()
    return tracks

def render_key(layers,points,frame,flow,activity,sz,strength,mode,abstraction):
    h,w=frame.shape[:2];ow,oh=sz;s=np.array([ow/w,oh/h],np.float32)
    # A deliberately reduced colour ground instead of a photograph with a translucent effect.
    smooth=cv2.bilateralFilter(frame,9,35,7).astype(np.float32)
    lum=smooth@np.array([.0722,.7152,.2126],np.float32)
    step=8+18*abstraction
    ground=np.clip(smooth+(np.round(lum/step)*step-lum)[...,None]*abstraction,0,255)
    ground=cv2.resize(ground,sz,interpolation=cv2.INTER_CUBIC)
    if mode=="geometry":ground=ground*.31
    base=ground.astype(np.float32)
    pos=0
    for level,layer in enumerate(layers):
        layer_rgb=np.zeros((oh,ow,3),np.uint8)
        alpha=np.zeros((oh,ow),np.uint8)
        for p,col,motion,spread,area in layer:
            n=len(p);q=points[pos:pos+n].copy();pos+=n
            center=q.mean(axis=0);ix=int(np.clip(center[0],0,w-1));iy=int(np.clip(center[1],0,h-1))
            vel=flow[iy,ix];m=.65*motion+.35*float(activity[iy,ix])
            ribbon=area<0
            if level==2 and (spread<10 and m<.18):continue
            if level==2 and abs(area)<15 and m<.45:continue
            # Continuous, bounded strain from measured local differential motion.
            d=q-center
            local=sample(flow,q);mean=local.mean(axis=0)
            delta=np.clip(local-mean,-3,3)
            q+=delta*strength*(1.2 if ribbon else .65)*(0.25+m)
            q+=mean[None,:]*strength*m*(.9 if ribbon else .45)
            current=smooth[iy,ix];c=col*.92+current*.08
            l=float(c@np.array([.0722,.7152,.2126]))
            steps=[24,13,7];quant=steps[level]*(.35+.65*abstraction)
            c=np.clip(c+(round(l/quant)*quant-l)*abstraction,0,255)
            if ribbon:c=np.clip(col*.88+c*.12,0,255)
            if mode=="geometry":
                opacity=(.9 if level<2 else .78)
            else:
                opacity=[.88,.90,.62][level]*(.55+.45*abstraction)
                if ribbon:opacity=.90*(.45+.55*abstraction)
                elif level==2:opacity*=.42+.58*max(m,min(1,spread/32))
            contour=np.rint(q*s).astype(np.int32)
            cv2.fillPoly(layer_rgb,[contour],tuple(int(x) for x in c),lineType=cv2.LINE_8)
            cv2.fillPoly(alpha,[contour],int(np.clip(opacity*255,0,255)),lineType=cv2.LINE_8)
        # Premultiplied antialiasing prevents dark seams at pigment boundaries.
        weight=alpha.astype(np.float32)[...,None]/255
        premul=layer_rgb.astype(np.float32)*weight
        weight=cv2.GaussianBlur(weight[:,:,0],(3,3),.48)[...,None]
        premul=cv2.GaussianBlur(premul,(3,3),.48)
        base=base*(1-weight)+premul
    if mode=="film":
        # A restrained source-derived granular residual, only in low-motion passages.
        fine=frame.astype(np.float32)-cv2.GaussianBlur(frame,(0,0),1.1).astype(np.float32)
        residual=np.clip(fine,-14,14)*(1-activity[...,None])*(1-abstraction*.72)*.5
        base+=cv2.resize(residual,sz,interpolation=cv2.INTER_LINEAR)
    return np.clip(base,0,255).astype(np.uint8)

class Writer:
    def __init__(self,path,w,h,fps):
        self.p=subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(),"-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","bgr24","-s",f"{w}x{h}","-r",str(fps),"-i","-","-an","-c:v","libx264","-preset","fast","-crf","19","-pix_fmt","yuv420p","-movflags","+faststart",str(path)],stdin=subprocess.PIPE)
    def write(self,im):self.p.stdin.write(np.ascontiguousarray(im).tobytes())
    def close(self):
        self.p.stdin.close()
        if self.p.wait()!=0:raise RuntimeError("FFmpeg encoding failed")

def main():
    a=args()
    if a.fps<1 or a.width<320 or a.analysis_width<160 or a.keyframe<2 or not 0<=a.abstraction<=1 or not 0<=a.ribbons<=2 or not 0<=a.strength<=3:raise ValueError("Invalid render settings")
    a.out.mkdir(parents=True,exist_ok=True)
    frames=read_clip(a);n,h,w,_=frames.shape
    print("Decoded",n,"frames at",w,h,flush=True)
    forward,backward,activity=analyze(frames,a)
    # Keyframes include both clip ends; each region set is tracked across adjacent intervals.
    keys=sorted(set(range(0,n,a.keyframe))|{n-1})
    graded=np.stack([grade(x,a.palette) for x in frames])
    ow=a.width//2*2;oh=round(ow*9/16/2)*2;sz=(ow,oh)
    writers={k:Writer(a.out/(k+".mp4"),ow,oh,a.fps) for k in ["film","geometry","source","motion"]}
    regions={};trajectories={}
    def get(k):
        if k not in regions:
            j=keys.index(k);lo=keys[max(0,j-1)];hi=keys[min(len(keys)-1,j+1)]
            layers=[extract(graded[k],activity[k],scale,minsize,l,forward[min(k,n-2)],a.ribbons) for l,(scale,minsize) in enumerate([(420,150),(145,36),(48,12)])]
            regions[k]=layers;trajectories[k]=track_layers(layers,k,lo,hi,forward,backward)
            print("Keyframe",k,"regions",[len(x) for x in layers],flush=True)
        return regions[k],trajectories[k]
    try:
        for i in range(n):
            j=min(len(keys)-2,int(np.searchsorted(keys,i,side="right"))-1);ka,kb=keys[j],keys[j+1]
            la,ta=get(ka);lb,tb=get(kb)
            t=(i-ka)/max(1,kb-ka);t=t*t*(3-2*t)
            flow=forward[min(i,n-2)]
            for mode in ["film","geometry"]:
                im1=render_key(la,ta[i],graded[i],flow,activity[i],sz,a.strength,mode,a.abstraction)
                im2=render_key(lb,tb[i],graded[i],flow,activity[i],sz,a.strength,mode,a.abstraction)
                im=cv2.addWeighted(im1,1-t,im2,t,0)
                writers[mode].write(im)
                if i==n//2 and mode=="film":cv2.imwrite(str(a.out/"poster.jpg"),im,[cv2.IMWRITE_JPEG_QUALITY,91])
            writers["source"].write(cv2.resize(frames[i],sz,interpolation=cv2.INTER_CUBIC))
            # Diagnostic: actual flow vectors, not part of finished art.
            hsv=np.zeros((h,w,3),np.uint8);mag,ang=cv2.cartToPolar(flow[...,0],flow[...,1])
            hsv[...,0]=(ang*90/np.pi).astype(np.uint8);hsv[...,1]=np.clip(activity[i]*255,0,255).astype(np.uint8);hsv[...,2]=np.clip(40+mag*85,0,255).astype(np.uint8)
            writers["motion"].write(cv2.resize(cv2.cvtColor(hsv,cv2.COLOR_HSV2BGR),sz))
            for k in list(regions):
                if k<ka:del regions[k];del trajectories[k]
            if i%24==0:print("Synthesis",i,"/",n,flush=True)
    finally:
        for wr in writers.values():wr.close()
    (a.out/"manifest.json").write_text(json.dumps({"frames":n,"fps":a.fps,"duration":n/a.fps,"analysis":[w,h],"output":[ow,oh],"flow":a.flow,"palette":a.palette,"keyframes":keys,"source":a.input.name,"strength":a.strength,"abstraction":a.abstraction,"ribbons":a.ribbons,"version":"v2-02"},indent=2))
    print("Render complete:",a.out,flush=True)
if __name__=="__main__":main()
