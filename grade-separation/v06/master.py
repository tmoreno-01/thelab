"""Grade Separation v.06 — clean optical edit.
Hard cuts carry matching geometry and musical timing. Six short transitions
are opaque moving apertures or architectural edges; only subpixel matte
boundaries are antialiased. Neither picture is faded, dissolved or warped.
"""
import pathlib,json,math,subprocess
import numpy as np
import cv2
P=pathlib.Path(__file__).resolve().parent
E=json.loads((P/'edit.json').read_text());SHOTS=E['shots'];FPS=24;W,H=1920,1080
cv2.setNumThreads(2)
out=P/'rendered';out.mkdir(exist_ok=True);work=pathlib.Path('grade-v06-parts')
yy,xx=np.mgrid[0:H,0:W].astype(np.float32);X=(xx-W/2)/H;Y=(yy-H/2)/H
def smooth(x):
    x=np.clip(x,0,1);return x*x*(3-2*x)
def matte(field,u,feather=1.2):
    # Constant 2.4-pixel antialias band, never a broad transparent zone.
    f=feather/H
    p=float(field.min())-2*f+(float(field.max()-field.min())+4*f)*u
    return np.uint8(np.rint(255*np.clip((p-field+f)/(2*f),0,1)))
def mask_for(t,shot):
    kind=shot['transition']
    # Gentle acceleration, strong decisive centre, no long dissolve tails.
    u=float(.38*t+.62*smooth(t))
    if kind=='aperture':
        cx,cy=shot.get('center',[.50,.50])
        field=np.hypot(X-(cx-.5)*W/H,Y-(cy-.5))
    elif kind=='fault':
        # Open from the photographed architectural fracture. Two fronts
        # follow the outgoing angular edges as the new perspective enters.
        spine=.095*np.clip(Y+.13,-.18,.18)-.055*np.maximum(Y,0)
        field=np.abs(X-spine)+.036*np.abs(Y)
    elif kind=='edge':
        a=math.radians(shot.get('edgeAngle',0))
        field=X*math.cos(a)+Y*math.sin(a)
    else:raise ValueError('Unknown transition: '+kind)
    return matte(field,u)
def transition(a,b,t,shot):
    if t<=0:return a
    if t>=1 or shot['transition']=='cut':return b
    alpha=mask_for(t,shot)
    dst=a.copy()
    # Every interior pixel comes from exactly one image.
    cv2.copyTo(b,(alpha==255).astype(np.uint8),dst)
    partial=(alpha>0)&(alpha<255)
    if partial.any():
        f=alpha[partial,None].astype(np.uint16)
        dst[partial]=((a[partial].astype(np.uint16)*(255-f)+b[partial].astype(np.uint16)*f+127)//255).astype(np.uint8)
    return dst
def read(cap,path):
    ok,f=cap.read()
    if not ok:raise RuntimeError('Frame missing: '+str(path))
    return f
def assemble():
    files=sorted(work.glob('shot-*.mp4'));assert len(files)==len(SHOTS)
    dest=out/'picture.mp4'
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','slow','-crf','17','-maxrate','6800k','-bufsize','13600k','-pix_fmt','yuv420p','-threads','3',str(dest)],stdin=subprocess.PIPE)
    last=[];previous=None;count=0
    try:
        for i,(path,shot) in enumerate(zip(files,SHOTS)):
            cap=cv2.VideoCapture(str(path))
            n=round(shot['length']*FPS);extra=round(shot['overlap']*FPS)
            if not cap.isOpened():raise RuntimeError('Unable to decode '+str(path))
            for j in range(n):
                f=read(cap,path)
                if i and j==0:
                    cv2.imwrite(str(work/f'boundary-{i:02d}-before.jpg'),previous,[cv2.IMWRITE_JPEG_QUALITY,95])
                    cv2.imwrite(str(work/f'boundary-{i:02d}-after.jpg'),f,[cv2.IMWRITE_JPEG_QUALITY,95])
                if j<len(last):
                    u=j/max(1,len(last)-1)
                    f=transition(last[j],f,u,SHOTS[i-1])
                    if j==len(last)//2:cv2.imwrite(str(work/f'transition-{i:02d}.jpg'),f,[cv2.IMWRITE_JPEG_QUALITY,95])
                p.stdin.write(f.tobytes());count+=1;previous=f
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
    for shot in SHOTS[:-1]:
        if shot['transition']=='cut':
            assert np.array_equal(transition(a,b,.5,shot),b)
            continue
        assert round(shot['overlap']*FPS) in (6,8,9)
        assert np.array_equal(transition(a,b,0,shot),a)
        assert np.array_equal(transition(a,b,1,shot),b)
        prior=0
        for t in (.1,.3,.5,.7,.9):
            m=mask_for(t,shot);fraction=np.count_nonzero(m)/m.size
            assert fraction>=prior;prior=fraction
            assert np.count_nonzero((m>0)&(m<255))<m.size*.012
            f=transition(a,b,t,shot)
            assert f.shape==a.shape and f.min()>=a.min() and f.max()<=b.max()
    print('Opaque matte coverage, monotonic reveals, hard cuts and transition endpoints validated.')
if __name__=='__main__':
    import sys
    if '--self-test' in sys.argv:test()
    else:assemble()
