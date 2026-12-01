"""Use a real CC-BY composition, not a synthesized backing track.
Select a 90-second passage by measured musical dynamics; normalize its
level and expose the transient and energy envelopes to the picture engine.
"""
import json,pathlib,subprocess,wave
import numpy as np
P=pathlib.Path(__file__).resolve().parent
E=json.loads((P/'edit.json').read_text());music=E['music']
out=pathlib.Path('grade-v11-parts');out.mkdir(exist_ok=True)
raw=out/'music-original.audio'
def run(a):subprocess.run([str(x) for x in a],check=True)
for url in music['urls']:
    try:
        run(['curl','--fail','--location','--retry','3','--retry-all-errors','--connect-timeout','20','--max-time','240','-A','LifeAfterLogic-Lab/1.0 (creative research)','-o',raw,url])
        run(['ffprobe','-v','error','-select_streams','a:0','-show_entries','stream=codec_name','-of','csv=p=0',raw]);break
    except subprocess.CalledProcessError:raw.unlink(missing_ok=True)
else:raise RuntimeError('Licensed soundtrack unavailable')
rate=48000;fps=24;step=rate//fps;duration=E['duration']
a=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(raw),'-vn','-ac','2','-ar',str(rate),'-f','f32le','pipe:1']),dtype='<f4').reshape(-1,2)
# Evaluate musical change at the actual picture frame rate.
def features(audio):
    m=audio.mean(axis=1);n=len(m)//step
    b=m[:n*step].reshape(n,step)
    rms=np.sqrt(np.mean(b*b,axis=1)+1e-10)
    spec=np.log1p(np.abs(np.fft.rfft(b*np.hanning(step),axis=1))*8)
    flux=np.r_[0,np.maximum(0,np.diff(spec,axis=0)).mean(axis=1)]
    return rms,flux
r,f=features(a)
win=duration*fps
if len(r)<win:raise RuntimeError('Music shorter than film')
# Pick a musically active excerpt with a strong progression rather than
# simply cutting the first 90 seconds of an ambient introduction.
best=None
for k in range(0,len(r)-win+1,2*fps):
    rr=r[k:k+win];ff=f[k:k+win]
    if np.percentile(rr,20)<.008:continue
    score=float(np.percentile(ff,85)*.60+np.std(rr)*.65+np.percentile(rr,60)*.25)
    if best is None or score>best[0]:best=(score,k)
start=(best[1] if best else 0)*step
clip=a[start:start+duration*rate].copy()
r,f=features(clip)
def norm(x):
    lo,hi=np.percentile(x,[10,96]);return np.clip((x-lo)/max(1e-8,hi-lo),0,1)
energy=norm(r);attack=norm(f)
# Short smoothing of the local visual control, no frame-wide flashes.
energy=np.convolve(energy,np.ones(7)/7,'same')
attack=np.maximum(0,attack-.35)/.65
attack=np.convolve(attack,[.2,.6,.2],'same')
cue={'title':music['title'],'artist':music['artist'],'startSeconds':start/rate,'energy':energy.round(5).tolist(),'attack':attack.round(5).tolist()}
(out/'cues.json').write_text(json.dumps(cue))
# Gentle audio-only edit boundaries. No extra synthetic melody or percussion.
clip[:int(.15*rate)]*=np.linspace(0,1,int(.15*rate))[:,None]
clip[-int(.8*rate):]*=np.linspace(1,0,int(.8*rate))[:,None]
peak=float(np.abs(clip).max())
if peak<.01:raise RuntimeError('Soundtrack silent')
clip*=.88/max(peak,.88)
tmp=out/'music-cut.wav'
with wave.open(str(tmp),'wb') as w:
    w.setparams((2,2,rate,0,'NONE','not compressed'));w.writeframes((np.clip(clip,-1,1)*32767).astype('<i2').tobytes())
run(['ffmpeg','-v','error','-y','-i',tmp,'-af','loudnorm=I=-16:TP=-1.5:LRA=12','-ar',rate,'-ac',2,'-c:a','pcm_s16le',out/'score.wav'])
print('Licensed music:',music['artist'],music['title'],'excerpt starts',start/rate)
