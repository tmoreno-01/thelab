"""V12 source-registered temporal composition study. No generated imagery."""
import argparse, collections, json, math, pathlib, subprocess, hashlib, urllib.parse, os
import cv2
import numpy as np
ROOT=pathlib.Path(__file__).resolve().parent
EDIT=json.loads((ROOT/'edit.json').read_text())
STUDIES=EDIT['studies']; SOURCES={x['id']:x for x in EDIT['sources']}
W,H=1280,720; FPS=24; PI=np.pi
cv2.setNumThreads(2)
def clamp(x):return np.clip(x,0,1)
def ease(x):
    x=clamp(x);return x*x*(3-2*x)
def mix(a,b,u):return a+(b-a)*u
def run(args):subprocess.run([str(a) for a in args],check=True)
def prepare(key,length,variant,work):
    s=SOURCES[key];raw=work/(key+'-raw.mp4');out=work/(f'{key}-{variant}-{length}.mp4')
    if out.exists():return out
    if not raw.exists():
        if 'file' in s:
            name=s['file'].replace(' ','_');h=hashlib.md5(name.encode()).hexdigest()
            urls=['https://upload.wikimedia.org/wikipedia/commons/'+h[0]+'/'+h[:2]+'/'+urllib.parse.quote(name,safe="()'_.-")]
        else:urls=list(dict.fromkeys([s['url'],s.get('download',s['url'])]))
        for url in urls:
            try:
                run(['curl','--fail','--location','--retry','3','--retry-all-errors','--connect-timeout','20','--max-time','300','-A','LifeAfterLogic-Lab/1.0 (creative research; hello@lifeafterlogic.com)','-o',raw,url])
                run(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',raw]);break
            except subprocess.CalledProcessError:raw.unlink(missing_ok=True)
        else:raise RuntimeError('No real footage downloaded: '+key)
    dur=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',str(raw)]))
    available=max(0,dur-(length+.4)*s.get('speed',1)-.35)
    start=min(available,max(0,s.get('start',0)+(variant%5)*.95))
    speed=min(s.get('speed',1),(dur-start-.2)/(length+.4))
    if speed<.2:raise RuntimeError('Source too short '+key)
    # Crop to the canvas aspect ratio, then scale uniformly. No anisotropic
    # resampling of roads, people, buildings or vehicles.
    vf=f'crop=min(iw\,ih*16/9):min(ih\,iw*9/16),scale=1280:720:flags=lanczos,setpts=PTS/{speed},fps=24'
    run(['ffmpeg','-v','error','-y','-ss',start,'-i',raw,'-t',length+.25,'-an','-vf',vf,'-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-threads','2',out])
    return out
# Subtle luminance curve, controlled colour, no crushing of textured shadows.
def lut(night=False):
    x=np.arange(256)/255.
    y=np.interp(x,[0,.06,.21,.5,.82,1],[0,.055,.205,.505,.865,1] if not night else [0,.045,.19,.52,.89,1])
    return (y*255).astype(np.uint8)
LUT=[lut(),lut(True)]
def grade(f,night=False):
    v=cv2.cvtColor(f,cv2.COLOR_BGR2YCrCb);l,cr,cb=cv2.split(v)
    l=cv2.LUT(l,LUT[bool(night)])
    # The reference has a restrained, dark photographic tonal register.
    # Preserve highlight contrast while lowering bright grass and concrete.
    if not night:l=np.uint8(np.clip((l.astype(np.float32)-12)*.91+9,0,255))
    cr=cv2.addWeighted(cr,.72,cr*0+128,.28,0);cb=cv2.addWeighted(cb,.76,cb*0+128,.24,0)
    return cv2.cvtColor(cv2.merge((l,cr,cb)),cv2.COLOR_YCrCb2BGR)



FPS=24
def motion_affine(ref,frame,orb,desc,kp):
    gray=cv2.cvtColor(cv2.resize(frame,(640,360)),cv2.COLOR_BGR2GRAY)
    points,d=orb.detectAndCompute(gray,None)
    if d is None or desc is None:return None,0
    pairs=cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(d,desc,k=2)
    good=[m for v in pairs if len(v)==2 for m,n in [v] if m.distance<.77*n.distance]
    if len(good)<18:return None,0
    src=np.float32([points[m.queryIdx].pt for m in good]);dst=np.float32([kp[m.trainIdx].pt for m in good])
    mat,inlier=cv2.estimateAffinePartial2D(src,dst,method=cv2.RANSAC,ransacReprojThreshold=2,maxIters=1500)
    if mat is None or inlier is None:return None,0
    n=int(inlier.sum());scale=np.linalg.norm(mat[:,0])
    if n<15 or not .82<scale<1.22 or np.max(np.abs(mat[:,2]))>150:return None,n
    mat[:,2]*=2
    return mat,n
def register(frames):
    ref=frames[len(frames)//2]
    orb=cv2.ORB_create(2200,fastThreshold=12)
    kp,desc=orb.detectAndCompute(cv2.cvtColor(cv2.resize(ref,(640,360)),cv2.COLOR_BGR2GRAY),None)
    result=[];inliers=[];prev=np.float32([[1,0,0],[0,1,0]])
    for f in frames:
        a,n=motion_affine(ref,f,orb,desc,kp)
        if a is not None:prev=a
        result.append(cv2.warpAffine(f,prev,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT101))
        inliers.append(n)
    return result,inliers
def clean_plate(frames):
    sample=[frames[i] for i in np.linspace(0,len(frames)-1,21,dtype=int)]
    out=np.empty_like(sample[0])
    for y in range(0,H,80):
        out[y:y+80]=np.median(np.stack([f[y:y+80] for f in sample]),axis=0).astype(np.uint8)
    return out
def masks(frames,plate,mode):
    bg=cv2.cvtColor(plate,cv2.COLOR_BGR2LAB).astype(np.int16)
    grad=cv2.Canny(cv2.cvtColor(plate,cv2.COLOR_BGR2GRAY),55,140)
    grad=cv2.dilate(grad,np.ones((5,5),np.uint8))>0
    result=[];counts=[]
    for f in frames:
        diff=np.abs(cv2.cvtColor(f,cv2.COLOR_BGR2LAB).astype(np.int16)-bg)
        delta=np.maximum(diff[:,:,0],(diff[:,:,1]+diff[:,:,2])*.65)
        th=(19 if mode=='night' else 23)+grad*12
        raw=np.uint8(delta>th)*255
        raw=cv2.morphologyEx(raw,cv2.MORPH_OPEN,np.ones((2,2),np.uint8))
        raw=cv2.morphologyEx(raw,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
        n,lab,stats,_=cv2.connectedComponentsWithStats(raw)
        items=[]
        for k in range(1,n):
            x,y,w,h,a=stats[k]
            if a<(18 if mode=='crossing' else 30) or a>W*H*.09:continue
            if w<3 or h<4 or w/h>7 or h/w>12:continue
            if a/(w*h)<.18:continue
            if mode=='procession' and h<18:continue
            if x<8 or y<8 or x+w>W-8 or y+h>H-8:continue
            m=np.uint8(lab[y:y+h,x:x+w]==k)*255
            # Reject long static alignment edges, but preserve moving subjects.
            if mode=='crossing' and (w>110 or h>110):continue
            items.append((x,y,w,h,m))
        items.sort(key=lambda k:k[1]+k[3])
        result.append(items);counts.append(len(items))
    return result,counts
def photo_grade(f,mode):
    # One coherent colour palette; retain texture and true recorded lighting.
    y=cv2.cvtColor(f,cv2.COLOR_BGR2YCrCb);l,cr,cb=cv2.split(y)
    l=cv2.LUT(l,np.uint8(np.interp(np.arange(256),[0,32,90,180,255],[0,24,83,187,246])))
    cr=cv2.addWeighted(cr,.83,np.full_like(cr,128),.17,0)
    cb=cv2.addWeighted(cb,.86,np.full_like(cb,128),.14,0)
    return cv2.cvtColor(cv2.merge((l,cr,cb)),cv2.COLOR_YCrCb2BGR)
def stage_plate(plate,mode):
    if mode=='crossing':
        # Actual road markings only: use their photographic brightness,
        # aspect and shape, not an invented cross or polygon.
        g=cv2.cvtColor(plate,cv2.COLOR_BGR2GRAY)
        m=cv2.inRange(g,153,255)
        n,labels,stats,_=cv2.connectedComponentsWithStats(m)
        keep=np.zeros(n,np.uint8)
        for k in range(1,n):
            x,y,w,h,a=stats[k]
            if a>160 and a<80000 and max(w/h,h/w)>2.7 and a/(w*h)>.50:keep[k]=255
        paint=keep[labels]
        # A subdued intact asphalt field maintains scale and context.
        base=cv2.convertScaleAbs(plate,alpha=.27)
        cv2.copyTo(plate,paint,base)
        return base
    if mode=='night':return cv2.convertScaleAbs(plate,alpha=.58)
    # A photographic stage, not a floating strip. Real street perspective
    # and pavement remain continuous behind the differently timed people.
    g=cv2.cvtColor(plate,cv2.COLOR_BGR2GRAY)
    l=cv2.cvtColor(g,cv2.COLOR_GRAY2BGR)
    return cv2.convertScaleAbs(cv2.addWeighted(plate,.38,l,.62,0),alpha=.48)
def over_item(dst,src,item,used):
    x,y,w,h,m=item
    # Same camera coordinates. Suppress temporally duplicated silhouettes
    # if they overlap; no translucent ghosts or double-exposed body edges.
    ix=m>0
    occ=used[y:y+h,x:x+w]
    if ix.any() and np.count_nonzero(occ[ix])/np.count_nonzero(ix)>.24:return False
    # Only the actual source region, with a 1px soft edge.
    a=cv2.GaussianBlur(m,(3,3),.45).astype(np.uint16)
    roi=dst[y:y+h,x:x+w];f=src[y:y+h,x:x+w]
    roi[:]=((f.astype(np.uint16)*a[...,None]+roi.astype(np.uint16)*(255-a[...,None])+127)//255).astype(np.uint8)
    np.maximum(occ,m,out=occ)
    return True
def time_paths(mode,j,n):
    # Explicit event choreography. Each new voice is introduced on a cut;
    # no noisy random offsets or frame-wide fades. Every voice moves
    # continuously in source time and returns to the same space.
    if mode=='crossing':
        voices=[j+40]
        if j>=24:voices.append(j+10)
        if j>=72:voices.append(j+78)
        if j>=120:voices.append(230-j//2)
        if j>=168:voices=voices[:2]
    elif mode=='procession':
        voices=[j+40,245-j]
        if j>=48:voices.append(j+5)
        if j>=108:voices.append(282-j//2)
        if j>=168:voices=voices[:2]
    else:
        voices=[j+25,j+58]
        if j>=48:voices.append(j+94)
        if j>=96:voices.append(255-j//2)
        if j>=156:voices=voices[:2]
    return [max(0,min(n-1,k)) for k in voices]
def compose(frames,items,base,mode,j):
    d=base.copy();used=np.zeros((H,W),np.uint8);n=0
    # Foreground objects occlude each other by real image-space depth.
    v=time_paths(mode,j,len(frames))
    objects=[(k,it) for k in v for it in items[k]]
    objects.sort(key=lambda p:p[1][1]+p[1][3],reverse=True)
    for k,it in objects:n+=over_item(d,frames[k],it,used)
    return d,n
def encode(i):
    study=STUDIES[i];mode=study['id'];work=pathlib.Path('grade-v12-parts');work.mkdir(exist_ok=True)
    path=prepare(study['source'],12,0,work)
    cap=cv2.VideoCapture(str(path));frames=[]
    for j in range(288):
        ok,f=cap.read()
        if not ok:break
        frames.append(f)
    cap.release()
    if len(frames)<280:raise RuntimeError('Not enough real source frames')
    frames,inliers=register(frames);plate=clean_plate(frames)
    fg,counts=masks(frames,plate,mode)
    frames=[photo_grade(f,mode) for f in frames];base=stage_plate(photo_grade(plate,mode),mode)
    # Reject unreliable registration or practically empty motion fields.
    if np.mean(np.array(inliers)>=15)<.55:raise RuntimeError('Camera registration unreliable '+str(np.median(inliers)))
    if np.median(counts)<1:raise RuntimeError('No reliable moving foreground')
    cv2.imwrite(str(work/f'{mode}-source.jpg'),frames[120],[cv2.IMWRITE_JPEG_QUALITY,92])
    cv2.imwrite(str(work/f'{mode}-plate.jpg'),base,[cv2.IMWRITE_JPEG_QUALITY,92])
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p','-threads','2',str(work/f'{mode}.mp4')],stdin=subprocess.PIPE)
    placed=[]
    try:
        for j in range(study['duration']*FPS):
            d,n=compose(frames,fg,base,mode,j);placed.append(n)
            if j in (0,48,96,144,191):cv2.imwrite(str(work/f'{mode}-{j:03d}.jpg'),d,[cv2.IMWRITE_JPEG_QUALITY,92])
            p.stdin.write(d.tobytes())
    finally:
        p.stdin.close();rc=p.wait()
        if rc:raise RuntimeError('Encoder failed '+str(rc))
    qa={'medianInliers':float(np.median(inliers)),'registeredFraction':float(np.mean(np.array(inliers)>=15)),'medianSourceComponents':float(np.median(counts)),'medianPlaced':float(np.median(placed))}
    if qa['medianPlaced']<2:raise RuntimeError('Study has insufficient moving subjects: '+str(qa))
    (work/f'{mode}.json').write_text(json.dumps(qa))
    print(mode,qa)
def selftest():
    src=np.full((H,W,3),180,np.uint8);d=np.zeros_like(src);used=np.zeros((H,W),np.uint8)
    m=np.full((40,30),255,np.uint8);it=(100,100,30,40,m)
    assert over_item(d,src,it,used)
    assert d[120,115,0]==180 and d[10,10,0]==0
    assert not over_item(d,src,it,used)
    for mode in ('crossing','procession','night'):
        for j in range(192):
            p=time_paths(mode,j,288);assert min(p)>=0 and max(p)<288
    print('Matte, overlap exclusion and time path tests passed')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--study',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:encode(a.study)
