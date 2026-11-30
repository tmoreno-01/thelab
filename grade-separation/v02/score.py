import numpy as np, wave, pathlib
# Original restrained sound design: subharmonic machinery, hiss, resonant metallic
# transients and a pulse that disappears in the deep shaft. No borrowed audio.
rate=48000; length=84
t=np.arange(rate*length,dtype=np.float64)/rate
rng=np.random.default_rng(1612);noise=rng.standard_normal(t.size)
def smooth(x): x=np.clip(x,0,1);return x*x*(3-2*x)
fade=smooth(t/3)*smooth((length-t)/4)
pulse=(t*1.55)%1; slow=(t*.3875)%1
drive=smooth((t-6)/10)*(1-.83*smooth((t-53)/3)*(1-smooth((t-69)/3)))
base=np.sin(2*np.pi*(36*t+.35*np.sin(t*.28)))*.13
motor=(np.sin(2*np.pi*49*t+.4*np.sin(t*.45))+.34*np.sin(2*np.pi*98*t+.9*np.sin(t*.31)))*.053
kick=np.sin(2*np.pi*(40*pulse/1.55+4*(1-np.exp(-pulse*9))))*np.exp(-pulse*8)*.20*drive
metal=(np.sin(2*np.pi*243*t+.7*np.sin(t*1.7))+np.sin(2*np.pi*371*t))*np.exp(-slow*18)*.023*drive
air=noise*.014
cue=np.zeros_like(t)
for at in range(0,84,14):
 d=t-at; m=(d>=0)&(d<5);q=d[m];cue[m]+=.15*np.exp(-q*1.8)*np.sin(2*np.pi*(31*q+9*(1-np.exp(-q*4))))
 m=(d<0)&(d>-2);cue[m]+=noise[m]*.034*smooth((d[m]+2)/2)
stereo=[]
for sign in [-1,1]:
 drone=np.sin(2*np.pi*(73.4*t+sign*.11*np.sin(t*.43)))*.045+np.sin(2*np.pi*(110*t+sign*.14*np.sin(t*.19)))*.018
 stereo.append(np.tanh((base+motor+kick+metal+air+cue+drone)*fade*1.4))
a=(np.stack(stereo,axis=1)*32767).astype('<i2')
pathlib.Path('grade-parts').mkdir(exist_ok=True)
with wave.open('grade-parts/score.wav','wb') as w:w.setparams((2,2,rate,0,'NONE','not compressed'));w.writeframes(a.tobytes())
