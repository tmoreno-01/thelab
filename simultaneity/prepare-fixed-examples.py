import pathlib, subprocess, urllib.request, tempfile, json, time, shutil
import cv2, numpy as np
root=pathlib.Path(__file__).resolve().parents[1]
out=root/'simultaneity'/'examples-v03';out.mkdir(parents=True,exist_ok=True)
sources=json.loads((root/'simultaneity'/'examples'/'sources.json').read_text())
orb=cv2.ORB_create(2200, fastThreshold=12)
matcher=cv2.BFMatcher(cv2.NORM_HAMMING)
def features(frame):
    h,w=frame.shape[:2]; frame=cv2.resize(frame,(640,max(1,round(h*640/w))),interpolation=cv2.INTER_AREA)
    return orb.detectAndCompute(cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY),None),frame.shape
def stable(a,b,shape):
    kp,des=a; kq,ds=b
    if des is None or ds is None or len(des)<35 or len(ds)<35:return False
    pairs=matcher.knnMatch(ds,des,k=2)
    good=[m for pair in pairs if len(pair)==2 for m,n in [pair] if m.distance<.72*n.distance]
    if len(good)<35:return False
    x=np.float32([kq[m.queryIdx].pt for m in good]); y=np.float32([kp[m.trainIdx].pt for m in good])
    mat,inl=cv2.estimateAffinePartial2D(x,y,method=cv2.RANSAC,ransacReprojThreshold=1.5,maxIters=2000)
    if mat is None or inl is None:return False
    ok=inl.ravel()>0
    if ok.sum()<28 or ok.mean()<.55:return False
    span=np.ptp(y[ok],axis=0)
    if span[0]<shape[1]*.27 or span[1]<shape[0]*.22:return False
    corners=np.float32([[0,0],[shape[1],0],[0,shape[0]],[shape[1],shape[0]]])
    displacement=np.linalg.norm(corners@mat[:,:2].T+mat[:,2]-corners,axis=1)
    return float(displacement.max())<=2.6
def intervals(raw):
    cap=cv2.VideoCapture(str(raw)); fps=cap.get(cv2.CAP_PROP_FPS) or 24; total=cap.get(cv2.CAP_PROP_FRAME_COUNT)/fps
    step=.5; times=np.arange(.3,min(total-.3,120),step)
    fs=[]
    for t in times:
        cap.set(cv2.CAP_PROP_POS_MSEC,float(t)*1000); ok,frame=cap.read()
        fs.append(features(frame) if ok else None)
    cap.release()
    best=None
    # All half-second samples must agree with the first AND previous sample.
    # Check multiple start points so a locked-off shot after a pan can qualify.
    for i in range(len(fs)):
        if fs[i] is None:continue
        j=i+1
        while j<len(fs) and fs[j] is not None and times[j]-times[i]<=45:
            if not stable(fs[i][0],fs[j][0],fs[i][1]) or not stable(fs[j-1][0],fs[j][0],fs[i][1]):break
            j+=1
        dur=float(times[j-1]-times[i])
        if dur>=12 and (best is None or dur>best[1]):best=(float(times[i]),dur)
        if best and best[1]>=44.5:break
    return best
manifest={'clips':[],'rejected':[]}
for slug,title,src,page,author,lic in sources:
    try:
        with tempfile.TemporaryDirectory() as temp:
            raw=pathlib.Path(temp)/'source'
            if src.startswith('https:'):
                for attempt in range(3):
                    try:
                        req=urllib.request.Request(src,headers={'User-Agent':'LifeAfterLogic-Simultaneity/3.0 (creative research; hello@lifeafterlogic.com)'})
                        with urllib.request.urlopen(req,timeout=120) as r,raw.open('wb') as f:shutil.copyfileobj(r,f)
                        break
                    except Exception:
                        if attempt==2:raise
                        time.sleep(6*(attempt+1))
            else:raw=root/src
            section=intervals(raw)
            if not section:raise ValueError('No continuous 12-second stationary section')
            start,duration=section; target=out/(slug+'.mp4')
            subprocess.run(['ffmpeg','-y','-loglevel','error','-ss',str(start),'-i',str(raw),'-t',str(duration),'-an','-vf',"scale='min(1920,iw)':-2:flags=lanczos,fps=24",'-c:v','libx264','-preset','fast','-crf','20','-maxrate','7M','-bufsize','14M','-pix_fmt','yuv420p','-movflags','+faststart',str(target)],check=True)
            if target.stat().st_size>=85_000_000:target.unlink();raise ValueError('Encoded file exceeds safe GitHub cap')
            # Recheck the encoded version, not just its source.
            final=intervals(target)
            if not final or final[1]<duration-1.6:target.unlink();raise ValueError('Encoded clip failed stability recheck')
            from urllib.parse import quote
            license='https://creativecommons.org/publicdomain/zero/1.0/' if lic.startswith('zero') else 'https://creativecommons.org/licenses/'+lic+'/'
            manifest['clips'].append(dict(slug=slug,title=title,file=target.name,duration=duration,validated=True,source_start=start,page='https://commons.wikimedia.org/wiki/File:'+quote(page),author=author,license=license))
            print('PASS',slug,start,duration,target.stat().st_size,flush=True)
    except Exception as exc:
        (out/(slug+'.mp4')).unlink(missing_ok=True)
        manifest['rejected'].append({'slug':slug,'reason':str(exc)})
        print('REJECT',slug,exc,flush=True)
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
if not manifest['clips']:raise SystemExit('No clips passed stationary-camera validation')
