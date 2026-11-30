"""Original 96-second stereo sound design, with movement cues tied to edit."""
import json,pathlib,wave
import numpy as np
p=pathlib.Path(__file__).resolve().parent;shots=json.loads((p/'edit.json').read_text())['shots']
rate=48000;length=sum(s['length'] for s in shots);t=np.arange(length*rate)/rate
rng=np.random.default_rng(306);n=rng.standard_normal(t.size)
def sm(v):v=np.clip(v,0,1);return v*v*(3-2*v)
def env(v,a,d):return sm(v/a)*np.exp(-np.maximum(v,0)/d)*(v>=0)
tau=2*np.pi;beat=t*1.7;phase=beat%1;idx=np.floor(beat).astype(int)
base=np.zeros_like(t);left=np.zeros_like(t);right=np.zeros_like(t)
starts=np.cumsum([0]+[s['length'] for s in shots[:-1]])
roots=[36,36,43.65,41.2,32.7,46.25,32.7,39,36.7,49,41.2,36]
for j,s in enumerate(shots):
    at=starts[j];d=t-at;sel=(d>=0)&(d<s['length']);q=d[sel];tt=t[sel];r=roots[j]
    # Cross-section-dependent dynamics: percussive compression, train
    # machinery, suspended drones, near-silent nocturne and final decay.
    level=[.22,.65,.85,.93,.33,.82,.16,.91,.27,.85,.67,.10][j]
    air=np.sin(tau*(r*.5*q+.26*np.sin(q*.28)))*.09
    bass=np.sin(tau*r*q+.36*np.sin(q*.36))*.11
    chord=sum(np.sin(tau*r*k*q+.8*np.sin(q*(.32+k*.03)))*amp for k,amp in [(2,.025),(2.99,.021),(4.02,.014),(5.51,.009)])
    kick=.23*level*np.exp(-phase[sel]*13)*np.sin(tau*(48*phase[sel]/1.7+5*(1-np.exp(-phase[sel]*7))))
    tick=(beat[sel]*2)%1;gate=(idx[sel]%4!=1)
    hats=n[sel]*np.exp(-tick*30)*.055*level*gate
    roll=(np.sin(tau*141*q+.85*np.sin(tau*24*q))+.45*np.sin(tau*232*q))*np.exp(-(beat[sel]*.5%1)*8)*.027*level
    pulse=(np.sin(tau*(r*3)*q+.9*np.sin(tau*r*1.5*q))*np.exp(-tick*10))*.026*level
    fade=sm(q/.16)*sm((s['length']-q)/.18)
    base[sel]+=(air+bass+chord+kick+hats+roll+pulse)*fade
    for sign,a in [(-1,left),(1,right)]:
        a[sel]+=(np.sin(tau*(r*2.011)*q+sign*.47*np.sin(q*.7))*.016+np.sin(tau*(r*5.01)*q+sign*.7*np.sin(q*.23))*.012)*fade
# Cuts have physically motivated pressure release and short metallic tails.
for i,at in enumerate(starts):
    d=t-at;m=(d>=0)&(d<3.5);q=d[m]
    base[m]+=.16*np.exp(-q*2.4)*np.sin(tau*(31*q+8*(1-np.exp(-q*4))))+.032*n[m]*np.exp(-q*3.2)
    m=(d<0)&(d>-1.3);base[m]+=.026*n[m]*sm((d[m]+1.3)/1.3)
# Continuous acoustic floor; fades avoid clipping and dead starts.
f=sm(t/2.5)*sm((length-t)/4);base+=.008*n
a=np.stack([np.tanh((base+left)*1.6)*f,np.tanh((base+right)*1.6)*f],axis=1)
a=(a*32767).astype('<i2')
out=pathlib.Path('grade-v03-parts');out.mkdir(exist_ok=True)
with wave.open(str(out/'score.wav'),'wb') as w:w.setparams((2,2,rate,0,'NONE','not compressed'));w.writeframes(a.tobytes())
