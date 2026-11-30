"""Grade Separation v.02: original six-shot photographic 2.5D film.
All visible architectural surfaces are sampled from live-action motion plates.
No geometry substitutes for actual filmed vehicles or buildings.
"""
import argparse, json, math, pathlib, subprocess, collections, os
import numpy as np
import cv2
from concurrent.futures import ThreadPoolExecutor
BASE=pathlib.Path(__file__).resolve().parent
SRC=json.loads((BASE/'sources.json').read_text())
FPS=24; SHOT=14; W,H=1920,1080
cv2.setNumThreads(2)
def smooth(x):
    x=np.clip(x,0,1);return x*x*(3-2*x)
def lerp(a,b,t):return a+(b-a)*t
def sh(cmd): subprocess.run([str(v) for v in cmd],check=True)
def normalize(i,work):
    s=SRC[i]; raw=work/(s['id']+'-raw.mp4'); out=work/(s['id']+'.mp4')
    if not raw.exists():
        sh(['curl','--fail','--location','--retry','4','--retry-all-errors','--max-time','240','-A','Mozilla/5.0','-o',raw,s['url']])
    sh(['ffmpeg','-v','error','-y','-ss',s['start'],'-t',SHOT*s['speed']+.35,'-i',raw,'-t',SHOT,'-an','-vf',f'crop=min(iw\,ih*16/9):min(ih\,iw*9/16),scale=1920:1080:flags=lanczos,setpts=PTS/{s["speed"]},fps=24','-c:v','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-threads','2',out])
    return out
def rotation(ax,ay,az):
    sx,cx=np.sin(ax),np.cos(ax);sy,cy=np.sin(ay),np.cos(ay);sz,cz=np.sin(az),np.cos(az)
    return np.array([[cz,-sz,0],[sz,cz,0],[0,0,1]])@np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]])@np.array([[1,0,0],[0,cx,-sx],[0,sx,cx]])
def rect(x0,y0,x1,y1):return np.array([[x0,y0],[x1,y0],[x1,y1],[x0,y1]],np.float32)
def quad(x0,y0,x1,y1,z=0):return np.c_[rect(x0,y0,x1,y1),np.full(4,z)]
def transform(q,origin=(0,0,0),angle=(0,0,0),pivot=None):
    if pivot is None:pivot=q.mean(axis=0)
    return (q-pivot)@rotation(*angle).T+pivot+origin
def project(q,view,dist,zoom,center=(0,0)):
    q=q@view.T
    den=np.maximum(150,dist+q[:,2])
    return (q[:,:2]*(dist/den[:,None])*zoom+np.array([W/2+center[0],H/2+center[1]])).astype(np.float32),q[:,2].mean()
# A face has four projected corners and a rectangular source aperture. Source
# frames remain moving across every face; sidewall texture is sampled from its own cut edge.
def plate(faces,q,uv,frame=0,light=1,thickness=14,sides=True):
    faces.append((q,uv,frame,light))
    if not sides or thickness<=0:return
    back=q.copy();back[:,2]+=thickness
    x0,y0=uv[0];x1,y1=uv[2];dx=max(2,(x1-x0)*.028);dy=max(2,(y1-y0)*.035)
    strips=[rect(x0,y0,x1,y0+dy),rect(x1-dx,y0,x1,y1),rect(x0,y1-dy,x1,y1),rect(x0,y0,x0+dx,y1)]
    for j in range(4):
        k=(j+1)%4
        faces.append((np.array([q[j],q[k],back[k],back[j]]),strips[j],frame,light*(.31 if j in (1,2) else .43)))
