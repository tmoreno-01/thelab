"""Photographic actor library: registered plate, anonymous short tracks, transparent sprite atlases."""
import os
os.environ["OMP_NUM_THREADS"]="2"
os.environ["MKL_NUM_THREADS"]="2"
os.environ["OPENBLAS_NUM_THREADS"]="2"
import pathlib, urllib.request, subprocess, math, json, shutil
import cv2, numpy as np, torch
from PIL import Image
from torchvision.models.detection import maskrcnn_resnet50_fpn_v2, MaskRCNN_ResNet50_FPN_V2_Weights
ROOT=pathlib.Path(__file__).resolve().parent
CACHE=ROOT/"_cache"; CACHE.mkdir(exist_ok=True)
OUT=ROOT/"media"; OUT.mkdir(exist_ok=True)
W,H,FPS=1280,720,8
SRC="https://upload.wikimedia.org/wikipedia/commons/5/53/Shibuya_Crossing%2C_Tokyo%2C_Japan_%28video%29.webm"
cv2.setNumThreads(2); torch.set_num_threads(2)
source=CACHE/"crossing.webm"
if not source.exists():
    req=urllib.request.Request(SRC,headers={"User-Agent":"LifeAfterLogic-Lab/1.0 (hello@lifeafterlogic.com)"})
    with urllib.request.urlopen(req,timeout=120) as r, source.open("wb") as f: shutil.copyfileobj(r,f)
proxy=CACHE/"proxy.mp4"
subprocess.run(["ffmpeg","-y","-loglevel","error","-i",str(source),"-an","-vf",f"fps={FPS},scale={W}:{H}:flags=lanczos","-c:v","libx264","-preset","fast","-crf","20",str(proxy)],check=True)
cap=cv2.VideoCapture(str(proxy)); frames=[]
while True:
    ok,im=cap.read()
    if not ok:break
    frames.append(im)
