import cv2, numpy as np, pathlib, subprocess, urllib.request, sys, shutil
ROOT=pathlib.Path(__file__).resolve().parent
SRC="https://upload.wikimedia.org/wikipedia/commons/a/ae/Video_Codec_Test_pedestrian_area_1080p25.y4m.webm"
cache=ROOT/'_cache'; cache.mkdir(exist_ok=True)
source=cache/'ped.webm'
if not source.exists():
    for prior in [ROOT.parents[1]/'negative-city/v11/_cache/ped.webm',ROOT.parents[1]/'negative-city/v09/_cache/ped.webm']:
        if prior.exists(): shutil.copyfile(prior,source);break
if not source.exists():
    req=urllib.request.Request(SRC,headers={'User-Agent':'LifeAfterLogic-SameMoment/1.0 (creative research; hello@lifeafterlogic.com)'})
    with urllib.request.urlopen(req,timeout=120) as r, source.open('wb') as f: shutil.copyfileobj(r,f)
W,H,FPS,N=1280,720,24,288
cap=cv2.VideoCapture(str(source))
if not cap.isOpened():raise RuntimeError('Cannot decode pedestrian source')
fps=cap.get(cv2.CAP_PROP_FPS) or 25
frames=[]
for i in range(N):
    cap.set(cv2.CAP_PROP_POS_MSEC,(1+i/FPS)*1000)
    ok,im=cap.read()
    if not ok:raise RuntimeError(f'Cannot read source frame {i}')
    frames.append(cv2.resize(im,(W,H),interpolation=cv2.INTER_AREA))
cap.release()
background=np.median(np.stack(frames[::9]),axis=0).astype(np.uint8)
smallbg=cv2.resize(background,(640,360)).astype(np.int16)
masks=[]
for im in frames:
    small=cv2.resize(im,(640,360)).astype(np.int16)
    d=np.mean(np.abs(small-smallbg),axis=2)
    a=(d>17).astype(np.uint8)*255
    a=cv2.morphologyEx(a,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    a=cv2.morphologyEx(a,cv2.MORPH_CLOSE,np.ones((7,7),np.uint8))
    count,l,stats,_=cv2.connectedComponentsWithStats(a)
    keep=np.zeros_like(a)
    for j in range(1,count):
        if stats[j,cv2.CC_STAT_AREA]>90:keep[l==j]=255
    keep=cv2.dilate(keep,np.ones((3,3),np.uint8))
    masks.append(cv2.GaussianBlur(keep,(5,5),0))
out=ROOT/'rendered';out.mkdir(exist_ok=True)
cmd=['ffmpeg','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-crf','18','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',str(out/'film.mp4')]
p=subprocess.Popen(cmd,stdin=subprocess.PIPE)
def ramp(q):return min(1,q/12,(N-1-q)/12)
for i in range(N):
    result=background.astype(np.float32)
    # Separate clocks, preserving perspective and the original scale of the bodies.
    for delay,shift in [(137,-67),(71,55),(0,0)]:
        q=(i+delay)%N
        a=cv2.resize(masks[q],(W,H)).astype(np.float32)/255*ramp(q)
        im=frames[q]
        if shift:
            mat=np.float32([[1,0,shift],[0,1,0]])
            im=cv2.warpAffine(im,mat,(W,H))
            a=cv2.warpAffine(a,mat,(W,H))
        result=result*(1-a[:,:,None])+im*a[:,:,None]
    result=np.clip(result,0,255).astype(np.uint8)
    if i==110:cv2.imwrite(str(out/'poster.jpg'),result,[cv2.IMWRITE_JPEG_QUALITY,94])
    p.stdin.write(result.tobytes())
p.stdin.close()
if p.wait()!=0:raise RuntimeError('FFmpeg failed')
print('Rendered',out/'film.mp4')