def fituv(q):return rect((q[0,0]+960),q[0,1]+540,q[2,0]+960,q[2,1]+540)
def make_faces(shot,t):
    u=t/SHOT;a=smooth(u);faces=[];dist=2100;center=(0,0)
    if shot==0:
        # Road network fractures along a diagonal zipper; disjoint source apertures
        # reconstruct the original image exactly when the pieces are closed.
        e=smooth((u-.12)/.70);view=rotation(.17*a,-.21*a,-.08-.32*a);zoom=lerp(.89,.76,a)
        for i in range(12):
            x0=-960+i*160;x1=x0+160
            q=quad(x0,-540,x1,540)
            f=smooth((u-.11-i*.022)/.63)
            q=transform(q,((i-5.5)*22*f,math.sin(i*.84)*85*f,i*35*f-180*f),(.07*f*math.sin(i),.22*f*math.cos(i*.64),.035*f*(i-5.5)))
            plate(faces,q,rect(x0+960,0,x1+960,1080),int(12*f*(i%4)),1-.085*f*(i%3),24)
    elif shot==1:
        # Long freeway plates peel into a stair-like parallel structure.
        view=rotation(.48-.28*a,-.23+.35*a,-.24+.64*a);zoom=.99-.21*a;dist=2050
        for i in range(11):
            y0=-495+i*90;y1=y0+90
            f=smooth((u+.12-i*.032)/.74)
            q=quad(-925,y0,925,y1)
            q=transform(q,((i-5)*13*f, (i-5)*46*f, (i-5)*95*f),(.17*f*math.sin(i*.55),.08*f*math.cos(i*.5),.045*f*(i-5)))
            plate(faces,q,rect(35,y0+540,1885,y1+540),min(21,i*2),.88+.1*math.cos(i*.6),38)
    elif shot==2:
        # City block sectioning: nested real rooftop strips fold out into a
        # deep fault. Unequal widths preserve the architectural asymmetry.
        view=rotation(.30+.24*a,.21-.45*a,-.14+.57*a);zoom=.94-.12*a;dist=2300
        cuts=[-900,-675,-480,-330,-95,110,315,570,760,900]
        for i,(x0,x1) in enumerate(zip(cuts[:-1],cuts[1:])):
            f=smooth((u+.08-i*.034)/.70)
            q=quad(x0,-515,x1,515)
            q=transform(q,((i-4)*35*f,math.sin(i*1.3)*96*f,(i-4)*118*f),(.09*f*math.sin(i),.31*f*math.sin(i*.73),.06*f*(i-4)))
            plate(faces,q,rect(x0+960,25,x1+960,1055),min(21,i*3),.98-.12*(i%3),46)
    elif shot==3:
        # A moving roundabout is divided into concentric, rectangular frame
        # apertures. A continuous path through the void replaces a circular spiral.
        view=rotation(.18+.42*a,-.10+.23*a,-.14-.50*a);zoom=.85+.15*a;dist=2300
        for i in range(8):
            s=1-i*.092;xx=890*s;yy=505*s
            # each ring samples its own non-overlapping source strip
            inner=.77;qx=xx*inner;qy=yy*inner
            pieces=[(-xx,-yy,xx,-qy),(-xx,qy,xx,yy),(-xx,-qy,-qx,qy),(qx,-qy,xx,qy)]
            f=smooth((u+i*.048)/.82);z=i*115
            for j,(x0,y0,x1,y1) in enumerate(pieces):
                q=quad(x0,y0,x1,y1,z)
                q=transform(q,(math.sin(i*.82)*94*f,math.cos(i*.82)*45*f,0),(0,0,(i-3.5)*.048*f),np.array([0,0,z]))
                plate(faces,q,rect(x0+960,y0+540,x1+960,y1+540),min(21,i*3),1-i*.063,18)
    elif shot==4:
        # Offset nested building apertures, each made from genuinely moving
        # building footage. Camera pushes down the shaft; not a repeated cube.
        view=rotation(.09*math.sin(u*math.pi),-.10+.22*a,.17-.58*a);zoom=.81+1.22*a;dist=2400
        for i in range(11):
            xx=880-i*44;yy=500-i*24;tx=xx*.70;ty=yy*.68
            z=i*190-lerp(0,1500,a)
            for j,(x0,y0,x1,y1) in enumerate([(-xx,-yy,xx,-ty),(-xx,ty,xx,yy),(-xx,-ty,-tx,ty),(tx,-ty,xx,ty)]):
                q=quad(x0,y0,x1,y1,z)
                q=transform(q,(math.sin(i*.75)*44,math.cos(i*.55)*34,0),(0,0,.035*i),np.array([0,0,z]))
                # Source edges stay attached to the same geometry as it travels.
                uv=rect(x0+960,y0+540,x1+960,y1+540)
                plate(faces,q,uv,min(21,i*2),max(.32,.96-i*.056),30)
    else:
        # Final traffic shot reconstitutes as a single street plane rather than
        # another tunnel; traffic continues moving through the joins.
        view=rotation(.36*(1-a),-.26*(1-a),.42*(1-a));zoom=.67+.24*a;dist=2300
        for row in range(4):
            for i in range(7):
                x0=-945+i*270;x1=x0+270;y0=-520+row*260;y1=y0+260
                f=1-smooth((u-.04*(i+row))/ .65)
                q=quad(x0,y0,x1,y1)
                q=transform(q,((i-3)*45*f,(row-1.5)*91*f,(i-3)*105*f+(row-1.5)*145*f),(.19*f*math.sin(i+row),.22*f*math.cos(i-row),.10*f*math.sin(i+row)))
                plate(faces,q,rect(x0+960,y0+540,x1+960,y1+540),int(f*min(21,(i+row)*2)),1-.17*f*((i+row)%3),25*f,sides=f>.03)
    return faces,view,dist,zoom,center
