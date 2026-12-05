#!/usr/bin/env python3
"""Pigment Weather II: offline motion archive and tracked contour synthesis.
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
    p.add_argument("--keyframe",type=int,default=18,help="Region segmentation interval in frames")
    p.add_argument("--flow",choices=["dis","raft"],default="dis")
    p.add_argument("--strength",type=float,default=.85)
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

def extract(frame,activity,scale,min_size,level):
    # Graph segmentation follows connected colour boundaries, not an arbitrary brush grid.
    rgb=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
    labels=felzenszwalb(rgb,scale=scale,sigma=.65,min_size=min_size)
    shapes=[]
    for r in regionprops(labels+1):
        if r.area<min_size or r.area>frame.shape[0]*frame.shape[1]*.45: continue
        y,x,y2,x2=r.bbox
        mask=r.image.astype(np.uint8)
        contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        pixels=frame[y:y2,x:x2][r.image]
        col=np.median(pixels,axis=0).astype(np.float32)
        motion=float(np.mean(activity[y:y2,x:x2][r.image]))
        spread=float(np.std(pixels.astype(np.float32),axis=0).mean())
        for contour in contours:
            if cv2.contourArea(contour)<max(3,min_size*.28):continue
            epsilon=(.65 if level==0 else .38)+.55*motion
            p=cv2.approxPolyDP(contour,epsilon,True).reshape(-1,2).astype(np.float32)
            if len(p)<3:continue
            p+=np.array([x,y],np.float32)
            # Resample contour edges so the motion field can bend them locally.
            q=[]
            for j in range(len(p)):
                u=p[j];v=p[(j+1)%len(p)]; n=max(1,min(10,math.ceil(float(np.linalg.norm(v-u))/4)))
                q.extend(u+(v-u)*t/n for t in range(n))
            p=np.asarray(q,np.float32)
            shapes.append((p,col,motion,spread,float(r.area)))
    return shapes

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

def render_key(layers,points,frame,flow,activity,sz,strength,mode):
    h,w=frame.shape[:2]; ow,oh=sz; s=np.array([ow/w,oh/h],np.float32)
    # Photographic base is retained selectively. Geometry mode starts from a dark colour ground.
    base=cv2.resize(frame,sz,interpolation=cv2.INTER_CUBIC).astype(np.float32)
    if mode=="geometry":base*=.16
    pos=0
    for level,layer in enumerate(layers):
        layer_rgb=np.zeros((oh,ow,3),np.uint8)
        alpha=np.zeros((oh,ow),np.uint8)
        for p,col,motion,spread,area in layer:
            n=len(p); q=points[pos:pos+n].copy();pos+=n
            center=q.mean(axis=0);ix=int(np.clip(center[0],0,w-1));iy=int(np.clip(center[1],0,h-1))
            vel=flow[iy,ix];m=.55*motion+.45*float(activity[iy,ix])
            # Region geometry is deformed along local flow, with deformation varying by layer and motion.
            speed=float(np.linalg.norm(vel));direction=vel/max(speed,.001)
            d=q-center
            if level<2:
                q+=np.outer(d@direction,direction)*(strength*m*(.65 if level==0 else .35))
                q+=vel[None,:]*strength*m*(1.7 if level==0 else .8)
            # Controlled colour discretization and distinct adjacent tonal masses.
            current=frame[iy,ix].astype(np.float32)
            c=col*.78+current*.22
            lum=float(c@[.0722,.7152,.2126])
            step=19 if level==0 else 10 if level==1 else 5
            c=np.clip(c+(round(lum/step)*step-lum)*strength,0,255)
            # Preserve luminous botanical accents; do not draw ornamental marks in featureless shadows.
            if level==2 and (lum<34 and spread<12):continue
            if mode=="geometry":
                opacity=[.82,.88,.85][level]*(.45+.55*m)
            else:
                opacity=[.60,.65,.57][level]*strength*(.38+.62*m)
                if level==2:opacity*=.55+.45*min(1,spread/25)
            contour=np.round(q*s).astype(np.int32)
            cv2.fillPoly(layer_rgb,[contour],tuple(int(x) for x in c),lineType=cv2.LINE_8)
            cv2.fillPoly(alpha,[contour],int(np.clip(opacity*255,0,255)),lineType=cv2.LINE_8)
        # Subpixel antialiasing, not a blur over the whole composition.
        weight=cv2.GaussianBlur(alpha,(3,3),.40).astype(np.float32)[...,None]/255
        base=base*(1-weight)+layer_rgb.astype(np.float32)*weight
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
    if a.fps<1 or a.width<320 or a.analysis_width<160 or a.keyframe<2:raise ValueError("Invalid render settings")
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
            layers=[extract(graded[k],activity[k],scale,minsize,l) for l,(scale,minsize) in enumerate([(220,100),(85,28),(35,9)])]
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
                im1=render_key(la,ta[i],graded[i],flow,activity[i],sz,a.strength,mode)
                im2=render_key(lb,tb[i],graded[i],flow,activity[i],sz,a.strength,mode)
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
    (a.out/"manifest.json").write_text(json.dumps({"frames":n,"fps":a.fps,"duration":n/a.fps,"analysis":[w,h],"output":[ow,oh],"flow":a.flow,"palette":a.palette,"keyframes":keys,"source":a.input.name,"strength":a.strength},indent=2))
    print("Render complete:",a.out,flush=True)
if __name__=="__main__":main()
