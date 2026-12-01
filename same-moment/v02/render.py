import pathlib, urllib.request, shutil, subprocess, time, math
import numpy as np, cv2
ROOT=pathlib.Path(__file__).resolve().parent
SRC="https://upload.wikimedia.org/wikipedia/commons/9/9a/Cruce_de_Avenida_Chapultepec_y_avenida_Balderas.webm"
out=ROOT/'rendered';out.mkdir(exist_ok=True)
source=out/'source.webm'
if not source.exists():
    req=urllib.request.Request(SRC,headers={'User-Agent':'LifeAfterLogic-SameMoment/2.0 (creative research; hello@lifeafterlogic.com)'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req,timeout=120) as r,(out/'source.tmp').open('wb') as f:shutil.copyfileobj(r,f)
            (out/'source.tmp').replace(source);break
        except Exception as e:
            print('download',e,flush=True)
            if attempt==2:raise
            time.sleep(15*(attempt+1))
W,H=1280,720
cap=cv2.VideoCapture(str(source))
fps=cap.get(cv2.CAP_PROP_FPS) or 25
stride=max(1,round(fps/12))
frames=[];i=0;orb=cv2.ORB_create(1800);matcher=cv2.BFMatcher(cv2.NORM_HAMMING);ref=None
while True:
    ok,im=cap.read()
    if not ok:break
    if i%stride==0:
        im=cv2.resize(im,(W,H),interpolation=cv2.INTER_AREA)
        grey=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY)
        kp,des=orb.detectAndCompute(grey,None)
        if ref is None:ref=(kp,des)
        elif des is not None and ref[1] is not None:
            matches=matcher.knnMatch(des,ref[1],k=2)
            good=[a for pair in matches if len(pair)==2 for a,b in [pair] if a.distance<.72*b.distance]
            if len(good)>35:
                mat,inl=cv2.estimateAffinePartial2D(np.float32([kp[a.queryIdx].pt for a in good]),np.float32([ref[0][a.trainIdx].pt for a in good]),method=cv2.RANSAC,ransacReprojThreshold=2.4)
                if mat is not None and .96<np.linalg.norm(mat[:,0])<1.04 and abs(mat[0,2])<65 and abs(mat[1,2])<45:
                    im=cv2.warpAffine(im,mat,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
        frames.append(im)
    i+=1
cap.release()
N=len(frames)
if N<100:raise RuntimeError('Insufficient decoded footage')
print('Stabilised frames',N,flush=True)
bg=np.median(np.stack(frames[::max(1,N//31)]),axis=0).astype(np.uint8)
smallbg=cv2.resize(bg,(640,360)).astype(np.float32)
# Detect compact moving objects rather than compositing whole displaced rectangles.
masks=[]
for im in frames:
    small=cv2.resize(im,(640,360)).astype(np.float32)
    d=np.mean(np.abs(small-smallbg),axis=2)
    mask=(d>19).astype(np.uint8)*255
    mask=cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
    count,labels,stats,centres=cv2.connectedComponentsWithStats(mask)
    byzone=[[] for _ in range(4)]
    for j in range(1,count):
        x,y,w,h,a=stats[j]
        if not (24<a<5200 and 3<w<160 and 3<h<160):continue
        cx,cy=centres[j]
        if cx<12 or cy<10 or cx>628 or cy>350:continue
        z=int(((math.atan2((cy-176)/360,(cx-314)/640)+math.pi*2+math.pi/4)%(math.pi*2))/(math.pi/2))
        x0,y0=max(0,x-3),max(0,y-3);x1,y1=min(640,x+w+3),min(360,y+h+3)
        cut=(labels[y0:y1,x0:x1]==j).astype(np.uint8)*255
        cut=cv2.dilate(cut,np.ones((3,3),np.uint8));cut=cv2.GaussianBlur(cut,(3,3),.65)
        byzone[z].append((x0*2,y0*2,x1*2,y1*2,cv2.resize(cut,((x1-x0)*2,(y1-y0)*2))))
    masks.append(byzone)
print('Object masks complete',flush=True)
FPS=24;duration=18;total=FPS*duration
cmd=['ffmpeg','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-crf','17','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',str(out/'film.mp4')]
p=subprocess.Popen(cmd,stdin=subprocess.PIPE)
def ease(v):return v*v*(3-2*v)
def clock(t,zone):
    # A continuous periodic clock for each approach, alternating forward and reverse.
    phase=(t+zone*.237)%1
    return (0.5-0.5*math.cos(2*math.pi*phase))*(N-45)+20
def paint(result,q,z,occupied,echo=False):
    q=max(0,min(N-1,int(q)))
    for x0,y0,x1,y1,alpha in masks[q][z]:
        reg=occupied[y0:y1,x0:x1]
        a=alpha.astype(np.float32)/255
        if echo and np.mean((reg>0)&(a>.4))>.14:continue
        dest=result[y0:y1,x0:x1];patch=frames[q][y0:y1,x0:x1]
        dest[:]=np.clip(dest*(1-a[:,:,None])+patch*a[:,:,None],0,255).astype(np.uint8)
        reg[:]=np.maximum(reg,alpha)
for i in range(total):
    t=i/total;result=bg.copy();occ=np.zeros((H,W),np.uint8)
    for z in range(4):
        q=clock(t,z)
        # More echoes gather as the local clock approaches reversal, then release.
        pressure=(.5+.5*math.cos(2*math.pi*(t+z*.237)))**1.5
        offsets=[-38,-24,-12,12,24]
        for j,offset in enumerate(offsets):
            if pressure>(j+1)/6:paint(result,q+offset,z,occ,True)
        paint(result,q,z,occ)
    # Gentle contrast and colour treatment; no artificial overlays.
    result=np.clip(result.astype(np.float32)*.97+3,0,255).astype(np.uint8)
    if i==total//3:cv2.imwrite(str(out/'poster.jpg'),result,[cv2.IMWRITE_JPEG_QUALITY,94])
    p.stdin.write(result.tobytes())
p.stdin.close()
if p.wait()!=0:raise RuntimeError('encode failed')
print('Render complete',flush=True)
