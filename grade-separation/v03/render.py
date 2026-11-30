"""Photographic spatial montage. Every visible top/edge surface uses a moving
camera plate; no procedural cars, buildings, graphic fills or reference frames.
Each authored sequence has its own topology, crop, optical scale and movement."""
import argparse, json, math, pathlib, subprocess, collections, re, sys
from urllib.parse import urlparse
import numpy as np
import cv2
HERE=pathlib.Path(__file__).resolve().parent
EDIT=json.loads((HERE/'edit.json').read_text())
SOURCES={s['id']:s for s in EDIT['sources']}; SHOTS=EDIT['shots']
FPS=24; W,H=1920,1080; PI=np.pi; TAU=2*PI
cv2.setNumThreads(2)
def smooth(x):
    x=np.clip(x,0,1);return x*x*(3-2*x)
def mix(a,b,t):return a+(b-a)*t
def run(cmd):subprocess.run([str(c) for c in cmd],check=True)
def R(x=0,y=0,z=0):
    sx,cx=np.sin(x),np.cos(x);sy,cy=np.sin(y),np.cos(y);sz,cz=np.sin(z),np.cos(z)
    return np.array([[cz,-sz,0],[sz,cz,0],[0,0,1]])@np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]])@np.array([[1,0,0],[0,cx,-sx],[0,sx,cx]])
def rect(x,y,w,h):return np.float32([[x,y],[x+w,y],[x+w,y+h],[x,y+h]])
def point(x,y,z=0):return np.array([x,y,z],float)
def xyz(p,z=0):return np.c_[p,np.broadcast_to(z,(len(p),))]
def pose(q,rot=(0,0,0),offset=(0,0,0),pivot=(0,0,0)):return (q-pivot)@R(*rot).T+pivot+offset
def grade(f,night=False):
    # Neutral concrete, warm highlights, preserve individual vehicle colours.
    lab=cv2.cvtColor(f,cv2.COLOR_BGR2LAB)
    l,a,b=cv2.split(lab)
    l=np.clip((l.astype(np.float32)-(8 if night else 11))*(1.08 if night else .99),0,255).astype(np.uint8)
    a=cv2.addWeighted(a,.74,a*0+128,.26,0);b=cv2.addWeighted(b,.63,b*0+128,.37,0)
    return cv2.cvtColor(cv2.merge((l,a,b)),cv2.COLOR_LAB2BGR)
