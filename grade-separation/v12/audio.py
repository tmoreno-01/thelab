import pathlib,subprocess,hashlib,urllib.parse
import numpy as np
p=pathlib.Path('grade-v12-parts');p.mkdir(exist_ok=True)
name='Urban_Street_on_a_Rainy_Afternoon.flac';h=hashlib.md5(name.encode()).hexdigest()
url=f'https://upload.wikimedia.org/wikipedia/commons/{h[0]}/{h[:2]}/{urllib.parse.quote(name)}'
raw=p/'street.flac'
# Source is a field recording by Extemporalist, CC0. No generated song.
subprocess.run(['curl','-fL','--retry','2','--max-time','240','-A','LifeAfterLogic-Lab/1.0 (creative research)','-o',str(raw),url],check=True)
rate=48000
a=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-ss','20','-i',str(raw),'-t','35','-vn','-ac','2','-ar',str(rate),'-f','f32le','pipe:1']),dtype='<f4').reshape(-1,2)
assert len(a)>=24*rate
# Asynchronous sound streams mirror the image's time voices. Preserve
# real traffic noise and transients; no synthetic instruments.
n=24*rate;mix=a[:n].copy()*.65
for start,end,shift,gain,pan,reverse in [(1,8,6,.16,-.6,False),(3,7,14,.14,.6,True),(8,16,10,.23,.7,True),(10,15,17,.14,-.6,False),(16,24,2,.25,-.4,False),(18,23,24,.18,.5,True)]:
    count=(end-start)*rate;b=a[shift*rate:shift*rate+count].copy()
    if reverse:b=b[::-1].copy()
    edge=min(rate//12,len(b)//2)
    b[:edge]*=np.linspace(0,1,edge)[:,None];b[-edge:]*=np.linspace(1,0,edge)[:,None]
    b*=gain*np.array([1-pan*.45,1+pan*.45])
    mix[start*rate:start*rate+len(b)]+=b
mix[:4800]*=np.linspace(0,1,4800)[:,None];mix[-12000:]*=np.linspace(1,0,12000)[:,None]
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(rate),'-ac','2','-i','pipe:0','-af','highpass=f=38,loudnorm=I=-18:TP=-1.5:LRA=11','-ar',str(rate),'-c:a','pcm_s16le',str(p/'score.wav')],input=mix.astype('<f4').tobytes(),check=True)