def grade(frame):
    # Restrained neutral / warm highlights, cool shadow, preserve photographic grain.
    f=frame.astype(np.float32)/255
    l=cv2.cvtColor(f,cv2.COLOR_BGR2GRAY)[...,None]
    f=f*.64+l*.36
    f=np.clip((f-.055)*1.08,0,1)
    f=f*np.array([.98,.99,1.025],np.float32)
    return np.clip(f*255,0,255).astype(np.uint8)
def composite(dst,src,uv,xy,light):
    # ROI-only perspective transforms, z-ordered opaque faces, antialiased cuts.
    if not np.isfinite(xy).all() or abs(cv2.contourArea(xy))<6:return
    x0=max(0,int(np.floor(xy[:,0].min()))-2);x1=min(W,int(np.ceil(xy[:,0].max()))+3)
    y0=max(0,int(np.floor(xy[:,1].min()))-2);y1=min(H,int(np.ceil(xy[:,1].max()))+3)
    if x1<=x0 or y1<=y0:return
    # cropping input makes projective warp cheaper
    sx0=max(0,int(uv[:,0].min())-2);sx1=min(src.shape[1],int(uv[:,0].max())+3)
    sy0=max(0,int(uv[:,1].min())-2);sy1=min(src.shape[0],int(uv[:,1].max())+3)
    if sx1<=sx0+1 or sy1<=sy0+1:return
    target=xy-np.float32([x0,y0]);source=uv-np.float32([sx0,sy0]);m=cv2.getPerspectiveTransform(source.astype(np.float32),target.astype(np.float32))
    tile=cv2.warpPerspective(src[sy0:sy1,sx0:sx1],m,(x1-x0,y1-y0),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    mask=np.zeros(tile.shape[:2],np.uint8);cv2.fillConvexPoly(mask,np.round(target*16).astype(np.int32),255,cv2.LINE_AA,shift=4)
    if light!=1:tile=cv2.convertScaleAbs(tile,alpha=light)
    roi=dst[y0:y1,x0:x1];cv2.copyTo(tile,mask,roi)
def render_frame(shot,t,history):
    faces,view,dist,zoom,center=make_faces(shot,t)
    dst=np.zeros((H,W,3),np.uint8)
    sortable=[]
    for q,uv,delay,light in faces:
        xy,z=project(q,view,dist,zoom,center)
        sortable.append((z,xy,uv,delay,light))
    for _,xy,uv,delay,light in sorted(sortable,key=lambda f:f[0],reverse=True):
        composite(dst,history[max(0,len(history)-1-delay)],uv,xy,light)
    # Minimal optical vignette, opening/closing exposure, no graphic decoration.
    alpha=1
    if shot==0:alpha=smooth(t/1.4)
    if shot==5:alpha*=1-smooth((t-11.6)/2.4)
    if alpha<1:dst=cv2.convertScaleAbs(dst,alpha=float(alpha))
    return dst
def encode(shot,work,test=False):
    source=normalize(shot,work);cap=cv2.VideoCapture(str(source));hist=collections.deque(maxlen=24)
    out=work/f'shot-{shot}.mp4';n=FPS*SHOT
    proc=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','18','-maxrate','7M','-bufsize','14M','-pix_fmt','yuv420p','-threads','2',str(out)],stdin=subprocess.PIPE)
    try:
        for i in range(n):
            ok,frame=cap.read()
            if ok:hist.append(grade(frame))
            elif not hist:raise RuntimeError('No decodable frames for '+SRC[shot]['id'])
            elif i<n-8:raise RuntimeError('Source ended too early: '+SRC[shot]['id']+' at '+str(i))
            else:hist.append(hist[-1])
            frame=render_frame(shot,i/FPS,hist)
            if i in (96,216,288):cv2.imwrite(str(work/f'still-{shot}-{i}.jpg'),frame,[cv2.IMWRITE_JPEG_QUALITY,94])
            proc.stdin.write(frame.tobytes())
            if i%48==0: print('shot',shot,'frame',i,'of',n,flush=True)
    finally:
        cap.release();proc.stdin.close()
        code=proc.wait()
        if code:raise RuntimeError('Encoder exit '+str(code))
def selftest():
    global W,H
    W,H=1920,1080
    f=np.zeros((1080,1920,3),np.uint8)
    for k in range(0,1920,100):f[:,k:k+45]=[90,120,180]
    for k in range(0,1080,80):f[k:k+10]=[180,180,180]
    for i in range(6):
        for t in (2,7,12):
            im=render_frame(i,t,[f]*24)
            assert im.shape==(1080,1920,3) and im.max()>0,(i,t)
    print('18 compositor smoke tests passed; synthetic test pattern never appears in published film.')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        work=pathlib.Path('grade-parts');work.mkdir(exist_ok=True);encode(a.shot,work)
