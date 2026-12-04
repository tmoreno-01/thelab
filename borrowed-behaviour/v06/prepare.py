"""Photographic actor library: registered plate, anonymous short tracks, transparent sprite atlases."""
import os
os.environ["OMP_NUM_THREADS"]="2"
os.environ["MKL_NUM_THREADS"]="2"
os.environ["OPENBLAS_NUM_THREADS"]="2"
import pathlib, urllib.request, subprocess, math, json, shutil, re, html, urllib.parse
import cv2, numpy as np, torch
from PIL import Image
from torchvision.models.detection import maskrcnn_resnet50_fpn_v2, MaskRCNN_ResNet50_FPN_V2_Weights
ROOT=pathlib.Path(__file__).resolve().parent
CACHE=ROOT/"_cache"; CACHE.mkdir(exist_ok=True)
OUT=ROOT/"media"; OUT.mkdir(exist_ok=True)
W,H,FPS=1280,720,8
SOURCE_PAGE="https://www.pexels.com/video/urban-crosswalk-scene-with-tram-and-pedestrians-33865603/"
DOWNLOAD_PAGE="https://www.pexels.com/download/video/33865603/"
SRC=SOURCE_PAGE
cv2.setNumThreads(2); torch.set_num_threads(2)
source=CACHE/"crossing.mp4"
if not source.exists():
    headers={"User-Agent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126 Safari/537.36","Referer":SOURCE_PAGE}
    req=urllib.request.Request(SOURCE_PAGE,headers=headers)
    with urllib.request.urlopen(req,timeout=90) as r: page=html.unescape(r.read().decode("utf-8","ignore")).replace("\\/","/")
    urls=sorted(set(re.findall(r'https://videos\.pexels\.com/video-files/[A-Za-z0-9_./?=&%-]+?\.mp4',page)))
    print("Pexels page",len(page),"video renditions",len(urls),flush=True)
    if not urls:
        req=urllib.request.Request(DOWNLOAD_PAGE,headers=headers)
        with urllib.request.urlopen(req,timeout=180) as r:
            final=r.geturl();ctype=r.headers.get("Content-Type","")
            if "video/" in ctype or "octet-stream" in ctype:
                with source.open("wb") as f:shutil.copyfileobj(r,f)
                print("Downloaded Pexels redirect",final,source.stat().st_size,flush=True)
            else:
                extra=html.unescape(r.read().decode("utf-8","ignore")).replace("\\/","/")
                urls=sorted(set(re.findall(r'https://videos\.pexels\.com/video-files/[A-Za-z0-9_./?=&%-]+?\.mp4',extra)))
    if not source.exists():
        if not urls:raise RuntimeError("Pexels did not expose a downloadable video rendition")
        def rank(u):
            return (("uhd_3840_2160" in u)*100+( "hd_1920_1080" in u)*60+("hd_1280_720" in u)*30+("60fps" in u)*4+("30fps" in u)*2)
        url=max(urls,key=rank)
        print("Selected Pexels rendition",url,flush=True)
        req=urllib.request.Request(url,headers=headers)
        with urllib.request.urlopen(req,timeout=240) as r,source.open("wb") as f:shutil.copyfileobj(r,f)
    if source.stat().st_size<1000000:raise RuntimeError("Pexels source download is unexpectedly small")
proxy=CACHE/"proxy.mp4"
subprocess.run(["ffmpeg","-y","-loglevel","error","-i",str(source),"-an","-vf",f"fps={FPS},scale={W}:{H}:flags=lanczos","-c:v","libx264","-preset","fast","-crf","20",str(proxy)],check=True)
cap=cv2.VideoCapture(str(proxy)); frames=[]
while True:
    ok,im=cap.read()
    if not ok:break
    frames.append(im)
