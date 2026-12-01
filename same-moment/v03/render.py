import pathlib, urllib.request, shutil, subprocess, time, math
import cv2, numpy as np
ROOT=pathlib.Path(__file__).resolve().parent
OUT=ROOT/'rendered'; OUT.mkdir(exist_ok=True)
CACHE=ROOT/'_cache'; CACHE.mkdir(exist_ok=True)
URL="https://upload.wikimedia.org/wikipedia/commons/0/03/Ruiz_Cortines_y_Paseo_Tabasco.webm"
raw=CACHE/'original.webm'
if not raw.exists():
    req=urllib.request.Request(URL,headers={'User-Agent':'LifeAfterLogic-SameMoment/3.0 (creative research; hello@lifeafterlogic.com)'})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req,timeout=120) as r,(CACHE/'download.tmp').open('wb') as f: shutil.copyfileobj(r,f)
            (CACHE/'download.tmp').replace(raw);break
        except Exception as e:
            print('download',e,flush=True)
            if attempt==3: raise
            time.sleep(10*(attempt+1))
# Retain an economical same-origin source for the browser and decode consistently.
source=OUT/'source.webm'
subprocess.run(['ffmpeg','-y','-loglevel','error','-i',str(raw),'-an','-vf','scale=1280:720:flags=lanczos,fps=24','-c:v','libvpx-vp9','-crf','27','-b:v','0','-deadline','good','-cpu-used','4','-row-mt','1',str(source)],check=True)
W,H=1280,720
SW,SH=640,360
cap=cv2.VideoCapture(str(source)); frames=[]
orb=cv2.ORB_create(2200); matcher=cv2.BFMatcher(cv2.NORM_HAMMING)
ref=None; prior=np.eye(2,3,dtype=np.float32)
def align(im):
    global ref,prior
    small=cv2.resize(im,(SW,SH))
    g=cv2.cvtColor(small,cv2.COLOR_BGR2GRAY)
    kp,d=orb.detectAndCompute(g,None)
    if ref is None:
        ref=(kp,d);return im
    if d is not None and ref[1] is not None:
        pairs=matcher.knnMatch(d,ref[1],k=2)
        good=[a for pair in pairs if len(pair)==2 for a,b in [pair] if a.distance<.72*b.distance]
        if len(good)>40:
            mat,ins=cv2.estimateAffinePartial2D(np.float32([kp[a.queryIdx].pt for a in good]),np.float32([ref[0][a.trainIdx].pt for a in good]),method=cv2.RANSAC,ransacReprojThreshold=1.6)
            if mat is not None and .96<np.linalg.norm(mat[:,0])<1.04 and np.max(np.abs(mat[:,2]))<45:
                mat[:,2]*=2; prior=mat.astype(np.float32)
    return cv2.warpAffine(im,prior,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
while True:
    ok,im=cap.read()
    if not ok:break
    frames.append(align(im))
cap.release()
N=len(frames)
if N<240:raise RuntimeError(f'Only {N} source frames')
print('Aligned',N,'frames',flush=True)
# Perspective-registered road mask, hand traced against the reference composition.
# Values are normalised to the 960x540 reference, then converted to the processing grid.
roads=np.zeros((SH,SW),np.uint8)
polys=[
[(0,350),(210,273),(337,208),(383,173),(299,0),(362,0),(439,182),(501,202),(780,122),(960,78),(960,139),(734,220),(657,266),(594,293),(530,327),(486,369),(550,540),(475,540),(426,402),(385,324),(298,358),(0,463)],
[(521,318),(571,304),(687,540),(581,540)],
[(0,385),(243,300),(331,274),(397,298),(359,340),(0,463)],
[(634,270),(681,226),(751,242),(960,390),(960,476),(851,445)]]
for poly in polys:
    pts=np.array([(round(x*SW/960),round(y*SH/540)) for x,y in poly],np.int32)
    cv2.fillPoly(roads,[pts],255)
roads=cv2.erode(roads,np.ones((3,3),np.uint8))
# Build a clean-ish reference only for segmentation; never replace the entire photographic plate with a median.
bg=np.median(np.stack([cv2.resize(frames[j],(SW,SH)) for j in range(0,N,max(1,N//61))]),axis=0).astype(np.uint8)
b=bg.astype(np.int16)
items=[];occupancies=[]
for i,im in enumerate(frames):
    s=cv2.resize(im,(SW,SH))
    d=np.mean(np.abs(s.astype(np.int16)-b),axis=2)
    # Motion evidence rejects fixed cars and persistent architecture.
    before=cv2.resize(frames[max(0,i-7)],(SW,SH)).astype(np.int16)
    after=cv2.resize(frames[min(N-1,i+7)],(SW,SH)).astype(np.int16)
    motion=np.maximum(np.mean(np.abs(s.astype(np.int16)-before),axis=2),np.mean(np.abs(s.astype(np.int16)-after),axis=2))
    fg=((d>15)&(roads>0)).astype(np.uint8)*255
    fg=cv2.morphologyEx(fg,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
    fg=cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((2,2),np.uint8))
    count,lab,stats,centres=cv2.connectedComponentsWithStats(fg)
    parts=[]
    for j in range(1,count):
        x,y,w,h,a=stats[j];cx,cy=centres[j]
        maxw=12+cy*.20; maxh=10+cy*.20
        if not (13<a<2200 and 3<=w<=maxw and 3<=h<=maxh and a/(w*h)>.18):continue
        region=lab[y:y+h,x:x+w]==j
        if np.mean(motion[y:y+h,x:x+w][region]>12)<.28:continue
        if w<5 and h<5:continue
        x0,y0=max(0,x-3),max(0,y-3);x1,y1=min(SW,x+w+3),min(SH,y+h+3)
        mask=(lab[y0:y1,x0:x1]==j).astype(np.uint8)*255
        mask=cv2.dilate(mask,np.ones((3,3),np.uint8))
        mask=cv2.GaussianBlur(mask,(3,3),.7)
        # Clip to road area. Preserve the original position and perspective of each subject.
        mask=cv2.bitwise_and(mask,roads[y0:y1,x0:x1])
        full=cv2.resize(mask,((x1-x0)*2,(y1-y0)*2),interpolation=cv2.INTER_LINEAR)
        parts.append((x0*2,y0*2,x1*2,y1*2,full,cx,cy))
    items.append(parts)
    occupancies.append(cv2.dilate(fg,np.ones((5,5),np.uint8)))
print('Segmented',sum(map(len,items)),'moving object observations',flush=True)
FPS=24;T=24*24
cmd=['ffmpeg','-y','-loglevel','warning','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r','24','-i','-','-an','-c:v','libx264','-crf','17','-preset','medium','-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/'film.mp4')]
p=subprocess.Popen(cmd,stdin=subprocess.PIPE)
def smooth(x):
    x=max(0,min(1,x));return x*x*(3-2*x)
def loopclock(t):
    # Near-continuous forward motion, with a soft reversal at the loop boundary.
    return int(20+(N-45)*(.5-.5*math.cos(2*math.pi*t)))
for i in range(T):
    t=i/T; q=loopclock(t); plate=frames[q].copy()
    # Source traffic remains present; add physically grounded earlier observations.
    occupied=cv2.resize(occupancies[q],(W,H),interpolation=cv2.INTER_NEAREST)
    pressure=smooth((t-.05)/.30)*smooth((.96-t)/.27)
    candidates=[]
    for k,delta in enumerate([-34,52,-85,108,-137,165]):
        if pressure<(.12+k*.115):continue
        q2=max(0,min(N-1,q+delta))
        if abs(q2-q)<16:continue
        for part in items[q2]:
            x0,y0,x1,y1,alpha,cx,cy=part
            # Successive waves are assigned to particular approaches, keeping the geometry coherent.
            sector=int(((math.atan2((cy-165)/SH,(cx-330)/SW)+math.pi*2+math.pi/4)%(2*math.pi))/(math.pi/2))
            if k<3 and sector!=(k+int(t*3))%4:continue
            candidates.append((cy,q2,part))
    # Far-to-near occlusion, hard photographic bodies with feathered edges; avoid duplicate collisions.
    for cy,q2,part in sorted(candidates,key=lambda v:v[0]):
        x0,y0,x1,y1,alpha,_,_=part
        reg=occupied[y0:y1,x0:x1]; solid=alpha>100
        if not solid.any() or np.mean(reg[solid]>0)>.10:continue
        a=alpha.astype(np.float32)/255
        dst=plate[y0:y1,x0:x1]; patch=frames[q2][y0:y1,x0:x1]
        dst[:]=np.rint(dst*(1-a[:,:,None])+patch*a[:,:,None]).astype(np.uint8)
        reg[:]=np.maximum(reg,alpha)
    if i in [T//4,T//2,3*T//4]:
        cv2.imwrite(str(OUT/f'still-{i//(T//4)}.jpg'),plate,[cv2.IMWRITE_JPEG_QUALITY,94])
    if i==T//2:cv2.imwrite(str(OUT/'poster.jpg'),plate,[cv2.IMWRITE_JPEG_QUALITY,95])
    p.stdin.write(plate.tobytes())
p.stdin.close()
if p.wait():raise RuntimeError('Encoding failed')
print('Finished 24-second loop',flush=True)
