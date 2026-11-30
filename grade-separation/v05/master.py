"""Film assembly: overlapping real motion handles, exact 92-second timeline.
The outgoing image continues moving after each editorial boundary. Transition
mattes are guided by photographic luminance and physical axes; no 3-D geometry."""
import pathlib, json, math, subprocess
import numpy as np
import cv2
P=pathlib.Path(__file__).resolve().parent
E=json.loads((P/'edit.json').read_text());SHOTS=E['shots'];FPS=24;W,H=1920,1080
cv2.setNumThreads(2)
out=P/'rendered';out.mkdir(exist_ok=True);work=pathlib.Path('grade-v05-parts')
yy,xx=np.mgrid[0:H,0:W].astype(np.float32);X=(xx-W/2)/H;Y=(yy-H/2)/H
RAD=np.hypot(X,Y);D=(X*.72+Y*.69)
def smooth(x):
    x=np.clip(x,0,1);return x*x*(3-2*x)
def g(f):
    v=cv2.cvtColor(f,cv2.COLOR_BGR2GRAY)
    return cv2.GaussianBlur(v.astype(np.float32)/255,(0,0),10)
def optical(im,scale=1,roll=0):
    mat=cv2.getRotationMatrix2D((W/2,H/2),roll,scale)
    return cv2.warpAffine(im,mat,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
def transition(a,b,t,kind):
    if t<=0:return a
    if t>=1:return b
    u=smooth(t)
    la,lb=g(a),g(b)
    # Carry the previous visual axis over the boundary. Scale excursions
    # are deliberately small, preserving the photographed proportions.
    if kind=='iris':
        a=optical(a,1+.055*u,-1.7*u);b=optical(b,1+.075*(1-u),1.7*(1-u))
        # Enter through the existing dark aperture; brighter source
        # boundaries govern the precise reveal contour.
        field=RAD*.82+.13*(la-lb);threshold=-.18+1.31*u
        alpha=smooth((threshold-field+.085)/.17)
    elif kind=='axis':
        a=optical(a,1+.025*u);b=optical(b,1+.035*(1-u))
        # Directional handover centred around a common diagonal. Soft
        # brightness contours interrupt the transition at real edges.
        field=np.abs(D)*.85+.14*(la-lb);threshold=-.15+1.12*u
        alpha=smooth((threshold-field+.095)/.19)
    elif kind=='texture':
        # Material match: comparable edges and tones pass at slightly
        # different rates, no rectangular mask or random noise.
        field=.50+.35*(la-lb)+.12*np.sin(D*3.2)
        alpha=smooth(((-.15+1.30*u)-field+.20)/.40)
    elif kind=='luma':
        # Day/night handover follows recorded lights and dark streets.
        field=.55+.27*la-.38*lb
        alpha=smooth(((-.17+1.35*u)-field+.16)/.32)
    else:alpha=np.full((H,W),u,np.float32)
    alpha=(alpha*255).astype(np.uint8)
    # Fast, accurate 8-bit alpha composite. At the endpoints the exact
    # original frame is returned; no leftover edge fragments.
    f=alpha.astype(np.uint16)[...,None]
    return ((a.astype(np.uint16)*(255-f)+b.astype(np.uint16)*f+127)//255).astype(np.uint8)
def read(cap,path):
    ok,f=cap.read()
    if not ok:raise RuntimeError('Frame missing: '+str(path))
    return f
def assemble():
    files=sorted(work.glob('shot-*.mp4'));assert len(files)==len(SHOTS)
    dest=out/'picture.mp4'
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','18','-maxrate','6800k','-bufsize','13600k','-pix_fmt','yuv420p','-threads','3',str(dest)],stdin=subprocess.PIPE)
    last=[];count=0
    try:
        for i,(path,shot) in enumerate(zip(files,SHOTS)):
            cap=cv2.VideoCapture(str(path))
            n=round(shot['length']*FPS);extra=round(shot['overlap']*FPS)
            if not cap.isOpened():raise RuntimeError('Unable to decode '+str(path))
            for j in range(n):
                f=read(cap,path)
                if j<len(last):
                    u=j/max(1,len(last)-1)
                    f=transition(last[j],f,u,SHOTS[i-1]['transition'])
                    if j==len(last)//2:cv2.imwrite(str(work/f'transition-{i:02d}.jpg'),f,[cv2.IMWRITE_JPEG_QUALITY,94])
                p.stdin.write(f.tobytes());count+=1
            last=[read(cap,path) for _ in range(extra)]
            ok,_=cap.read();assert not ok,('Unexpected extra frames',path)
            cap.release();print('Master:',i,shot['title'],count,flush=True)
    finally:
        p.stdin.close();c=p.wait()
        if c:raise RuntimeError('Encoder failed '+str(c))
    assert count==E['duration']*FPS
    print('Exact frame count:',count)
def test():
    a=np.zeros((H,W,3),np.uint8);a[:]=[40,80,110];b=np.zeros_like(a);b[:]=[180,150,120]
    for kind in ('iris','axis','texture','luma'):
        assert np.array_equal(transition(a,b,0,kind),a)
        assert np.array_equal(transition(a,b,1,kind),b)
        m=transition(a,b,.5,kind)
        assert m.shape==a.shape and m.min()>=0 and m.max()<=b.max() and m.mean()>a.mean()*.6
    print('Transition endpoint and range checks passed.')
if __name__=='__main__':
    import sys
    if '--self-test' in sys.argv:test()
    else:assemble()
