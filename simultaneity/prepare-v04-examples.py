import pathlib, subprocess, urllib.request, urllib.parse, tempfile, json, time, shutil, re, html, hashlib, concurrent.futures
import cv2, numpy as np
cv2.setNumThreads(1)
root=pathlib.Path(__file__).resolve().parents[1]
out=root/'simultaneity'/'examples-v04';out.mkdir(parents=True,exist_ok=True)
sources=json.loads((root/'simultaneity'/'sources-v04.json').read_text())
agent='LifeAfterLogic-Simultaneity/4.0 (creative research; hello@lifeafterlogic.com)'
def fetch(url):
    for attempt in range(3):
        try:return urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':agent}),timeout=90)
        except Exception:
            if attempt==2:raise
            time.sleep(3*(attempt+1))
def strip(s):return html.unescape(re.sub('<[^>]+>','',s)).strip()
def metadata(page):
    query=urllib.parse.urlencode(dict(action='query',titles='File:'+page,prop='imageinfo',iiprop='url|extmetadata|size',format='json'))
    with fetch('https://commons.wikimedia.org/w/api.php?'+query) as r: data=json.load(r)
    info=next(iter(data['query']['pages'].values()))['imageinfo'][0]
    md=info['extmetadata']; lic=md.get('LicenseUrl',{}).get('value','');name=strip(md.get('Artist',{}).get('value',''))
    if not lic or not ('creativecommons.org/licenses/by/' in lic or 'creativecommons.org/licenses/by-sa/' in lic or 'creativecommons.org/publicdomain/' in lic):raise ValueError('No supported redistributable licence')
    if not name: name=strip(md.get('Credit',{}).get('value',''))
    if not name:raise ValueError('No attribution metadata')
    if info.get('size',0)>300_000_000:raise ValueError('Source exceeds download budget')
    return info['url'],name,lic,info.get('descriptionurl','https://commons.wikimedia.org/wiki/File:'+urllib.parse.quote(page))
def intervals(raw,work):
    # Decode a small 4fps analysis proxy, rather than repeatedly seeking a full-resolution video.
    proxy=work/'analysis.mp4'
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',str(raw),'-t','100','-an','-vf','scale=640:-2,fps=4','-c:v','libx264','-preset','ultrafast','-crf','26',str(proxy)],check=True,timeout=150)
    cap=cv2.VideoCapture(str(proxy));fs=[]; orb=cv2.ORB_create(1500,fastThreshold=12); matcher=cv2.BFMatcher(cv2.NORM_HAMMING)
    while True:
        ok,im=cap.read()
        if not ok:break
        grey=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY); fs.append((orb.detectAndCompute(grey,None),grey.shape))
    cap.release()
    if len(fs)<24:return None
    def stable(a,b):
        (kp,des),shape=a;(kq,ds),_=b
        if des is None or ds is None or len(des)<30 or len(ds)<30:return False
        pairs=matcher.knnMatch(ds,des,k=2)
        good=[m for pair in pairs if len(pair)==2 for m,n in [pair] if m.distance<.74*n.distance]
        if len(good)<28:return False
        x=np.float32([kq[m.queryIdx].pt for m in good]);y=np.float32([kp[m.trainIdx].pt for m in good])
        mat,inl=cv2.estimateAffinePartial2D(x,y,method=cv2.RANSAC,ransacReprojThreshold=1.5,maxIters=1500)
        if mat is None or inl is None:return False
        valid=inl.ravel()>0
        if valid.sum()<24 or valid.mean()<.50:return False
        span=np.ptp(y[valid],axis=0)
        if span[0]<shape[1]*.27 or span[1]<shape[0]*.22:return False
        corners=np.float32([[0,0],[shape[1],0],[0,shape[0]],[shape[1],shape[0]]])
        return np.linalg.norm(corners@mat[:,:2].T+mat[:,2]-corners,axis=1).max()<=2.6
    best=None;i=0
    while i<len(fs)-20:
        j=i+1
        while j<len(fs) and j-i<=160 and stable(fs[i],fs[j]) and stable(fs[j-1],fs[j]):j+=1
        duration=(j-1-i)/4
        if duration>=5.75 and (best is None or duration>best[1]):best=(i/4,duration)
        if best and best[1]>=39.5:break
        i+=max(1,(j-i)//2)
    return best
def prepare(c):
    slug,title,page=c;target=out/(slug+'.mp4');poster=out/(slug+'.jpg')
    try:
        src,author,lic,link=metadata(page)
        with tempfile.TemporaryDirectory() as tmp:
            work=pathlib.Path(tmp);raw=work/'original'
            with fetch(src) as r,raw.open('wb') as f:shutil.copyfileobj(r,f)
            section=intervals(raw,work)
            if not section:raise ValueError('No continuous stationary shot of at least 5.75 seconds')
            start,duration=section
            subprocess.run(['ffmpeg','-y','-loglevel','error','-ss',str(start),'-i',str(raw),'-t',str(duration),'-an','-vf',"scale='min(1920,iw)':-2:flags=lanczos,fps=24",'-c:v','libx264','-threads','2','-preset','fast','-crf','20','-maxrate','6M','-bufsize','12M','-pix_fmt','yuv420p','-movflags','+faststart',str(target)],check=True,timeout=220)
            if target.stat().st_size>=75_000_000:raise ValueError('File exceeds repository size budget')
            final=intervals(target,work)
            if not final or final[1]<duration-1.0:raise ValueError('Encoded shot failed stability recheck')
            subprocess.run(['ffmpeg','-y','-loglevel','error','-ss',str(duration*.35),'-i',str(target),'-frames:v','1','-vf','scale=480:-2','-q:v','3',str(poster)],check=True)
        print('PASS',slug,duration,flush=True)
        return True,dict(slug=slug,title=title,file=target.name,poster=poster.name,duration=duration,validated=True,source_start=start,page=link,author=author,license=lic)
    except Exception as err:
        target.unlink(missing_ok=True);poster.unlink(missing_ok=True);print('REJECT',slug,str(err),flush=True)
        return False,dict(slug=slug,reason=str(err))
# Each candidate is independent; partial success is published.
manifest={'clips':[],'rejected':[]}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    for success,entry in pool.map(prepare,sources):
        manifest['clips' if success else 'rejected'].append(entry)
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
if not manifest['clips']:raise SystemExit('No additional clips passed')
