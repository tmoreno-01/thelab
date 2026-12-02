"""V12 source-registered temporal composition study. No generated imagery."""
import argparse, collections, json, math, pathlib, subprocess, hashlib, urllib.parse, os
import cv2
import numpy as np
ROOT=pathlib.Path(__file__).resolve().parent
EDIT=json.loads((ROOT/'edit.json').read_text())
SOURCES={x['id']:x for x in EDIT['sources']}
W,H=1920,1080; FPS=24; PI=np.pi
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
    vf=f'crop=min(iw\,ih*16/9):min(ih\,iw*9/16),scale=1920:1080:flags=lanczos,setpts=PTS/{speed},fps=24'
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
    gray=cv2.cvtColor(cv2.resize(frame,(960,540)),cv2.COLOR_BGR2GRAY)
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
    kp,desc=orb.detectAndCompute(cv2.cvtColor(cv2.resize(ref,(960,540)),cv2.COLOR_BGR2GRAY),None)
    inliers=[];prev=np.float32([[1,0,0],[0,1,0]])
    for i,f in enumerate(frames):
        a,n=motion_affine(ref,f,orb,desc,kp)
        if a is not None:prev=a
        frames[i]=cv2.warpAffine(f,prev,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT101)
        inliers.append(n)
    return frames,inliers
def clean_plate(frames):
    sample=[frames[i] for i in np.linspace(0,len(frames)-1,31,dtype=int)]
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
            if a<45 or a>5200:continue
            if w<5 or h<7 or max(w/h,h/w)>5:continue
            if a/(w*h)<.22:continue
            if not (.21<(x+w*.5)/W<.98 and .10<(y+h*.5)/H<.86):continue
            if mode=='procession' and h<18:continue
            if x<8 or y<8 or x+w>W-8 or y+h>H-8:continue
            m=np.uint8(lab[y:y+h,x:x+w]==k)*255
            contours,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
            if not contours:continue
            m.fill(0);cv2.drawContours(m,[max(contours,key=cv2.contourArea)],-1,255,-1)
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

def extract_paint(plate):
    g=cv2.cvtColor(plate,cv2.COLOR_BGR2GRAY)
    local=cv2.GaussianBlur(g,(0,0),12)
    m=np.uint8((g.astype(np.int16)-local.astype(np.int16)>9)&(g>105))*255
    roi=np.zeros_like(m);roi[round(.22*H):round(.82*H),round(.285*W):round(.93*W)]=255
    m=cv2.bitwise_and(m,roi)
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((9,3),np.uint8))
    # Detect the actual long white stripe columns, keeping their photographed
    # endpoints and natural texture rather than drawing an invented crossing.
    support=(m[round(.25*H):round(.8*H)]>0).mean(axis=0)
    cols=np.uint8(support>.19)*255
    cols=cv2.morphologyEx(cols[None,:],cv2.MORPH_CLOSE,np.ones((1,3),np.uint8))
    n,lab,stats,_=cv2.connectedComponentsWithStats(cols)
    stripes=[]
    for k in range(1,n):
        x,y,w,h,a=stats[k]
        if not 3<=w<=45:continue
        yy=np.where((m[:,x:x+w]>0).mean(axis=1)>.21)[0]
        if len(yy)<H*.18:continue
        lo=int(np.percentile(yy,1));hi=int(np.percentile(yy,99))+1
        stripes.append((x,x+w,lo,hi))
    if len(stripes)<9:
        # Direct contrast extraction, still restricted to actual paint.
        n,lab,stats,_=cv2.connectedComponentsWithStats(m)
        for k in range(1,n):
            x,y,w,h,a=stats[k]
            if 3<=w<=55 and h>H*.18 and h/w>6:stripes.append((x,x+w,y,y+h))
    if len(stripes)<5:raise RuntimeError('Not enough photographed paint lines')
    print('Detected paint lines',len(stripes),flush=True)
    return sorted(stripes)
def temporal_filter(items):
    out=[]
    for i,ls in enumerate(items):
        result=[]
        for x,y,w,h,m in ls:
            cx=x+w/2;cy=y+h/2
            if all(any(abs(xx+ww/2-cx)<max(16,w*.7) and abs(yy+hh/2-cy)<max(16,h*.7) for xx,yy,ww,hh,_ in items[j]) for j in (max(0,i-1),min(len(items)-1,i+1))):
                result.append((x,y,w,h,m))
        out.append(result)
    return out
def stage(plate,stripes,ch,j,people):
    base=cv2.convertScaleAbs(plate,alpha=(.095,.14,.23)[ch])
    g=cv2.cvtColor(plate,cv2.COLOR_BGR2GRAY)
    paint=cv2.cvtColor(cv2.LUT(g,np.uint8(np.interp(np.arange(256),[0,85,145,205,255],[0,25,121,230,255]))),cv2.COLOR_GRAY2BGR)
    for i,(x,r,y,b) in enumerate(stripes):
        # Chapter 2 has a repeating three-line register; chapter 3 is
        # activated locally by real pedestrians rather than a global pulse.
        if ch==0:gain=.88
        elif ch==1:gain=.87 if i%3!=1 else .42
        else:gain=.62+.24*min(1,sum(abs(q[1][0]+q[1][2]/2-(x+r)/2)<W*.028 for q in people)/4)
        base[y:b,x:r]=cv2.convertScaleAbs(paint[y:b,x:r],alpha=gain)
    return base
