import pathlib, subprocess, urllib.request, time, json, tempfile, shutil
root=pathlib.Path(__file__).resolve().parents[1]
out=root/'simultaneity'/'examples';out.mkdir(parents=True,exist_ok=True)
clips=json.loads((out/'sources.json').read_text())
fail=[]
for slug,title,src,page,author,license in clips:
    target=out/(slug+'.mp4')
    if target.exists():continue
    try:
        with tempfile.TemporaryDirectory() as tmp:
            if src.startswith('https:'):
                raw=pathlib.Path(tmp)/'source'
                for i in range(3):
                    try:
                        req=urllib.request.Request(src,headers={'User-Agent':'LifeAfterLogic-Simultaneity/2.0 (creative research; hello@lifeafterlogic.com)'})
                        with urllib.request.urlopen(req,timeout=120) as r,raw.open('wb') as f:shutil.copyfileobj(r,f)
                        break
                    except Exception:
                        if i==2:raise
                        time.sleep(8*(i+1))
            else:raw=root/src
            dst=pathlib.Path(tmp)/'encoded.mp4'
            subprocess.run(['ffmpeg','-y','-loglevel','error','-i',str(raw),'-t','65','-an','-vf',"scale='min(1920,iw)':-2:flags=lanczos,fps=24",'-c:v','libx264','-preset','fast','-crf','19','-pix_fmt','yuv420p','-movflags','+faststart',str(dst)],check=True)
            subprocess.run(['ffprobe','-v','error',str(dst)],check=True)
            shutil.move(dst,target)
            print('Encoded',slug,flush=True)
    except Exception as e:
        fail.append(slug);print('FAILED',slug,e,flush=True)
print('Unavailable:',fail,flush=True)
if not list(out.glob('*.mp4')):raise SystemExit('No sample videos encoded')