cap.release()
if len(frames)<48:raise RuntimeError("Source too short")
# Select a locally coherent shot, not frames from the entire video against one midpoint.
# Match static architecture with mutual SIFT matches; validate spatial support and residuals.
cv2.setRNGSeed(427)
def small(im):return cv2.cvtColor(cv2.resize(im,(640,360),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
gray=[small(im) for im in frames]
sift=cv2.SIFT_create(nfeatures=2200,contrastThreshold=.018)
matcher=cv2.BFMatcher(cv2.NORM_L2)
features={}
def feat(i):
    if i not in features:features[i]=sift.detectAndCompute(gray[i],None)
    return features[i]
def translation_fallback(i,j):
    # Fixed-camera or mild-pan fallback: consensus of independent textured image tiles.
    aa=gray[i].astype(np.float32);bb=gray[j].astype(np.float32)
    shifts=[]
    for y in (16,106,196):
        for x in (16,168,320,472):
            a=aa[y:y+128,x:x+144];b=bb[y:y+128,x:x+144]
            if a.std()<12 or b.std()<12:continue
            win=cv2.createHanningWindow((a.shape[1],a.shape[0]),cv2.CV_32F)
            (dx,dy),response=cv2.phaseCorrelate(a.copy(),b.copy(),win)
            if response>.22 and abs(dx)<40 and abs(dy)<40:shifts.append((dx,dy,x,y))
    if len(shifts)<4:return None
    xy=np.asarray(shifts,dtype=np.float32);centre=np.median(xy[:,:2],axis=0)
    good=np.linalg.norm(xy[:,:2]-centre,axis=1)<2.5
    if good.sum()<4 or np.ptp(xy[good,2])<145 or np.ptp(xy[good,3])<70:return None
    dx,dy=np.median(xy[good,:2],axis=0)
    mat=np.array([[1.,0.,dx],[0.,1.,dy],[0.,0.,1.]])
    warp=cv2.warpPerspective(aa,mat,(640,360))
    mask=cv2.warpPerspective(np.ones((360,640),np.uint8),mat,(640,360))>0
    residual=float(np.median(np.abs(warp-bb)[mask]))
    if residual>17:return None
    return mat,.45+.03*int(good.sum())-.025*residual,residual
def estimate(i,j):
    if i==j:return np.eye(3,dtype=np.float64),1.,0.
    ka,da=feat(i);kb,db=feat(j)
    if da is None or db is None:return translation_fallback(i,j)
    forward=[m for pair in matcher.knnMatch(da,db,k=2) if len(pair)==2 for m,n in [pair] if m.distance<.77*n.distance]
    reverse={m.queryIdx:m.trainIdx for pair in matcher.knnMatch(db,da,k=2) if len(pair)==2 for m,n in [pair] if m.distance<.80*n.distance}
    good=[m for m in forward if reverse.get(m.trainIdx)==m.queryIdx]
    if len(good)<15:return translation_fallback(i,j)
    src=np.float32([ka[m.queryIdx].pt for m in good]);dst=np.float32([kb[m.trainIdx].pt for m in good])
    # Similarity is less prone to fitting moving groups; homography is a guarded fallback.
    affine,mask=cv2.estimateAffinePartial2D(src,dst,method=cv2.RANSAC,ransacReprojThreshold=2.2,maxIters=2500,confidence=.995)
    candidates=[]
    if affine is not None:candidates.append((np.vstack([affine,[0,0,1]]),mask))
    if len(good)>=25:
        hom,hm=cv2.findHomography(src,dst,cv2.RANSAC,2.0)
        if hom is not None:candidates.append((hom,hm))
    best=None
    corners=np.float32([[0,0],[639,0],[639,359],[0,359]]).reshape(-1,1,2)
    for mat,mask in candidates:
        if mask is None or not np.isfinite(mat).all():continue
        inl=mask.ravel().astype(bool);n=int(inl.sum())
        if n<14 or n/len(good)<.30:continue
        xy=dst[inl];tiles=set((int(x//128),int(y//90)) for x,y in xy)
        if len(tiles)<4 or np.ptp(xy[:,0])<150 or np.ptp(xy[:,1])<55:continue
        mapped=cv2.perspectiveTransform(corners,mat).reshape(4,2)
        if not np.isfinite(mapped).all() or np.max(np.abs(mapped-corners.reshape(4,2)))>68:continue
        area=abs(cv2.contourArea(mapped.astype(np.float32)))/(639*359)
        if not .80<area<1.22:continue
        warped=cv2.warpPerspective(gray[i],mat,(640,360))
        mask2=cv2.warpPerspective(np.ones((360,640),np.uint8),mat,(640,360))>0
        # Evaluate texture alignment independently of feature fit; tolerate moving people.
        ref=gray[j].astype(np.float32);err=np.abs(warped.astype(np.float32)-ref)
        residual=float(np.median(err[mask2]))
        if residual>23:continue
        score=n/len(good)+.035*len(tiles)-residual*.025
        if best is None or score>best[0]:best=(score,mat,residual)
    return translation_fallback(i,j) if best is None else (best[1],best[0],best[2])
# Search the footage for a stable 12–18 second shot, using sampled anchors first.
window=min(len(frames),FPS*16)
centres=list(range(window//2,len(frames)-window//2+1,max(FPS*5,1)))
if not centres:centres=[len(frames)//2]
rank=[]
for c in centres:
    start=max(0,min(c-window//2,len(frames)-window));end=min(len(frames),start+window)
    hits=[estimate(i,c) for i in range(start,end,max(1,FPS))]
    good=[x for x in hits if x is not None]
    rank.append((len(good)/max(1,len(hits)),sum(x[1] for x in good)/max(1,len(good)),c,start,end))
rank.sort(reverse=True)
print("Candidate shots",[(round(r[0],2),r[2]/FPS) for r in rank],flush=True)
best=None
for _,_,c,start,end in rank[:4]:
    transforms={}
    for i in range(start,end):
        result=estimate(i,c)
        if result is not None:transforms[i]=result[0]
    # Repair isolated missing registrations by chaining through a nearby verified frame.
    for i in range(start,end):
        if i in transforms:continue
        nearby=sorted((j for j in transforms if abs(i-j)<=3),key=lambda j:abs(i-j))
        for j in nearby[:2]:
            r=estimate(i,j)
            if r is None:continue
            mat=transforms[j]@r[0]
            corners=np.float32([[0,0],[639,0],[639,359],[0,359]]).reshape(-1,1,2)
            mapped=cv2.perspectiveTransform(corners,mat)
            if np.isfinite(mapped).all() and np.max(np.abs(mapped-corners))<=72:
                transforms[i]=mat;break
    # A contiguous run may tolerate at most two missing frames; no cross-shot mixing.
    runs=[]
    for i in sorted(transforms):
        if not runs or i-runs[-1][-1]>3:runs.append([i])
        else:runs[-1].append(i)
    if not runs:continue
    run=max(runs,key=len)
    density=len(run)/(run[-1]-run[0]+1)
    print("Shot",c/FPS,"registered",len(run),"density",round(density,3),flush=True)
    if density>=.78 and (best is None or len(run)>len(best[0])):best=(run,transforms,c)
    if best and len(best[0])>=FPS*12:break
if best is None or len(best[0])<FPS*6:
    raise RuntimeError("No coherent six-second shot after multi-anchor registration")
valid,transforms,anchor=best
# Preserve common image geometry and avoid reflected border artefacts.
S=np.diag([2.,2.,1.]);Si=np.diag([.5,.5,1.])
coverage=np.ones((H,W),np.uint8)
registered={}
for i in valid:
    mat=S@transforms[i]@Si
    registered[i]=cv2.warpPerspective(frames[i],mat,(W,H),borderMode=cv2.BORDER_CONSTANT)
    coverage&=cv2.warpPerspective(np.ones((H,W),np.uint8),mat,(W,H),flags=cv2.INTER_NEAREST)
# Use the largest centred rectangle with valid coverage, preserving the output aspect ratio.
for inset in range(0,181,4):
    ix=inset;iy=round(inset*H/W)
    if coverage[iy:H-iy,ix:W-ix].mean()>.999:break
else:raise RuntimeError("Insufficient shared photographic field")
print("Selected",len(valid),"frames from",round(valid[0]/FPS,2),"to",round(valid[-1]/FPS,2),"crop",ix,iy,flush=True)
# Find clean photographic plates across the source, registered to the actor view.
plate_candidates=[]
for i in sorted(set(list(range(0,len(frames),FPS*2))+[len(frames)-1,valid[0],valid[-1],anchor])):
    est=estimate(i,anchor)
    if est is None:continue
    mat=S@est[0]@Si
    warp=cv2.warpPerspective(frames[i],mat,(W,H))
    cover=cv2.warpPerspective(np.ones((H,W),np.uint8),mat,(W,H),flags=cv2.INTER_NEAREST)
    if cover[iy:H-iy,ix:W-ix].mean()<.999:continue
    plate_candidates.append((i,cv2.resize(warp[iy:H-iy,ix:W-ix],(W,H))))
for i in valid:
    frames[i]=cv2.resize(registered[i][iy:H-iy,ix:W-ix],(W,H),interpolation=cv2.INTER_LINEAR)
del registered,gray,features,coverage
if not plate_candidates:raise RuntimeError("No registered photographic plate candidates")
# Segment people only, not moving cars or rectangular temporal regions.
model=maskrcnn_resnet50_fpn_v2(weights=MaskRCNN_ResNet50_FPN_V2_Weights.DEFAULT,min_size=720,max_size=1280,box_score_thresh=.42).eval()
def detect(im, plate_mask=False):
    inp=torch.from_numpy(cv2.cvtColor(im,cv2.COLOR_BGR2RGB)).permute(2,0,1).float()/255
    with torch.inference_mode(): p=model([inp])[0]
    out=[]; occupied=np.zeros((H,W),np.uint8)
    masks=[]
    for score,label,mask in zip(p["scores"].cpu().numpy(),p["labels"].cpu().numpy(),p["masks"].cpu().numpy()):
        if label!=1 or score<.43:continue
        a=mask[0]; occupied=np.maximum(occupied,(a>.23).astype(np.uint8)*255)
        masks.append((float(score),a))
    if plate_mask:
        return cv2.dilate(occupied,np.ones((9,9),np.uint8))
    for score,a in masks:
        if score<.54:continue
        ys,xs=np.where(a>.55)
        if len(xs)<40:continue
        l,r=max(0,int(xs.min())-2),min(W,int(xs.max())+3)
        u,b=max(0,int(ys.min())-2),min(H,int(ys.max())+3)
        h=b-u; w=r-l
        if not 14<=h<=190 or not .12<w/h<1.0 or l<3 or r>W-3 or u<3 or b>H-3:continue
        if not .18<len(xs)/(w*h)<.92:continue
        body=(a[u:b,l:r]>.55)
        lower=body[int(h*.62):,:]
        upper=body[int(h*.18):int(h*.52),:]
        if not lower.any() or not upper.any():continue
        if lower.mean()<.045 or lower.mean()>upper.mean()*1.8:continue
        if body[-max(2,h//12):].sum()<max(2,h*.02):continue
        overlap=0.
        for _,other in masks:
            if other is a:continue
            overlap=max(overlap,float(np.sum((other[u:b,l:r]>.55)&body))/max(1,int(body.sum())))
        if overlap>.36:continue
        fx=float(np.median(xs[ys>=np.percentile(ys,90)]));fy=float(ys.max())
        alpha=np.clip((a[u:b,l:r]-.30)/.50,0,1)
        # Remove detached mask fragments while retaining soft silhouette edges.
        n,labels,stats,_=cv2.connectedComponentsWithStats((alpha>.45).astype(np.uint8))
        if n<2:continue
        k=1+np.argmax(stats[1:,4]); keep=cv2.dilate((labels==k).astype(np.uint8),np.ones((3,3),np.uint8))
        alpha=(alpha*keep*255).astype(np.uint8)
        rgba=np.dstack((cv2.cvtColor(im[u:b,l:r],cv2.COLOR_BGR2RGB),alpha))
        # Clothing colour descriptor for adjacent-frame association only.
        hsv=cv2.cvtColor(im[u:b,l:r],cv2.COLOR_BGR2HSV)
        desc=[]
        for lo,hi in ((.20,.55),(.55,.85)):
            mm=np.zeros((h,w),np.uint8);mm[int(h*lo):int(h*hi)]=body[int(h*lo):int(h*hi)]*255
            hist=cv2.calcHist([hsv],[0,1],mm,[12,8],[0,180,0,256]).ravel()
            desc.append(hist/max(1,hist.sum()))
        out.append(dict(x=fx,y=fy,h=h,w=w,ax=fx-l,ay=fy-u,rgba=rgba,score=float(score),appearance=np.concatenate(desc)))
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
            step=math.hypot(b["x"]-aa["x"],b["y"]-aa["y"])
            color=float(np.abs(b["appearance"]-aa["appearance"]).sum()/4)
            if step<=max(8,aa["h"]*.58)*gap and dist<max(8,aa["h"]*.48)*gap and .66<b["h"]/aa["h"]<1.48 and color<.88:
                pairs.append((dist+abs(math.log(b["h"]/aa["h"]))*aa["h"]+color*aa["h"]*.4,j,k))
    usedj=set();usedk=set()
    for _,j,k in sorted(pairs):
        if j in usedj or k in usedk:continue
        tracks[j].append((q,parts[k]));usedj.add(j);usedk.add(k)
    for k,p in enumerate(parts):
        if k not in usedk:tracks.append([(q,p)])
    if q%40==0:print("Segmented",q,"/",len(frames),flush=True)
def quality(tr):
    if len(tr)<6:return -1
    a,b=tr[0][1],tr[-1][1];span=tr[-1][0]-tr[0][0]+1
    d=math.hypot(b["x"]-a["x"],b["y"]-a["y"])
    travel=sum(math.hypot(y["x"]-x["x"],y["y"]-x["y"]) for (_,x),(_,y) in zip(tr,tr[1:]))
    heights=np.array([p["h"] for _,p in tr])
    if d<5 or travel>3.4*d or len(tr)/span<.62:return -1
    if travel/span>np.median(heights)*.62 or heights.max()/heights.min()>1.75:return -1
    if any(math.hypot(y["x"]-x["x"],y["y"]-x["y"])>max(8,x["h"]*.62)*(j-i) for (i,x),(j,y) in zip(tr,tr[1:])):return -1
    if np.median([x["h"] for _,x in tr])<12:return -1
    return min(len(tr),56)*1.6+min(d,100)*.06+np.mean([x["score"] for _,x in tr])*20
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
if len(selected)<5:raise RuntimeError("Insufficient direction-balanced tracks")
print("Selected",len(selected),"movement tracks",flush=True)
# Choose the least occupied actual image. Copy unobstructed pixels into
# person holes only; never median-average a crowd into the street.
candidates=[]
for q,im in plate_candidates:
    mask=detect(im,plate_mask=True)
    candidates.append((int(np.count_nonzero(mask)),q,im,mask))
candidates.sort(key=lambda row:row[0])
_,plate_frame,plate,holes=candidates[0];plate=plate.copy()
initial=float(np.mean(holes>0));remaining=holes>0
for _,q,im,mask in candidates[1:]:
    take=remaining&(mask==0)
    plate[take]=im[take]
    remaining[take]=False
    if not remaining.any():break
unknown=float(remaining.mean())
print("Plate source seconds",plate_frame/FPS,"person coverage",round(initial,4),"unrecovered",round(unknown,4),flush=True)
if initial>.22 or unknown>.02:raise RuntimeError("No sufficiently clean photographic plate; do not publish ghosted street")
if unknown:
    plate=cv2.inpaint(plate,remaining.astype(np.uint8)*255,3,cv2.INPAINT_TELEA)
cv2.imwrite(str(OUT/"plate.jpg"),plate,[cv2.IMWRITE_JPEG_QUALITY,96])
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
data=dict(width=W,height=H,fps=FPS,atlases=page,tracks=manifest,source=SRC,license="Pexels License",author="SHOX ART",registration=dict(anchor=anchor,first=valid[0],last=valid[-1],frames=len(valid),crop=[ix,iy]),plate_quality=dict(frame=plate_frame,initial_person_coverage=initial,unrecovered_fraction=unknown))
(OUT/"library.json").write_text(json.dumps(data,separators=(",",":")))
assert len(manifest)>=5 and page>0
print("Published library",len(manifest),"tracks",page,"atlases",flush=True)