def insert(dst,src,item,occupied):
    x,y,w,h,m=item;ix=m>0;occ=occupied[y:y+h,x:x+w]
    if np.count_nonzero(occ[ix])>.08*np.count_nonzero(ix):return False
    a=cv2.GaussianBlur(m,(3,3),.45).astype(np.uint16)
    roi=dst[y:y+h,x:x+w];rgb=src[y:y+h,x:x+w]
    roi[:]=((rgb.astype(np.uint16)*a[...,None]+roi.astype(np.uint16)*(255-a[...,None])+127)//255).astype(np.uint8)
    np.maximum(occ,cv2.dilate(m,np.ones((3,3),np.uint8)),out=occ)
    return True
def voices(ch,j):
    if ch==0:return [j+36,j+4,j+80] if j>=48 else [j+36,j+4]
    if ch==1:return [j+18,265-j,j+76]
    return [j+4,j+42,j+84,272-j] if j>=48 else [j+4,j+42,272-j]
def compose(frames,items,plate,stripes,ch,j):
    objects=[]
    for k,i in enumerate(voices(ch,j)):
        for it in items[i]:
            x,y,w,h,m=it;cx=(x+w/2)/W
            if ch==1 and ((k==0 and cx>.62) or (k==1 and cx<.44) or (k==2 and not .44<cx<.72)):continue
            objects.append((i,it,k))
    d=stage(plate,stripes,ch,j,objects);occ=np.zeros((H,W),np.uint8);count=0
    for i,it,k in sorted(objects,key=lambda q:(q[2],-q[1][1])):
        count+=insert(d,frames[i],it,occ)
    u=float(ease(j/191))
    if ch==0:anchor=(.605,.52);zoom=1.31+.07*u;roll=0
    elif ch==1:anchor=(.63,.52);zoom=1.91+.18*u;roll=90
    else:anchor=(.55,.50);zoom=1.18-.06*u;roll=0
    M=cv2.getRotationMatrix2D((anchor[0]*W,anchor[1]*H),roll,zoom)
    M[:,2]+=[(.5-anchor[0])*W,(.5-anchor[1])*H]
    return cv2.warpAffine(d,M,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT),count
def encode():
    work=pathlib.Path('grade-v13-parts');work.mkdir(exist_ok=True)
    cap=cv2.VideoCapture(str(prepare('pedestrians',12,0,work)));frames=[]
    for j in range(288):
        ok,f=cap.read()
        if not ok:break
        frames.append(f)
    cap.release()
    if len(frames)<276:raise RuntimeError('Not enough source frames')
    frames,inliers=register(frames)
    if np.mean(np.array(inliers)>=15)<.55:raise RuntimeError('Unreliable camera registration')
    plate=clean_plate(frames);items,counts=masks(frames,plate,'crossing');items=temporal_filter(items)
    stripes=extract_paint(plate)
    plate=photo_grade(plate,'crossing')
    for i,f in enumerate(frames):frames[i]=photo_grade(f,'crossing')
    cv2.imwrite(str(work/'source.jpg'),frames[120])
    for ch in range(3):
        p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r','24','-i','-','-an','-c:v','libx264','-preset','fast','-crf','17','-pix_fmt','yuv420p','-threads','2','-movflags','+faststart',str(work/f'movement-{ch+1}.mp4')],stdin=subprocess.PIPE)
        counts=[]
        try:
            for j in range(192):
                d,n=compose(frames,items,plate,stripes,ch,j);counts.append(n)
                if j in (0,48,96,144,191):cv2.imwrite(str(work/f'movement-{ch+1}-{j:03d}.jpg'),d,[cv2.IMWRITE_JPEG_QUALITY,93])
                p.stdin.write(d.tobytes())
                if j%48==0:print('Chapter',ch+1,'frame',j,'subjects',n,flush=True)
        finally:
            p.stdin.close();rc=p.wait()
            if rc:raise RuntimeError('Encoder error')
        if np.median(counts)<5:raise RuntimeError('Too few moving components')
def selftest():
    for ch in range(3):
        for j in range(192):assert min(voices(ch,j))>=0 and max(voices(ch,j))<276
    f=np.full((H,W,3),120,np.uint8);d=np.zeros_like(f);occ=np.zeros((H,W),np.uint8)
    it=(100,100,20,30,np.full((30,20),255,np.uint8))
    assert insert(d,f,it,occ) and not insert(d,f,it,occ)
    print('Temporal indexing and overlap checks passed')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:encode()