def normalize(key,length,work):
    s=SOURCES[key];raw=work/(key+'-original.mp4');out=work/(key+'.mp4')
    if not raw.exists():
        urls=[s['url']]+([s['download']] if 'download' in s and s['download']!=s['url'] else [])
        for url in urls:
            try:
                run(['curl','--fail','--location','--retry','3','--retry-all-errors','--connect-timeout','20','--max-time','300','-A','Mozilla/5.0','-o',raw,url])
                run(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',raw]);break
            except subprocess.CalledProcessError:
                raw.unlink(missing_ok=True)
        else:raise RuntimeError('No source download succeeded: '+key)
    duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',str(raw)]))
    start=min(s.get('start',0),max(0,duration-2));speed=min(s.get('speed',1),max(.25,(duration-start-.25)/(length+1)))
    if duration-start<1:raise RuntimeError('Too little source motion: '+key)
    # No frozen ending; retime source to exact required duration.
    run(['ffmpeg','-v','error','-y','-ss',start,'-i',raw,'-t',length+.25,'-an','-vf',f'crop=min(iw\,ih*16/9):min(ih\,iw*9/16),scale=1920:1080:flags=lanczos,setpts=PTS/{speed},fps=24','-c:v','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-threads','2',out])
    return out
class Set:
    def __init__(self):self.faces=[]
    def face(self,q,uv,src='a',delay=0,shade=1):
        self.faces.append((np.array(q,float),np.array(uv,np.float32),src,int(delay),shade))
    def solid(self,q,uv,src='a',delay=0,depth=35,shade=1,edges=(0,1,2,3)):
        q=np.array(q);uv=np.array(uv);self.face(q,uv,src,delay,shade)
        # True edge surfaces derive from the source texture along their seam.
        back=q+np.array([0,0,depth])
        for i in edges:
            j=(i+1)%4;k=(j+1)%4;h=(i-1)%4
            u=np.array([uv[i],uv[j],mix(uv[j],uv[k],.085),mix(uv[i],uv[h],.085)])
            self.face([q[i],q[j],back[j],back[i]],u,src,delay,shade*.52)
    def ribbon(self,curve,uvfn,width,src='a',delay=0,n=20,depth=30,shade=1):
        # Connected road mesh: strip boundaries share exact vertices. The
        # traffic bends with the road, rather than each strip moving independently.
        left=[];right=[];ul=[];ur=[]
        for i in range(n+1):
            u=i/n;c=np.array(curve(u));d=np.array(curve(min(1,u+.001)))-np.array(curve(max(0,u-.001)));d=d/max(1e-7,np.linalg.norm(d[:2]));normal=np.array([-d[1],d[0],0]);w=width(u) if callable(width) else width
            left.append(c-normal*w/2);right.append(c+normal*w/2);ul.append(uvfn(u,-1));ur.append(uvfn(u,1))
        for i in range(n):
            q=[left[i],left[i+1],right[i+1],right[i]]
            uv=[ul[i],ul[i+1],ur[i+1],ur[i]]
            self.solid(q,uv,src,delay,depth,shade,edges=(0,2)+((3,) if i==0 else ())+((1,) if i==n-1 else ()))
    def ring(self,center,rad,width,uvcenter,uvrad,uvwidth,src='a',phase=0,sweep=TAU,twist=0,depth=35,n=28,delay=0):
        # Annular mesh. Preserve curvature and moving source pixels around
        # the opening; the interior is actual negative space.
        x,y,z=center;ux,uy=uvcenter
        def curve(u):
            a=phase+sweep*u
            return point(x+rad*np.cos(a),y+rad*np.sin(a),z+twist*(u-.5))
        def uv(u,side):
            a=phase+sweep*u;rr=uvrad-side*uvwidth/2
            return np.array([ux+rr*np.cos(a),uy+rr*np.sin(a)])
        self.ribbon(curve,uv,width,src,delay,n,depth)
def camera(x,y,z,zoom,dist=1850,center=(0,0)):
    return R(x,y,z),zoom,dist,center
def scene(mode,u):
    e=smooth(u);s=Set()
    if mode=='aperture':
        # The actual street appears as a circular opening; the camera draws
        # back to reveal offset layers and three independent road approaches.
        for i in range(7):
            k=i/6;r=325+32*i;phase=-.25+.15*i*e
            s.ring((28*i*e,-12*i*e,100*i-130),r,146,(960,540),min(380,r*.77),112,'a',phase,TAU-.18*e,52*e,n=28,delay=i*2,depth=35)
        for j in range(3):
            ang=j*TAU/3+.3
            def curve(v,ang=ang):return point((345+690*v)*np.cos(ang+.23*v*e),(345+690*v)*np.sin(ang+.23*v*e),-45+240*v*v*e)
            def uv(v,side):return np.array([160+v*1550,540+side*88])
            s.ribbon(curve,uv,170,'b',j*3,n=13,depth=43)
        c=camera(.12+.40*e,-.19*e,.04-.30*e,.72+.16*(1-e))
    elif mode=='confluence':
        # Four roads form a changing junction, each continuous across its
        # own curved surface, with long, uninterrupted vehicle movement.
        for j in range(4):
            ang=j*PI/2+.12;offset=point(0,0,(j-1.5)*80)
            for k in range(3):
                def curve(v,ang=ang,k=k):
                    r=(v-.5)*1780;a=ang+.42*e*np.sin(PI*v)
                    return point(r*np.cos(a)-np.sin(a)*(k-1)*32,r*np.sin(a)+np.cos(a)*(k-1)*32,offset[2]+k*65+240*np.sin(PI*v)*e)
                def uv(v,side,j=j):
                    return np.array([180+v*1560,540+(j%2-.5)*110+side*75]) if j%2==0 else np.array([960+side*80,90+v*900])
                s.ribbon(curve,uv,165,'a' if j<3 else 'b',k*5,n=19,depth=29,shade=1-k*.09)
        c=camera(.48-.14*e,.21+.35*e,-.18+.61*e,.79)
    elif mode=='rail':
        # A single long train travels through an impossible elevated
        # sequence of rails; use restrained bends, large-scale movement.
        for i in range(6):
            def curve(v,i=i):
                return point((v-.5)*1900, (i-2.5)*107+175*np.sin(v*PI)*e*(i%2*2-1),i*88+140*np.sin(v*TAU)*e)
            def uv(v,side,i=i):return np.array([120+1680*v,270+i*91+side*43])
            s.ribbon(curve,uv,102,'a',i*3,n=18,depth=28)
        c=camera(.44+.13*e,-.18+.45*e,.18+.48*e,.9)
    elif mode=='port':
        # Cargo blocks acquire actual sidewall depth. Unequal modules
        # compress into a dense industrial volume, not a flat grid.
        for row in range(5):
            for j in range(9):
                x=(j-4)*165;y=(row-2)*144;w=150 if j%3 else 142;h=112
                z=90*np.sin(j*.76+row*1.2)+240*smooth(u-(j+row)*.022)*np.cos(j*.44)
                uv=rect(160+j*174,160+row*145,w,h);q=xyz(rect(x-w/2,y-h/2,w,h),z)
                q=pose(q,(.10*np.sin(row)*e,.05*np.cos(j)*e,(j-4)*.019*e),(18*(j-4)*e,-22*(row-2)*e,0),q.mean(axis=0))
                s.solid(q,uv,'a',min(18,(row+j)*2),depth=85+45*(j%3))
        for j in range(4):
            q=xyz(rect(-830+j*440,-460,385,860),450+j*65);s.solid(q,rect(100+j*450,110,365,850),'b',j*3,depth=65,shade=.7)
        c=camera(.47+.25*e,-.22+.48*e,-.38+.50*e,.94)
    elif mode=='crossing':
        # Large open central crossing, secondary moving side streets.
        # A quiet scale change brings real pedestrians close to the frame.
        for j in range(4):
            a=j*PI/2
            q=xyz(rect(-235,-760,470,460),-35+40*j*e)
            q=pose(q,(.06*e,.08*e*np.sin(a),a+.17*e),point(0,0,0))
            uv=rect(645,100+j%2*230,630,430)
            s.solid(q,uv,'a' if j%2==0 else 'b',j*4,depth=46)
        for k in range(5):
            q=xyz(rect(-200,-200,400,400),k*140);q=pose(q,(0,0,k*.10*e),point(k*9,k*12,0))
            # A hole is cut through the centre by four contiguous bands.
            for a,b,w,h in [(-200,-200,400,80),(-200,120,400,80),(-200,-120,80,240),(120,-120,80,240)]:
                q=xyz(rect(a,b,w,h),k*140);q=pose(q,(0,0,k*.10*e),(k*9,k*12,0))
                s.solid(q,rect(a+960,b+540,w,h),'a',k*3,depth=35)
        c=camera(.12+.17*e,-.1,.12+.32*e,.84+.27*e)
    elif mode=='flyover':
        # Three long intertwined, continuous surfaces. A close underpass
        # cut changes the composition without resetting the road geometry.
        for j in range(5):
            ang=j*.54-.6
            def curve(v,j=j,ang=ang):
                x=(v-.5)*1920;y=320*np.sin((v-.5)*PI*1.4+j*.61)
                return pose(np.array([point(x,y,(j-2)*132+170*np.sin(v*PI)*e)]),(0,0,ang+.3*e),point(0,0,0))[0]
            def uv(v,side,j=j):return np.array([100+v*1720,350+(j%3)*165+side*69])
            s.ribbon(curve,uv,185,'a' if j%2==0 else 'b',j*3,n=24,depth=54)
        c=camera(.72-.43*e,.22+.23*e,-.48+.78*e,.83+.30*e)
    elif mode=='shaft':
        # Reproject photographed facades onto perpendicular walls, not
        # merely a stack of rectangles. Continuous architecture recedes
        # through a central shaft with independent moving floors.
        for i in range(9):
            d=i*180-550*e;rad=390+22*i
            for j in range(4):
                angle=j*PI/2+.04*i*e
                # horizontal roof ledge and vertical inner wall share the edge
                q=np.array([point(-rad,-rad,d),point(rad,-rad,d),point(rad,-rad-128,d),point(-rad,-rad-128,d)])
                wall=np.array([point(-rad,-rad,d),point(rad,-rad,d),point(rad,-rad,d+180),point(-rad,-rad,d+180)])
                uv=rect(170+j%2*460,140+i%3*210,1200,155)
                s.face(pose(wall,(0,0,angle)),rect(125,120+i%3*205,1670,180),'a',i*2,.84-i*.035)
                s.solid(pose(q,(0,0,angle)),uv,'b' if j==2 else 'a',i*2,depth=24,shade=.88-i*.035)
        c=camera(.08+.09*np.sin(u*PI),-.06+.13*e,.20-.73*e,.85+1.18*e,1750)
    elif mode=='fold':
        # Stepped architectural terraces unfold into one asymmetric
        # articulated mass. Wide slabs alternate with photographed walls.
        for k in range(11):
            x=-720+k*130;w=255 if k%3==0 else 130;y=-390+(k%4)*90;h=610-(k%3)*85
            q=xyz(rect(x,y,w,h),k*75)
            q=pose(q,(.19*np.sin(k*.4)*e,.47*np.sin(k*.83)*e,.06*(k-5)*e),point((k-5)*20*e,0,0),q.mean(axis=0))
            s.solid(q,rect(100+k*130,90+(k%3)*80,w,h),'a',k*2,depth=120,shade=.95)
        for j in range(3):
            q=xyz(rect(-700,-320+j*220,1400,175),-150+j*150);q=pose(q,(.18*e,.13*e,-.53+.12*j))
            s.solid(q,rect(150,100+j*300,1620,175),'b',j*4,depth=45,shade=.83)
        c=camera(.37+.32*e,-.35+.24*e,.32-.82*e,.90)
    elif mode=='night':
        # The nocturnal interlude is restrained: lights move through a
        # gently rotating broken annulus; no arbitrary particles or glow.
        for i in range(6):
            r=190+i*87
            s.ring((0,0,i*70),r,95,(960,540),min(400,165+i*46),80,'a',i*.24+e*.50,TAU-.8,90*e,depth=15,n=24,delay=i*3)
        c=camera(.11+.33*e,.05,.12-.52*e,.91)
    elif mode=='counterflow':
        # Two transport systems cross as different scales of the same
        # structure. The close road moves in opposition to railway above.
        for j in range(4):
            def curve(v,j=j):return point((v-.5)*2000,(j-1.5)*155+250*np.sin(PI*v)*e,j*90-120)
            def uv(v,side,j=j):return np.array([100+v*1720,200+j*205+side*72])
            s.ribbon(curve,uv,180,'a',j*4,n=22,depth=45)
        for j in range(3):
            def curve(v,j=j):return point((j-1)*150+170*np.sin(v*PI), (v-.5)*1800,220+j*90-350*np.sin(v*PI)*e)
            def uv(v,side,j=j):return np.array([960+(j-1)*130+side*57,70+940*v])
            s.ribbon(curve,uv,135,'b',j*5,n=16,depth=32)
        c=camera(.56-.27*e,-.21+.63*e,.13+.67*e,.86)
    elif mode=='transfer':
        # A city section opens along a central axis. Photograph-mapped
        # vertical walls rise above the street, preserving motion below.
        for j in range(2):
            sign=j*2-1
            for k in range(5):
                x=sign*(295+145*k);y=-490+k*42;z=k*70
                q=xyz(rect(x-105,y,210,880),z)
                q=pose(q,(0,sign*.21*e,sign*.035*k*e),point(sign*110*e,0,0),q.mean(axis=0))
                s.solid(q,rect(200+j*870+k*95,70,200,900),'b',k*3,depth=145,shade=.96)
        for j in range(3):
            def curve(v,j=j):return point((j-1)*142+140*np.sin(v*PI)*e,(v-.5)*1750,-120+j*65)
            def uv(v,side,j=j):return np.array([960+(j-1)*130+side*63,70+940*v])
            s.ribbon(curve,uv,145,'a',j*4,n=22,depth=42)
        c=camera(.38+.26*e,-.28+.18*e,-.41+.28*e,.88+.18*e)
    else:
        # Final closure: daylight structure becomes a compact ring of
        # light; no title card or graphic ending.
        for i in range(7):
            r=395-i*38
            s.ring((0,0,i*100),r,125,(960,540),min(400,r*.9),110,'a' if i<4 else 'b',.23*i*(1-e),TAU-.22*(1-e),80*(1-e),depth=34,n=28,delay=i*2)
        c=camera(.38*(1-e),-.24*(1-e),.51*(1-e),.92-.44*e)
    return s,c
def project(q,c):
    view,zoom,dist,center=c;p=q@view.T
    d=np.maximum(260,dist+p[:,2]);xy=p[:,:2]*(dist/d[:,None])*zoom+np.array([W/2+center[0],H/2+center[1]])
    return xy.astype(np.float32),p[:,2].mean(),p
def composite(dst,src,uv,xy,shade):
    if not np.isfinite(xy).all() or abs(cv2.contourArea(xy))<1.5:return
    x0=max(0,int(np.floor(xy[:,0].min()))-1);x1=min(W,int(np.ceil(xy[:,0].max()))+2)
    y0=max(0,int(np.floor(xy[:,1].min()))-1);y1=min(H,int(np.ceil(xy[:,1].max()))+2)
    if x1<=x0 or y1<=y0:return
    # Clip source only to bounding ROI; clamp invalid edge samples.
    sx0=max(0,min(1917,int(uv[:,0].min())-2));sx1=max(sx0+2,min(1920,int(uv[:,0].max())+3))
    sy0=max(0,min(1077,int(uv[:,1].min())-2));sy1=max(sy0+2,min(1080,int(uv[:,1].max())+3))
    target=xy-np.float32([x0,y0]);source=uv-np.float32([sx0,sy0])
    mat=cv2.getPerspectiveTransform(source,target)
    if not np.isfinite(mat).all():return
    tile=cv2.warpPerspective(src[sy0:sy1,sx0:sx1],mat,(x1-x0,y1-y0),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    mask=np.zeros(tile.shape[:2],np.uint8);cv2.fillConvexPoly(mask,np.round(target*16).astype(np.int32),255,cv2.LINE_AA,shift=4)
    if abs(shade-1)>.02:tile=cv2.convertScaleAbs(tile,alpha=shade)
    cv2.copyTo(tile,mask,dst[y0:y1,x0:x1])
def frame(shot,t,hist):
    u=t/shot['length'];s,c=scene(shot['mode'],u);dst=np.zeros((H,W,3),np.uint8)
    ordered=[]
    for q,uv,src,delay,shade in s.faces:
        xy,z,p=project(q,c)
        # Directional falloff on textured surfaces. No fake solid colour.
        n=np.cross(p[1]-p[0],p[2]-p[0]);nn=np.linalg.norm(n)
        lighting=.70+.30*abs(np.dot(n/nn,np.array([-.25,-.40,.882]))) if nn>1e-6 else .8
        ordered.append((z,xy,uv,src,delay,shade*lighting))
    for z,xy,uv,src,delay,shade in sorted(ordered,key=lambda f:f[0],reverse=True):
        h=hist.get(src,hist['a']);composite(dst,h[max(0,len(h)-1-delay)],uv,xy,shade)
    f=smooth(t/1.6) if shot['mode']=='aperture' else 1
    if shot['mode']=='residual':f*=1-smooth((u-.73)/.27)
    if f<1:dst=cv2.convertScaleAbs(dst,alpha=float(f))
    return dst
def encode(i,work):
    shot=SHOTS[i];cap={};hist={}
    for label in ('a','b'):
        if label in shot:
            cap[label]=cv2.VideoCapture(str(normalize(shot[label],shot['length'],work)));hist[label]=collections.deque(maxlen=20)
    proc=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','19','-maxrate','6M','-bufsize','12M','-pix_fmt','yuv420p','-threads','2',str(work/f'shot-{i:02d}.mp4')],stdin=subprocess.PIPE)
    try:
        n=FPS*shot['length']
        for j in range(n):
            for label,v in cap.items():
                ok,f=v.read()
                if not ok:
                    if not hist[label] or j<n-5:raise RuntimeError('Source exhausted: '+shot[label])
                    hist[label].append(hist[label][-1])
                else:hist[label].append(grade(f,shot['mode']=='night'))
            out=frame(shot,j/FPS,hist)
            if j in [int(n*.30),int(n*.57),int(n*.80)]:cv2.imwrite(str(work/f'still-{i:02d}-{j:03d}.jpg'),out,[cv2.IMWRITE_JPEG_QUALITY,94])
            proc.stdin.write(out.tobytes())
            if j%48==0:print(i,shot['mode'],j,'/',n,flush=True)
    finally:
        for v in cap.values():v.release()
        proc.stdin.close();code=proc.wait()
        if code:raise RuntimeError('encode failed: '+str(code))
def selftest():
    f=np.zeros((1080,1920,3),np.uint8);f[:]=[70,105,155];f[::30,:]=[220,220,220];f[:,::41]=[120,120,120]
    for shot in SHOTS:
        for u in [.24,.55,.82]:
            im=frame(shot,shot['length']*u,{'a':[f]*20,'b':[f]*20})
            assert im.shape==(1080,1920,3) and np.count_nonzero(im)>10000,shot['mode']
    print('36 geometry and compositor tests passed (test textures not in film).')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        w=pathlib.Path('grade-v03-parts');w.mkdir(exist_ok=True);encode(a.shot,w)
