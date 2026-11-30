"""GRADE SEPARATION v.04 — photographic montage.
No perspective projection, extruded geometry, warped roads, mesh, synthetic
buildings or generated vehicles. Source pixels are composited exclusively via
2-D similarity transforms (uniform scale, roll, translation) and alpha mattes.
Motion masks are estimated from registered live-action frames. A scene-specific
edit is authored at 120 BPM; black is deliberate negative space, not fake depth.
"""
import argparse, collections, json, math, pathlib, subprocess
import cv2
import numpy as np
ROOT=pathlib.Path(__file__).resolve().parent
EDIT=json.loads((ROOT/'edit.json').read_text())
SHOTS=EDIT['shots']; SOURCES={x['id']:x for x in EDIT['sources']}
W,H=1920,1080; FPS=24; PI=np.pi
cv2.setNumThreads(2)
def clamp(x):return np.clip(x,0,1)
def ease(x):
    x=clamp(x);return x*x*(3-2*x)
def mix(a,b,u):return a+(b-a)*u
def run(args):subprocess.run([str(a) for a in args],check=True)
def prepare(key,length,variant,work):
    s=SOURCES[key];raw=work/(key+'-raw.mp4');out=work/(f'{key}-{variant}-{length}.mp4')
    if out.exists():return out
    if not raw.exists():
        urls=list(dict.fromkeys([s['url'],s.get('download',s['url'])]))
        for url in urls:
            try:
                run(['curl','--fail','--location','--retry','3','--retry-all-errors','--connect-timeout','20','--max-time','300','-A','Mozilla/5.0','-o',raw,url])
                run(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',raw]);break
            except subprocess.CalledProcessError:raw.unlink(missing_ok=True)
        else:raise RuntimeError('No real footage downloaded: '+key)
    dur=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',str(raw)]))
    available=max(0,dur-(length+.4)*s.get('speed',1)-.35)
    start=min(available,max(0,s.get('start',0)+(variant%5)*.95))
    speed=min(s.get('speed',1),(dur-start-.2)/(length+.4))
    if speed<.2:raise RuntimeError('Source too short '+key)
    # Crop to the canvas aspect ratio, then scale uniformly. No anisotropic
    # resampling of roads, people, buildings or vehicles.
    vf=f'crop=min(iw\,ih*16/9):min(ih\,iw*9/16),scale=1920:1080:flags=lanczos,setpts=PTS/{speed},fps=24'
    run(['ffmpeg','-v','error','-y','-ss',start,'-i',raw,'-t',length+.25,'-an','-vf',vf,'-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-threads','2',out])
    return out
# Subtle luminance curve, controlled colour, no crushing of textured shadows.
def lut(night=False):
    x=np.arange(256)/255.
    y=np.interp(x,[0,.06,.21,.5,.82,1],[0,.055,.205,.505,.865,1] if not night else [0,.045,.19,.52,.89,1])
    return (y*255).astype(np.uint8)
LUT=[lut(),lut(True)]
def grade(f,night=False):
    v=cv2.cvtColor(f,cv2.COLOR_BGR2YCrCb);l,cr,cb=cv2.split(v)
    l=cv2.LUT(l,LUT[bool(night)])
    cr=cv2.addWeighted(cr,.84,cr*0+128,.16,0);cb=cv2.addWeighted(cb,.86,cb*0+128,.14,0)
    return cv2.cvtColor(cv2.merge((l,cr,cb)),cv2.COLOR_YCrCb2BGR)
def blank():return np.zeros((H,W),np.uint8)
def px(coords):return np.round(np.array(coords,float)*[W,H]).astype(np.int32)
def poly(coords):
    m=blank();cv2.fillPoly(m,[px(coords)],255,cv2.LINE_AA);return m
def union(*m):return np.maximum.reduce(m)
def subtract(a,b):return cv2.subtract(a,b)
def aperture(cx,cy,rx,ry,angle=0):
    m=blank();cv2.ellipse(m,(int(cx*W),int(cy*H)),(max(1,int(rx*W)),max(1,int(ry*H))),angle,0,360,255,-1,cv2.LINE_AA);return m
def band(x0,y0,x1,y1):
    return poly([(x0,y0),(x1,y0),(x1,y1),(x0,y1)])
def line(points,width):
    m=blank();cv2.polylines(m,[px(points)],False,255,max(1,int(width*H)),cv2.LINE_AA);return m
def cross():
    # Intersection plate photographed from directly overhead: keep the
    # junction and approaches connected, no separate twisted image strips.
    return union(poly([(.43,0),(.59,0),(.63,1),(.43,1)]),
                 poly([(0,.35),(1,.34),(1,.64),(0,.63)]))
def annular(r=.37,w=.15,cx=.5,cy=.5):
    # Circular image aperture, not a road distorted into a circle.
    return subtract(aperture(cx,cy,r*H/W,r),aperture(cx,cy,max(.01,r-w)*H/W,max(.01,r-w)))
def edge_matte():
    return union(poly([(0,0),(.30,0),(.35,.33),(.18,.66),(0,.78)]),
                 poly([(.70,0),(1,0),(1,.78),(.82,.66),(.65,.33)]),
                 poly([(0,.78),(.18,.66),(.82,.66),(1,.78),(1,1),(0,1)]))
# Cache static mattes; masks retain recorded perspective, never deform the image.
FULL=np.full((H,W),255,np.uint8)
CROSS=cross()
EDGES=edge_matte()
RAIL=poly([(0,.24),(.28,.30),(.70,.49),(1,.58),(1,.84),(.68,.73),(.24,.53),(0,.48)])
PORT=poly([(.05,.21),(.78,.05),(.95,.29),(.93,.80),(.27,.95),(.05,.72)])
def affine(scale,roll,center,anchor):
    a=cv2.getRotationMatrix2D((anchor[0]*W,anchor[1]*H),roll,scale)
    a[:,2]+=[(center[0]-anchor[0])*W,(center[1]-anchor[1])*H]
    return a
def put(dst,src,mask=FULL,scale=1,roll=0,center=(.5,.5),anchor=(.5,.5),opacity=1):
    # Premultiplied alpha prevents bright halos and black interpolation seams.
    M=affine(scale,roll,center,anchor)
    m=cv2.warpAffine(mask,M,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
    if opacity<1:m=np.uint8(m.astype(np.float32)*max(0,opacity))
    if not m.any():return
    x,y,w,h=cv2.boundingRect(m)
    M[:,2]-=[x,y]
    fg=cv2.warpAffine(src,M,(w,h),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
    roi=dst[y:y+h,x:x+w]
    a=m[y:y+h,x:x+w]
    # Fast opaque copy, antialiased only at actual mask boundaries.
    cv2.copyTo(fg,(a==255).astype(np.uint8),roi)
    partial=(a>0)&(a<255)
    if partial.any():
        k=a[partial,None].astype(np.uint16);roi[partial]=((fg[partial].astype(np.uint16)*k+roi[partial].astype(np.uint16)*(255-k)+127)//255).astype(np.uint8)
def history(h,key,delay=0):
    q=h.get(key,h['a']);return q[max(0,len(q)-1-int(delay))]
def moving_matte(cur,old):
    """Motion segmentation after global camera registration, not raw pixel
    differencing. Keep only compact moving components, discard broad camera
    changes. Never synthesize a person or vehicle if segmentation fails."""
    size=(480,270)
    a=cv2.cvtColor(cv2.resize(old,size,interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
    b=cv2.cvtColor(cv2.resize(cur,size,interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
    p=cv2.goodFeaturesToTrack(a,450,.015,7)
    if p is None or len(p)<10:return blank()
    q,st,_=cv2.calcOpticalFlowPyrLK(a,b,p,None,winSize=(21,21),maxLevel=3)
    if q is None or st is None:return blank()
    ok=st.ravel()==1
    if ok.sum()<10:return blank()
    M,inliers=cv2.estimateAffinePartial2D(p[ok],q[ok],method=cv2.RANSAC,ransacReprojThreshold=2.0)
    if M is None or inliers is None or inliers.sum()<8:return blank()
    wa=cv2.warpAffine(a,M,size,borderMode=cv2.BORDER_REFLECT101)
    diff=cv2.absdiff(cv2.GaussianBlur(b,(3,3),0),cv2.GaussianBlur(wa,(3,3),0))
    _,m=cv2.threshold(diff,max(13,float(np.percentile(diff,90))),255,cv2.THRESH_BINARY)
    m[:5]=m[-5:]=0;m[:,:5]=m[:,-5:]=0
    m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((2,2),np.uint8))
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8))
    count,labels,stats,_=cv2.connectedComponentsWithStats(m)
    result=np.zeros_like(m)
    for i in range(1,count):
        x,y,w,h,n=stats[i]
        if 9<=n<=1250 and 3<=w<=70 and 3<=h<=70 and .16<w/h<6 and n/(w*h)>.15:
            result[labels==i]=255
    result=cv2.dilate(result,np.ones((3,3),np.uint8))
    if np.count_nonzero(result)>result.size*.14:return blank()
    return cv2.resize(result,(W,H),interpolation=cv2.INTER_LINEAR)
def frame(shot,t,h):
    mode=shot['mode'];u=clamp(t/shot['length']);e=ease(u);d=np.zeros((H,W,3),np.uint8)
    A=lambda n=0:history(h,'a',n)
    B=lambda n=0:history(h,'b',n)
    # Internal movement is continuous. Some cuts arrive on the half beat,
    # others hold over a whole bar. No full-frame spinning or extruded shapes.
    if mode=='establish':
        # Start close to the real junction. The peripheral city drops out
        # gradually to reveal a continuous photographically intact cross.
        put(d,A(),FULL,scale=1.13-.07*e)
        reveal=ease((u-.34)/.54)
        if reveal>0:
            fg=np.zeros_like(d);put(fg,A(),CROSS,scale=1.06-.16*e,roll=-4*e)
            cv2.addWeighted(d,1-reveal,fg,reveal,0,d)
        d=cv2.convertScaleAbs(d,alpha=float(ease(t/.8)))
    elif mode=='crossing':
        # Crosswalk footage: graphic line rhythm lives in the actual
        # recorded zebra stripes. Asymmetrical crop with moving people.
        put(d,B(),CROSS,.95,-4)
        cut=poly([(.18,.23),(.80,.23),(.89,.51),(.77,.80),(.19,.80),(.08,.49)])
        put(d,A(),cut,1.08+.15*e,0,center=(.49,.50))
        m=moving_matte(A(),A(5))
        if m.any():put(d,A(),m,1.08+.15*e,0,center=(.49,.50))
    elif mode=='islands':
        # Deliberate asymmetry: leave a large void and let the source road
        # run out of frame. Two cuts carry the same recorded direction.
        m1=poly([(.0,.17),(.53,.02),(.80,.23),(.76,.57),(.39,.72),(.0,.57)])
        m2=poly([(.55,.46),(.84,.36),(1,.49),(1,.86),(.73,1),(.55,.79)])
        put(d,A(9),m2,1.08,-7,center=(.57,.49))
        put(d,A(),m1,1.03,-7,center=(.44+.05*e,.50))
    elif mode=='junction':
        # A complete source intersection, not four incompatible road
        # crops. Adjacent arcs enter as different photographs.
        for j in range(3):
            g=ease((u-.10*j)/.65);m=annular(.40-.075*j,.065)
            put(d,B(6*j),m,1.35,0,center=(.50+(j-1)*.21*g,.50+(1-j)*.15*g))
        put(d,A(),CROSS,.89+.14*e,-5+8*e)
        # Keep an actual photographed vehicle field intact through the cut.
        if u>.72:put(d,A(),FULL,1.02+.12*e,opacity=float(ease((u-.72)/.28)))
    elif mode=='rail':
        # Close, nearly full-bleed photographic cut; no spinning miniature.
        m=union(RAIL,poly([(.00,.36),(.36,.41),(.85,.61),(1,.64),(1,.98),(.0,.70)]))
        put(d,A(),m,1.22+.09*e,-10,center=(.50,.43+.05*e))
        put(d,A(7),poly([(0,.04),(.40,.13),(.70,.34),(.24,.22),(0,.18)]),1.1,-10,center=(.51,.47))
    elif mode=='transfer':
        # Cut by material and direction: rails give way to containers at
        # the same diagonal. No extrusion, no panel thickness.
        q=ease((u-.12)/.76)
        put(d,B(),FULL,1.12,-7)
        boundary=mix(-.4,1.25,q);mask=poly([(0,0),(boundary,0),(boundary+.28,1),(0,1)])
        put(d,A(),mask,1.12,-7)
    elif mode=='port':
        # Container footage fills most of the frame. Temporal offsets are
        # aligned to the existing rectangular cargo groups, not fake cubes.
        put(d,A(),PORT,1.21-.13*e,-4)
        for j in range(4):
            q=ease((u-j*.08)/.65);m=band(.19+j*.155,.24,.32+j*.155,.78)
            put(d,A(4+j*3),m,1.09,-4,center=(.5+(j-1.5)*.019*q,.5-.038*q))
    elif mode=='match':
        # A real motorway view establishes scale before a same-direction
        # match cut to an overhead interchange within a diagonal matte.
        put(d,A(),FULL,1.07)
        q=ease((u-.28)/.50);p=mix(-.35,1.1,q)
        put(d,B(),poly([(0,0),(p,0),(p+.32,1),(0,1)]),1.1,0)
    elif mode=='orbit':
        # A large photographic opening with an independent street visible
        # inside it. Ring is a mask, not a texture bent round a tube.
        put(d,A(),FULL,1.10)
        m=aperture(.50,.50,.35*H/W,.35)
        put(d,B(),m,1.18+.1*e,0)
        outer=subtract(FULL,aperture(.5,.5,.46*H/W,.46))
        black=np.zeros_like(d);put(d,black,outer,1,opacity=float(ease((u-.2)/.7)*.94))
        if u>.52:put(d,A(10),annular(.46,.052),1.0,0,opacity=float(ease((u-.52)/.18)))
    elif mode=='people':
        # Close up; allow humans to remain recognisable. Use camera-
        # registered motion masks only to echo actual moving pedestrians,
        # not the crosswalk texture or synthetic characters.
        put(d,A(),FULL,1.15+.18*e,0)
        m=moving_matte(A(),A(6))
        if m.any() and u>.16:
            put(d,A(),m,1.15+.18*e,center=(.50+.035*math.sin(PI*e),.50),opacity=.86)
        if u>.64:
            q=ease((u-.64)/.36)
            put(d,B(),poly([(0,0),(q*.8,0),(q*1.1,1),(0,1)]),1.06,0)
    elif mode=='courtyard':
        # Original photographic architectural perspective. Cut away only
        # the peripheral parts; zoom to the existing central void.
        put(d,A(),FULL,1.08+.19*e)
        m=poly([(.34,.26),(.64,.24),(.70,.55),(.63,.76),(.33,.76),(.27,.50)])
        black=np.zeros_like(d);put(d,black,m,1.08+.19*e,opacity=float(ease((u-.24)/.66)*.93))
    elif mode=='facade':
        # Actual photographed facades and roofs enter as large overlapping
        # sections. Preserve vanishing points; no added side walls.
        put(d,A(),FULL,1.17)
        q=ease((u-.11)/.71)
        m=poly([(.0,.17),(.46,.05),(.52,.83),(.15,1),(0,1)])
        put(d,B(),m,1.21,0,center=(.23+.26*q,.5))
        m2=poly([(.61,.0),(1,.0),(1,.84),(.73,.97),(.58,.62)])
        put(d,A(12),m2,1.22,0,center=(.67-.10*q,.5))
    elif mode=='depth':
        # A real architectural perspective becomes a recursive aperture
        # through a continuous camera push; nested views are actual
        # independently timed photography, with no synthetic side surfaces.
        z=1+.43*e
        for j in range(3):
            scale=z*(.52**j);mask=EDGES if j<2 else FULL
            put(d,A(j*7),mask,scale,0,center=(.5,.49))
        central=aperture(.5,.5,.065,.11)
        put(d,B(),central,z,0,opacity=float(ease((u-.25)/.5)))
    elif mode=='night':
        # Real night footage is a quiet reset. Large-scale light and
        # movement, no fake glow.
        put(d,A(),FULL,1.06+.05*e)
        black=np.zeros_like(d);m=subtract(FULL,line([(0,.73),(.34,.51),(.65,.34),(1,.27)],.72))
        put(d,black,m,1,opacity=.64)
    elif mode=='counter':
        # Night and daylight share a moving diagonal boundary; hold the
        # photographed vehicles at their original scale.
        put(d,A(),FULL,1.13)
        q=ease((u-.12)/.74);p=mix(-.3,1.04,q)
        mask=poly([(0,0),(p,0),(p-.34,1),(0,1)])
        put(d,B(),mask,1.1,-3)
    elif mode=='motion':
        # Extract real moving components after camera stabilization;
        # if tracking fails the original street still provides the image.
        put(d,A(),CROSS,1.22,0)
        m=moving_matte(B(),B(7))
        if m.any():put(d,B(),m,1.04,0,center=(.5,.5))
        put(d,B(4),poly([(.0,.0),(.38,.0),(.31,.29),(0,.52)]),1.03,0)
    elif mode=='converge':
        # Return to the established intersection and architecture. Their
        # silhouettes share the same screen centre, with the central
        # road staying unbroken.
        put(d,B(),EDGES,1.08+.08*e,0)
        put(d,A(),CROSS,1.14-.26*e,-4*(1-e))
        if u>.62:put(d,A(),FULL,1.03,opacity=float(ease((u-.62)/.38)))
    else:
        # One last intact roundabout. Shrink the aperture around the real
        # moving street, then let the image disappear with the score.
        put(d,A(),FULL,1.04)
        r=mix(.93,.12,e)
        mask=aperture(.5,.5,r*H/W,r)
        composite=np.zeros_like(d);put(composite,A(),mask,1.04)
        cv2.addWeighted(d,1-ease(u/.35),composite,ease(u/.35),0,d)
        if u>.45:put(d,B(),aperture(.5,.5,r*H/W*.70,r*.70),1.01,opacity=float(ease((u-.45)/.34)))
        d=cv2.convertScaleAbs(d,alpha=float(1-ease((u-.77)/.23)))
    return d
def encode(i,work):
    shot=SHOTS[i];n=shot['length']*FPS
    caps={};hist={}
    for k in ('a','b'):
        if k in shot:
            caps[k]=cv2.VideoCapture(str(prepare(shot[k],shot['length'],i,work)));hist[k]=collections.deque(maxlen=18)
            if not caps[k].isOpened():raise RuntimeError('Could not decode '+shot[k])
    dest=work/f'shot-{i:02d}.mp4'
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','17','-maxrate','6500k','-bufsize','13000k','-pix_fmt','yuv420p','-threads','2',str(dest)],stdin=subprocess.PIPE)
    try:
        for j in range(n):
            for k,cap in caps.items():
                ok,f=cap.read()
                if not ok:raise RuntimeError(f'Footage exhausted: {shot[k]} at {j}/{n}')
                hist[k].append(grade(f,shot['mode'] in ('night','counter') and k=='a'))
            out=frame(shot,j/FPS,hist)
            if j in [int(n*.25),int(n*.52),int(n*.78)]:
                cv2.imwrite(str(work/f'still-{i:02d}-{j:03d}.jpg'),out,[cv2.IMWRITE_JPEG_QUALITY,94])
            p.stdin.write(out.tobytes())
            if j%48==0:print('shot',i,shot['mode'],j,'/',n,flush=True)
    finally:
        for cap in caps.values():cap.release()
        p.stdin.close();c=p.wait()
        if c:raise RuntimeError('Encoder exit '+str(c))
def selftest():
    # Test source pattern only, never published. Include image motion to
    # exercise the segmentation path and all matte transforms.
    f=np.zeros((H,W,3),np.uint8);f[:]=[77,106,158]
    for x in range(10,W,66):cv2.line(f,(x,0),(x,H),(180,195,200),3)
    for y in range(20,H,53):cv2.line(f,(0,y),(W,y),(99,133,140),2)
    g=f.copy();cv2.rectangle(g,(710,460),(760,493),(15,25,80),-1)
    h={'a':[f]*17+[g],'b':[f]*17+[g]}
    for shot in SHOTS:
        for u in (.25,.56,.82):
            im=frame(shot,u*shot['length'],h)
            assert im.shape==(H,W,3) and im.dtype==np.uint8 and np.count_nonzero(im)>1000,shot['mode']
    assert sum(s['length'] for s in SHOTS)==96
    # Explicitly verify the matrix is a similarity transform.
    m=affine(1.23,28,(.6,.3),(.5,.5))[:,:2]
    assert np.allclose(m.T@m,np.eye(2)*1.23**2)
    print('63 compositor cases, timeline and non-distortion tests passed.')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--group',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        work=pathlib.Path('grade-v04-parts');work.mkdir(exist_ok=True)
        if a.group is not None:
            for i in range(a.group*3,min(len(SHOTS),a.group*3+3)):encode(i,work)
        else:encode(a.shot,work)
