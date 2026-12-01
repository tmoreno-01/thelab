"""Original soundtrack: 120 BPM, 45 bars. Continuous tonal grammar, evolving
rhythm, sparse percussion, stereo reflections and an explicit edit cue sheet."""
import json,pathlib,wave
import numpy as np
P=pathlib.Path(__file__).resolve().parent
edit=json.loads((P/'edit.json').read_text());rate=48000;length=edit['duration'];n=rate*length
t=np.arange(n,dtype=np.float64)/rate;tau=2*np.pi;rng=np.random.default_rng(2206)
mix=np.zeros((n,2),np.float32)
def sm(x):x=np.clip(x,0,1);return x*x*(3-2*x)
def add(start,sig,pan=0):
    k=int(round(start*rate));end=min(n,k+len(sig))
    if end<=k or k<0:return
    l=np.sqrt((1-pan)*.5);r=np.sqrt((1+pan)*.5);mix[k:end,0]+=sig[:end-k]*l;mix[k:end,1]+=sig[:end-k]*r
def tt(d):return np.arange(int(d*rate))/rate
def osc(f,x):return np.sin(tau*f*x)
def note(f,d,amp,pan=0,metal=.15):
    x=tt(d);env=sm(x/.012)*np.exp(-x/(d*.27))*sm((d-x)/.05)
    return amp*env*(osc(f,x)+metal*np.sin(tau*f*x+1.7*np.exp(-x*5)*osc(f*2.006,x))+.16*osc(f*2,x))
def kick():
    x=tt(.38);return .37*np.exp(-x*14)*np.sin(tau*(43*x+8.5*(1-np.exp(-x*25))))
def hat(d=.095,amp=.045):
    x=tt(d);a=rng.normal(0,1,len(x));a=np.diff(a,prepend=a[0]);return amp*np.exp(-x*55)*a
def snare():
    x=tt(.24);a=rng.normal(0,1,len(x));return .075*np.exp(-x*19)*a+.065*np.exp(-x*32)*osc(181,x)
def impact():
    x=tt(1.6);return .16*np.exp(-x*5)*np.sin(tau*(32*x+8*(1-np.exp(-x*9))))+.028*rng.normal(0,1,len(x))*np.exp(-x*10)
# A single harmonic trajectory across the piece, not a reset every shot.
roots=[36.708,36.708,43.654,41.203,36.708,32.703,43.654,36.708]
chords=[(0,7,10,14),(0,7,12,15),(0,5,10,14),(0,7,10,17)]
for bar in range(length//2):
    start=bar*2;root=roots[(bar//4)%8];phrase=bar//8
    active=[.48,.96,.72,.91,.45,.89][phrase]
    if 25<=bar<=28:active*=.31
    if bar>=41:active*=max(0,(45-bar)/4)
    # Low oscillators enter once per bar with smooth overlapping sustain.
    x=tt(2.45);env=sm(x/.18)*sm((2.45-x)/.55)
    bass=(osc(root,x)+.23*osc(root*2,x+.001*np.sin(x*5)))*env*.11
    add(start,bass)
    for j,s in enumerate(chords[(bar//4)%4]):
        f=root*4*2**(s/12);xx=tt(3.1);en=sm(xx/.56)*sm((3.1-xx)/1.05)
        signal=(np.sin(tau*f*xx+.26*np.sin(xx*3.1+j))+.22*osc(f*1.002,xx))*en*.019
        add(start,signal,(-1)**j*.58)
    # Percussion breathes with the composition. Silence and syncopation
    # matter more than a relentless beat.
    for k in range(8):
        at=start+k*.25
        if k in ([0,4] if phrase==0 else [0,3,4,6] if phrase in (1,2,5) else [0,4,7]) and active>.22:add(at,kick()*active)
        if k in (2,6) and active>.35:add(at,snare()*active,.06)
        if (k+bar)%5!=0:add(at,hat(.10,.034+(.024 if k%2 else 0))*active,(-1)**k*.42)
        if k in ([0,3,5,7] if bar%2==0 else [1,4,6]) and phrase not in (0,4):
            seq=[0,7,12,3,10,15,7,12];f=root*4*2**(seq[(k+bar*3)%8]/12)
            add(at,note(f,.35,.043*active,metal=.55),(-1)**(bar+k)*.36)
    if bar%4==3:
        add(start+1.5,note(root*6,.65,.043,metal=.85),.65)
# Accents keyed to actual cut positions, with restrained pre-cut textures.
at=0
for i,s in enumerate(edit['shots']):
    if i not in (0,):
        prev=edit['shots'][i-1]
        # Percussive material cuts are clean; aperture handovers get a short
        # pressure accent, not a stock transition whoosh.
        if prev['transition']=='cut':
            add(at,impact()*(.46 if i in (1,3,5,7,11,12) else .12))
        else:
            add(at,impact()*.42)
            x=tt(.18);add(max(0,at-.18),rng.normal(0,1,len(x))*.008*sm(x/.18),(-1)**i*.30)
    at+=s['length']
# A physical-sounding resonant motif follows the angular architectural
# movements. Different voices answer one another across the stereo field.
at=0
for i,shot in enumerate(edit['shots']):
    if shot['mode'] in ('assembly','hinge','vertical','convergence'):
        for j in range(int(shot['length']*2)):
            if j%5 not in (1,4):continue
            x=tt(.62);freq=196*(2**(((j*5+i*3)%12)/12))
            env=sm(x/.014)*np.exp(-x*7)*sm((.62-x)/.10)
            sig=.035*env*(osc(freq,x)+.48*osc(freq*1.499,x)+.19*osc(freq*3.014,x))
            add(at+j*.5,sig,(-1)**j*.65)
    at+=shot['length']
# Short cross-channel reflections (no long washy reverb).
for delay,amp in [(.093,.09),(.187,.06),(.311,.035)]:
    k=int(delay*rate);mix[k:,0]+=mix[:-k,1].copy()*amp;mix[k:,1]+=mix[:-k,0].copy()*amp
f=(sm(t/.08)*sm((length-t)/.35)).astype(np.float32);mix*=f[:,None]
mix=np.tanh(mix*1.65);peak=float(np.abs(mix).max());mix*=.86/max(.86,peak)
out=pathlib.Path('grade-v10-parts');out.mkdir(exist_ok=True)
with wave.open(str(out/'score.wav'),'wb') as w:
    w.setparams((2,2,rate,0,'NONE','not compressed'));w.writeframes((mix*32767).astype('<i2').tobytes())
