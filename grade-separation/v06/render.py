"""Grade Separation v.05. All image layers are live-action photographs.
No mesh, extruded surfaces, arbitrary 3-D geometry or anisotropic warping.
Curated 2-D optical composition, real footage, continuous handles and masks.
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

# Photographic apertures authored against the previously rendered source
# plates. All dimensions in normalized image coordinates. The design
# grammar is an aperture and its converging axes, not a menu of effects.
def hole(cx,cy,r,aspect=1):
    return aperture(cx,cy,r*H/W*aspect,r)
def surround(cx,cy,outer,inner,aspect=1):
    return subtract(hole(cx,cy,outer,aspect),hole(cx,cy,inner,aspect))
def soft(mask,sigma=1.25):
    return cv2.GaussianBlur(mask,(0,0),sigma)
def borderband(x0,y0,x1,y1,width):
    return subtract(band(x0,y0,x1,y1),band(x0+width*H/W,y0+width,x1-width*H/W,y1-width))
def cut(mask,cx=.5,cy=.5,r=.1):return subtract(mask,hole(cx,cy,r))
# Apertures share their centre and preserve the direction of source movement.
# Repeated edge imagery is actual footage at different times and magnifications,
# with dark separations of 2-5 pixels. No imitation wall thickness.
def rings(dst,source,mask,scales,angles,centre=(.5,.5),anchor=(.5,.5),shade=None,delays=None):
    for i in range(len(scales)):
        f=source(delays[i] if delays else i*2)
        if shade is not None and shade[i]<.999:f=cv2.convertScaleAbs(f,alpha=shade[i])
        put(dst,f,mask,scales[i],angles[i],centre,anchor)
def crop_poly(xy):return soft(poly(xy))
def edge_lip(mask,n=4):
    return cv2.subtract(mask,cv2.erode(mask,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(n*2+1,n*2+1))))
# Main visual motifs. Align with the actual photographic centre of the junction,
# the arc of the roundabout and the perspective of the building looking down.
JUNCTION=soft(union(poly([(.451,0),(.597,0),(.604,1),(.441,1)]),poly([(0,.405),(1,.398),(1,.634),(0,.643)])))
J_WIDE=soft(union(poly([(.421,0),(.618,0),(.625,1),(.410,1)]),poly([(0,.372),(1,.365),(1,.669),(0,.675)])))
ROUND=soft(poly([(.19,.30),(.31,.10),(.57,.03),(.79,.14),(.88,.33),(.87,.64),(.69,.87),(.44,.96),(.23,.83),(.12,.58)]))
ROAD=soft(poly([(0,.15),(.22,.10),(.47,.23),(.71,.39),(1,.47),(1,.80),(.69,.73),(.42,.60),(.16,.47),(0,.43)]))
CROSSING=soft(poly([(.07,.12),(.94,.12),(.94,.88),(.07,.88)]))
ARCH=soft(poly([(0,0),(.18,0),(.32,.30),(.46,.44),(.61,.44),(.79,.26),(1,.0),(1,1),(0,1)]))
PORTCUT=soft(poly([(.06,.17),(.81,.17),(.96,.32),(.96,.83),(.23,.83),(.06,.64)]))
# Receding apertures: independently timed images remain flat, physically
# coherent within each layer. Put the broad foreground last, retaining
# the centre of the architectural perspective as negative space.
def shaft(dst,A,B,e,closer=False):
    anchor=(.51,.52);z=.91+1.07*e
    # The facade image is a real down-looking camera. Mask its own outer
    # walls, then arrange smaller versions around its original vanishing point.
    mask=soft(borderband(.04,.035,.96,.965,.18),.8)
    for i in reversed(range(9)):
        sc=z*(.80**i)
        f=A(i*2)
        if i:f=cv2.convertScaleAbs(f,alpha=max(.31,1-i*.071))
        put(dst,f,mask,sc,-13+13*e+i*1.5*(1-e),(.51,.52),anchor)
    foreground=soft(poly([(0,.57),(.27,.56),(.46,.49),(.57,.49),(.76,.56),(1,.59),(1,1),(0,1)]))
    put(dst,A(),foreground,z,-13+13*e,(.51,.52),anchor)
    if closer and e>.47:
        # A sharp aperture opens onto the moving street, not a crossfade.
        q=float(ease((e-.47)/.46)); r=.008+.22*q
        put(dst,B(),soft(hole(.51,.52,r),.65),.94,0,(.51,.52))
def frame(shot,t,h):
    mode=shot['mode'];u=float(clamp(t/shot['length']));e=float(ease(u));d=np.zeros((H,W,3),np.uint8)
    A=lambda n=0:history(h,'a',n)
    B=lambda n=0:history(h,'b',n)
    # Act I — continuous circulation. Camera movement is carried through
    # the edit by common anchor, common angular velocity and matching edges.
    if mode=='iris':
        # Full-bleed close-up opens on actual asphalt, then reveals the
        # roundabout as one connected photographic structure.
        anchor=(.50,.50);z=mix(2.55,1.04,e)
        mask=soft(subtract(ROUND,hole(.50,.50,.145)))
        for i in reversed(range(10)):
            s=z*(.88**i)
            f=A(min(17,i*2));f=cv2.convertScaleAbs(f,alpha=max(.25,1-i*.075))
            put(d,f,mask,s,-11*(1-e)+i*1.1*(1-e),(.5,.5),anchor)
        # Lateral approach remains physically continuous with the photo.
        approach=soft(poly([(0,.34),(.36,.38),(.49,.44),(.49,.58),(.27,.65),(0,.60)]))
        # The road enters as a continuous opaque edge; no translucent overlay.
        q=float(ease((u-.34)/.42))
        put(d,B(),cv2.min(approach,soft(band(0,0,max(.001,.50*q),1),.6)),1.02,-5*(1-e),(.5,.5))
    elif mode=='artery':
        # A wide street system, alternating foreground and temporal
        # recurrences around the same centre. No detached crosses or panel stacks.
        z=1.25+.13*e;roll=mix(-6,13,e)
        ringmask=soft(subtract(ROUND,hole(.50,.50,.18)))
        for i in reversed(range(7)):
            f=B(i*2);f=cv2.convertScaleAbs(f,alpha=max(.26,.87-i*.078))
            put(d,f,ringmask,z*(.81**i),roll+4*i*(1-e),(.5,.5))
        for j in reversed(range(4)):
            f=A(j*4);f=cv2.convertScaleAbs(f,alpha=1-.13*j)
            mask=cut(J_WIDE,.52,.52,.17)
            put(d,f,mask,z*(.86**j),roll+j*5*(1-e),(.50,.51),(.52,.52))
        # Nearest uninterrupted road carries actual traffic across the void's rim.
        m=soft(poly([(0,.37),(1,.365),(1,.67),(0,.675)]))
        put(d,A(),m,z,roll,(.50,.51),(.52,.52))
    elif mode=='stream':
        # Diagonal road is a large close crop, framed by same-direction
        # time-offset branches. Front plate occupies most of the frame.
        z=1.19+.22*e;ang=mix(13,-14,e)
        m=soft(poly([(0,.18),(.38,.09),(.67,.20),(1,.34),(1,.84),(.65,.70),(.32,.58),(0,.52)]))
        for i in reversed(range(6)):
            f=B(i*3);f=cv2.convertScaleAbs(f,alpha=.84-i*.085)
            put(d,f,ROAD,z*(1-i*.075),ang+i*2.3,(.50,.50+i*.061),(.5,.5))
        put(d,A(),m,z,ang,(.48,.47),(.50,.50))
        # The secondary live road follows the edge instead of crossing
        # through it. Its narrow shoulder preserves the photographed scale.
        lip=soft(poly([(0,.68),(.26,.65),(.63,.80),(1,.90),(1,1),(0,1)]))
        put(d,B(),lip,z*.99,ang,(.50,.52))
    elif mode=='rail':
        # Long train moves across a stable composition. Parallel bands
        # are actual rails, close and directional, aligned to the source.
        ang=-10+6*e;z=1.29+.09*e
        m=soft(poly([(0,.12),(.30,.21),(.65,.37),(1,.50),(1,.87),(.64,.73),(.28,.57),(0,.48)]))
        for i in reversed(range(4)):
            f=A(i*4);f=cv2.convertScaleAbs(f,alpha=.92-i*.11)
            put(d,f,m,z*(1-.13*i),ang,(.49,.40+i*.16),(.50,.50))
        put(d,A(),RAIL,z,ang,(.50,.57),(.5,.5))
    elif mode=='port':
        # Brief, highly controlled industrial interlude. Cargo geometry
        # already exists in the image; temporal registration preserves it.
        z=1.13+.13*e;ang=-4+6*e
        put(d,A(),PORTCUT,z,ang,(.50,.50))
        for j in range(3):
            m=soft(poly([(.13+j*.27,.14),(.31+j*.27,.14),(.31+j*.27,.85),(.13+j*.27,.85)]))
            put(d,A(4+j*4),m,z,ang,(.50,.50+(j-1)*.022*math.sin(PI*e)))
        # Filmic crop, not another floating symbol.
        put(d,B(),soft(band(0,.80,1,1)),1.30,-5,(.5,.64))
    elif mode=='crossings':
        # Photographic stripes supply their own graphic structure. The
        # moving pedestrians are intact, with the same view repeated on
        # either side of a central path, rather than scattered cutouts.
        z=1.15+.17*e
        for i in reversed(range(3)):
            m=soft(band(.15,.11,.85,.89))
            f=A(i*7);f=cv2.convertScaleAbs(f,alpha=.82-i*.17)
            put(d,f,m,z*(.78**i),0,(.5,.5+(i-1)*.12))
        put(d,A(),CROSSING,z,0,(.50,.50))
        m=soft(poly([(0,.01),(.19,.01),(.18,.99),(0,.99)]))
        put(d,B(),m,1.14,0,(.5,.5))
        m=soft(poly([(.81,.01),(1,.01),(1,.99),(.82,.99)]))
        put(d,B(8),m,1.14,0,(.5,.5))
    # Act II — architecture. Preserve the photographed vanishing points.
    elif mode=='fault':
        # Large architectural fragments follow convergent edges and are
        # framed as a continuous asymmetric fault, not a random collage.
        m1=soft(poly([(0,0),(.56,0),(.49,.32),(.32,.54),(.40,1),(0,1)]))
        m2=soft(poly([(.58,0),(1,0),(1,1),(.54,1),(.51,.64),(.60,.36)]))
        for i in reversed(range(6)):
            f=A(i*3);f=cv2.convertScaleAbs(f,alpha=.86-i*.085)
            put(d,f,m1,1.24*(.88**i),-8+i*1.5,(.50,.50))
            f=B(i*2);f=cv2.convertScaleAbs(f,alpha=.92-i*.09)
            put(d,f,m2,1.24*(.88**i),-8+i*1.5,(.50,.50))
        put(d,A(),m1,1.16+.12*e,-8+5*e,(.47,.50))
        put(d,B(),m2,1.16+.12*e,-8+5*e,(.53,.50))
    elif mode=='descent_continuous':
        # One sixteen-second source take, one moving camera and one zoom curve.
        # The street emerges physically from the central opening.
        q=float(.24*u+.76*ease(u))
        shaft(d,A,B,q,True)
        if u>.73:
            a=float(ease((u-.73)/.27));y=1-.30*a
            m=soft(poly([(0,1),(.0,y+.10),(.28,y+.03),(.50,y-.05),(.72,y+.03),(1,y+.10),(1,1)]),.8)
            put(d,B(),m,1.36,-3,(.5,.64))
    elif mode=='interlock':
        # Bridge the architecture and transport acts. Preserve the street
        # intersection rather than joining arbitrary pieces of roadway.
        z=1.2+.13*e;roll=mix(-3,13,e)
        for i in reversed(range(6)):
            f=B(i*3);f=cv2.convertScaleAbs(f,alpha=max(.35,.88-i*.085))
            put(d,f,ROAD,z*(.82**i),roll+i*3,(.50,.50))
        mask=soft(cut(J_WIDE,.52,.52,.13))
        for i in reversed(range(5)):
            f=A(i*3);f=cv2.convertScaleAbs(f,alpha=max(.3,1-i*.14))
            put(d,f,mask,z*(.83**i),roll+i*2,(.5,.5),(.52,.52))
        put(d,A(),soft(band(.0,.40,1,.64)),z,roll,(.50,.50),(.52,.52))
    elif mode=='counter':
        # Opposing real traffic and pedestrians, held at the same screen
        # axis with a dark central separation. A short measured interlude.
        left=soft(poly([(0,.08),(.65,.08),(.49,.54),(.30,.88),(0,.88)]))
        right=soft(poly([(.65,.08),(1,.08),(1,.88),(.30,.88),(.49,.54)]))
        z=1.24+.06*e
        put(d,A(),left,z,-7,(.50,.50))
        put(d,B(),right,z,-7,(.50,.50))
        # actual moving subjects retained inside photographed asphalt
        # only; no unverified motion blob extraction here.
    # Act III — night and recurrence.
    elif mode=='night':
        z=1.08+.09*e
        m=soft(line([(0,.78),(.28,.59),(.53,.42),(.76,.26),(1,.22)],.49))
        for i in reversed(range(4)):
            f=A(i*4);f=cv2.convertScaleAbs(f,alpha=max(.35,1-i*.19))
            put(d,f,m,z*(1-.12*i),-7+i*2,(.50,.50+i*.12))
        put(d,A(),m,z,-7,(.50,.50))
    elif mode=='electric':
        # Real lights survive as an aperture recurs in the composition.
        # No artificial glow or flashing screen.
        z=1.15+.08*e
        mask=soft(subtract(ROUND,hole(.50,.50,.18)))
        for i in reversed(range(7)):
            f=A(i*2);f=cv2.convertScaleAbs(f,alpha=max(.29,.95-i*.095))
            put(d,f,mask,z*(.85**i),-7+i*2,(.5,.5))
        # Recorded light gives way to an opaque junction-shaped opening.
        q=float(ease((u-.51)/.42))
        if q>0:
            m=cv2.min(soft(cut(JUNCTION,.52,.52,.18),.8),soft(hole(.52,.52,.025+.48*q),.65))
            put(d,B(),m,1.17,0,(.50,.50))
    elif mode=='return_continuous':
        # One twelve-second take: slow reorientation into the opening
        # motif, a measured hold, then a decisive contraction into black.
        q=float(ease(u/.47));r=float(ease((u-.64)/.36))
        z=mix(1.32,1.06,q)*(1-.43*r)
        mask=soft(subtract(ROUND,hole(.50,.50,.17)),.75)
        for i in reversed(range(9)):
            f=A(i*2);f=cv2.convertScaleAbs(f,alpha=max(.25,1-i*.09))
            put(d,f,mask,z*(.87**i),-5*(1-q)+i*1.4*(1-q),(.5,.5))
        # End with an opaque circular shutter. No exposure fade; all
        # moving footage retains its contrast up to the last frame.
        if u>.90:
            k=float(ease((u-.90)/.087))
            matte=soft(hole(.5,.5,max(.002,1.1*(1-k)),1),.65)
            if k<.999:
                alpha=matte.astype(np.uint16)[...,None]
                d=((d.astype(np.uint16)*alpha+127)//255).astype(np.uint8)
            else:d.fill(0)
    return d
def encode(i,work):
    shot=SHOTS[i];n=int(shot['length']*FPS);extra=int(round(shot['overlap']*FPS))
    caps={};hist={}
    for k in ('a','b'):
        if k in shot:
            caps[k]=cv2.VideoCapture(str(prepare(shot[k],(n+extra)/FPS,shot['variation'],work)));hist[k]=collections.deque(maxlen=18)
            if not caps[k].isOpened():raise RuntimeError('Could not decode '+shot[k])
    dest=work/f'shot-{i:02d}.mp4'
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','17','-maxrate','6500k','-bufsize','13000k','-pix_fmt','yuv420p','-threads','2',str(dest)],stdin=subprocess.PIPE)
    try:
        for j in range(n+extra):
            for k,cap in caps.items():
                ok,f=cap.read()
                if not ok:raise RuntimeError(f'Footage exhausted: {shot[k]} at {j}/{n+extra}')
                hist[k].append(grade(f,shot['mode'] in ('night','electric') and k=='a'))
            out=frame(shot,j/FPS,hist)
            if j in [int(n*.25),int(n*.52),int(n*.78)]:
                cv2.imwrite(str(work/f'still-{i:02d}-{j:03d}.jpg'),out,[cv2.IMWRITE_JPEG_QUALITY,94])
            p.stdin.write(out.tobytes())
            if j%48==0:print('shot',i,shot['mode'],j,'/',n+extra,flush=True)
    finally:
        for cap in caps.values():cap.release()
        p.stdin.close();c=p.wait()
        if c:raise RuntimeError('Encoder exit '+str(c))
def selftest():
    f=np.zeros((H,W,3),np.uint8);f[:]=[77,106,158]
    for x in range(10,W,66):cv2.line(f,(x,0),(x,H),(180,195,200),3)
    for y in range(20,H,53):cv2.line(f,(0,y),(W,y),(99,133,140),2)
    h={'a':[f]*18,'b':[f]*18}
    for shot in SHOTS:
        for u in (.25,.56,.82):
            im=frame(shot,u*shot['length'],h)
            assert im.shape==(H,W,3) and im.dtype==np.uint8 and np.count_nonzero(im)>1000,shot['mode']
    assert sum(s['length'] for s in SHOTS)==EDIT['duration']
    print('39 composition smoke tests passed. Test textures are never published.')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--group',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        work=pathlib.Path('grade-v06-parts');work.mkdir(exist_ok=True)
        if a.group is not None:
            for i in range(a.group*2,min(len(SHOTS),a.group*2+2)):encode(i,work)
        else:encode(a.shot,work)