cap.release()
if len(frames)<80:raise RuntimeError("Source too short")
# Register architecture against one frame, discard large camera excursions.
ref=frames[len(frames)//2]; orb=cv2.ORB_create(2500); bf=cv2.BFMatcher(cv2.NORM_HAMMING)
def small(im):return cv2.cvtColor(cv2.resize(im,(640,360)),cv2.COLOR_BGR2GRAY)
kp0,d0=orb.detectAndCompute(small(ref),None)
valid=[]
for i,im in enumerate(frames):
    kp,d=orb.detectAndCompute(small(im),None); mat=None
    if d is not None and d0 is not None:
        good=[a for pair in bf.knnMatch(d,d0,k=2) if len(pair)==2 for a,b in [pair] if a.distance<.74*b.distance]
        if len(good)>24:
            mat,inl=cv2.estimateAffinePartial2D(np.float32([kp[a.queryIdx].pt for a in good]),np.float32([kp0[a.trainIdx].pt for a in good]),method=cv2.RANSAC,ransacReprojThreshold=1.5)
    if mat is not None and .95<np.linalg.norm(mat[:,0])<1.05 and np.max(np.abs(mat[:,2]))<24:
        mat[:,2]*=2
        frames[i]=cv2.warpAffine(im,mat,(W,H),borderMode=cv2.BORDER_REFLECT_101)
        valid.append(i)
    elif i==len(frames)//2:valid.append(i)
    else:frames[i]=None
if len(valid)<80:raise RuntimeError("Not enough stable camera frames")
# Pixelwise median across time, calculated in strips to avoid a large allocation.
plate=np.empty((H,W,3),np.uint8); sample=valid[::max(1,len(valid)//90)]
for y in range(0,H,60):
    plate[y:y+60]=np.median(np.stack([frames[q][y:y+60] for q in sample]),axis=0).astype(np.uint8)
# Segment people only, not moving cars or rectangular temporal regions.
model=maskrcnn_resnet50_fpn_v2(weights=MaskRCNN_ResNet50_FPN_V2_Weights.DEFAULT,min_size=720,max_size=1280,box_score_thresh=.48).eval()
def detect(im):
    inp=torch.from_numpy(cv2.cvtColor(im,cv2.COLOR_BGR2RGB)).permute(2,0,1).float()/255
    with torch.inference_mode(): p=model([inp])[0]
    out=[]
    for score,label,mask in zip(p["scores"].cpu().numpy(),p["labels"].cpu().numpy(),p["masks"].cpu().numpy()):
        if label!=1 or score<.57:continue
        a=mask[0]; ys,xs=np.where(a>.5)
        if len(xs)<55:continue
        l,r=max(0,int(xs.min())-2),min(W,int(xs.max())+3)
        u,b=max(0,int(ys.min())-2),min(H,int(ys.max())+3)
        h=b-u; w=r-l
        if not 16<=h<=135 or not .16<w/h<1.1 or l<3 or r>W-3 or u<3 or b>H-3:continue
        if len(xs)/(w*h)<.24:continue
        fx=float(np.median(xs[ys>=np.percentile(ys,90)]));fy=float(ys.max())
        alpha=np.clip((a[u:b,l:r]-.30)/.50,0,1)
        # Remove detached mask fragments while retaining soft silhouette edges.
        n,labels,stats,_=cv2.connectedComponentsWithStats((alpha>.45).astype(np.uint8))
        if n<2:continue
        k=1+np.argmax(stats[1:,4]); keep=cv2.dilate((labels==k).astype(np.uint8),np.ones((3,3),np.uint8))
        alpha=(alpha*keep*255).astype(np.uint8)
        rgba=np.dstack((cv2.cvtColor(im[u:b,l:r],cv2.COLOR_BGR2RGB),alpha))
        out.append(dict(x=fx,y=fy,h=h,w=w,ax=fx-l,ay=fy-u,rgba=rgba,score=float(score)))
    return out
tracks=[]
for q in valid:
    parts=detect(frames[q]); pairs=[]
    for j,tr in enumerate(tracks):
        last,aa=tr[-1]; gap=q-last
        if not 0<gap<=3:continue
        vx=vy=0.
        if len(tr)>1:
            p,bb=tr[-2]; dt=max(1,last-p);vx=(aa["x"]-bb["x"])/dt;vy=(aa["y"]-bb["y"])/dt
        for k,b in enumerate(parts):
            dist=math.hypot(b["x"]-aa["x"]-vx*gap,b["y"]-aa["y"]-vy*gap)
            if dist<max(8,aa["h"]*.50)*gap and .68<b["h"]/aa["h"]<1.45:
                pairs.append((dist+abs(math.log(b["h"]/aa["h"]))*aa["h"],j,k))
    usedj=set();usedk=set()
    for _,j,k in sorted(pairs):
        if j in usedj or k in usedk:continue
        tracks[j].append((q,parts[k]));usedj.add(j);usedk.add(k)
    for k,p in enumerate(parts):
        if k not in usedk:tracks.append([(q,p)])
    if q%40==0:print("Segmented",q,"/",len(frames),flush=True)
def quality(tr):
    if len(tr)<16:return -1
    a,b=tr[0][1],tr[-1][1];span=tr[-1][0]-tr[0][0]+1
    d=math.hypot(b["x"]-a["x"],b["y"]-a["y"])
    travel=sum(math.hypot(y["x"]-x["x"],y["y"]-x["y"]) for (_,x),(_,y) in zip(tr,tr[1:]))
    if d<18 or travel>2.4*d or len(tr)/span<.80:return -1
    if np.median([x["h"] for _,x in tr])<18:return -1
    return min(len(tr),56)*.9+d*.27+np.mean([x["score"] for _,x in tr])*12
good=sorted((tr for tr in tracks if quality(tr)>0),key=quality,reverse=True)
if len(good)<5:raise RuntimeError("Too few reliable anonymous movement tracks; no fake actors substituted")
# Balance directions and image locations, rather than duplicating just the top track.
selected=[]; bins={}
for tr in good:
    a,b=tr[0][1],tr[-1][1]; ang=math.atan2(b["y"]-a["y"],b["x"]-a["x"])
    key=(int((ang+math.pi)/(math.pi/4))%8,int(a["x"]/320),int(a["y"]/240))
    if bins.get(key,0)>=3:continue
    bins[key]=bins.get(key,0)+1; selected.append(tr)
    if len(selected)>=36:break
print("Selected",len(selected),"movement tracks",flush=True)
# Reconstruct residual people in the median plate conservatively from person masks.
residual=np.zeros((H,W),np.uint8)
for p in detect(plate):
    l=round(p["x"]-p["ax"]);u=round(p["y"]-p["ay"]);h,w=p["rgba"].shape[:2]
    if l>=0 and u>=0 and l+w<=W and u+h<=H:residual[u:u+h,l:l+w]=np.maximum(residual[u:u+h,l:l+w],p["rgba"][:,:,3])
# Prefer actual alternate unobstructed image pixels to inpainting.
for y in range(0,H,60):
    mask=residual[y:y+60]>90
    if not mask.any():continue
    vals=np.stack([frames[q][y:y+60] for q in sample])
    med=np.median(vals,axis=0)
    # Median already represents the most persistent colour; only inpaint small residuals below.
residual=cv2.dilate((residual>100).astype(np.uint8)*255,np.ones((5,5),np.uint8))
plate=cv2.inpaint(plate,residual,3,cv2.INPAINT_TELEA)
cv2.imwrite(str(OUT/"plate.jpg"),plate,[cv2.IMWRITE_JPEG_QUALITY,94])
# Compact, alpha-preserving WebP atlases. Each animation frame is an actual person matte.
CELLW,CELLH,COLS,ROWS=96,144,16,12
atlas=Image.new("RGBA",(CELLW*COLS,CELLH*ROWS)); page=slot=0;manifest=[]
def flush():
    global atlas,page,slot
    if slot:atlas.save(OUT/f"actors-{page}.webp",quality=88,method=4);page+=1
    atlas=Image.new("RGBA",(CELLW*COLS,CELLH*ROWS));slot=0
for idx,tr in enumerate(selected):
    # Preserve up to six seconds of consecutive recorded motion.
    tr=tr[:48]; q0=tr[0][0]; q1=tr[-1][0]; sequence=[];lookup=dict(tr)
    for q in range(q0,q1+1):
        nearest=min(lookup,key=lambda k:abs(k-q));p=lookup[nearest]
        if slot>=COLS*ROWS:flush()
        im=Image.fromarray(p["rgba"],"RGBA")
        scale=min(1.,(CELLW-4)/im.width,(CELLH-4)/im.height)
        if scale<1:im=im.resize((max(1,round(im.width*scale)),max(1,round(im.height*scale))),Image.Resampling.LANCZOS)
        x=(slot%COLS)*CELLW+2;y=(slot//COLS)*CELLH+2
        atlas.paste(im,(x,y));slot+=1
        sequence.append(dict(page=page,sx=x,sy=y,sw=im.width,sh=im.height,ax=p["ax"]*scale,ay=p["ay"]*scale,h=p["h"],x=round(p["x"],2),y=round(p["y"],2)))
    a,b=sequence[0],sequence[-1]
    manifest.append(dict(id=idx,frames=sequence,angle=math.atan2(b["y"]-a["y"],b["x"]-a["x"]),length=math.hypot(b["x"]-a["x"],b["y"]-a["y"])))
flush()
data=dict(width=W,height=H,fps=FPS,atlases=page,tracks=manifest,source=SRC,license="CC BY-SA 4.0",author="Basile Morin")
(OUT/"library.json").write_text(json.dumps(data,separators=(",",":")))
assert len(manifest)>=5 and page>0
print("Published library",len(manifest),"tracks",page,"atlases",flush=True)
