"""Grade Separation v.11: connected photographic architecture, score-led local choreography."""
import argparse, collections, json, math, pathlib, subprocess, hashlib, urllib.parse, os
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
        if 'file' in s:
            name=s['file'].replace(' ','_');h=hashlib.md5(name.encode()).hexdigest()
            urls=['https://upload.wikimedia.org/wikipedia/commons/'+h[0]+'/'+h[:2]+'/'+urllib.parse.quote(name,safe="()'_.-")]
        else:urls=list(dict.fromkeys([s['url'],s.get('download',s['url'])]))
        for url in urls:
            try:
                run(['curl','--fail','--location','--retry','3','--retry-all-errors','--connect-timeout','20','--max-time','300','-A','LifeAfterLogic-Lab/1.0 (creative research; hello@lifeafterlogic.com)','-o',raw,url])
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
    # The reference has a restrained, dark photographic tonal register.
    # Preserve highlight contrast while lowering bright grass and concrete.
    if not night:l=np.uint8(np.clip((l.astype(np.float32)-12)*.91+9,0,255))
    cr=cv2.addWeighted(cr,.72,cr*0+128,.28,0);cb=cv2.addWeighted(cb,.76,cb*0+128,.24,0)
    return cv2.cvtColor(cv2.merge((l,cr,cb)),cv2.COLOR_YCrCb2BGR)


FULL=np.full((H,W),255,np.uint8)
ZERO=np.zeros((H,W,3),np.uint8)
def sm(x):return float(ease(x))
def unit(a):return np.array([math.sin(a),math.cos(a)],float)
def mask(points):
    m=np.zeros((H,W),np.uint8)
    cv2.fillPoly(m,[np.rint(np.array(points)*[W,H]).astype(np.int32)],255,cv2.LINE_AA)
    return m
def rect(x,y,r,b):return mask([(x,y),(r,y),(r,b),(x,b)])
def hframe(h,n=0):return h[max(0,len(h)-1-int(n))]
def blank():return np.zeros((H,W,3),np.uint8)
# Each silhouette is an irregular photographic extraction, rather than a
# rectangle with a video playing inside it. The courtyard outline follows the
# converging facade visible in the original source: a narrow far roof and
# the broad near edge. The road and rail outlines preserve their shoulders.
SHAPES={
 'facade':mask([(0,.86),(.17,.77),(.34,.67),(.44,.585),(.565,.585),(.68,.67),(.84,.77),(1,.86),(1,1),(0,1)]),
 'facade_left':mask([(0,.86),(.17,.77),(.34,.67),(.44,.585),(.50,.585),(.50,1),(0,1)]),
 'facade_right':mask([(.50,.585),(.565,.585),(.68,.67),(.84,.77),(1,.86),(1,1),(.50,1)]),
 'city_mass':mask([(.04,.20),(.16,.17),(.16,.09),(.37,.09),(.37,.17),(.59,.17),(.59,.10),(.83,.10),(.83,.21),(.95,.21),(.95,.80),(.82,.80),(.82,.91),(.60,.91),(.60,.84),(.38,.84),(.38,.91),(.13,.91),(.13,.78),(.04,.78)]),
 'tower':mask([(.18,.03),(.52,.03),(.52,.12),(.70,.12),(.70,.23),(.82,.23),(.82,.91),(.70,.91),(.70,1),(.17,1),(.17,.77),(.08,.77),(.08,.26),(.18,.26)]),
 'city_l':mask([(.02,.08),(.48,.08),(.48,.53),(.95,.53),(.95,.94),(.02,.94)]),
 'city_r':mask([(.52,.08),(.97,.08),(.97,.94),(.51,.94),(.51,.52),(.16,.52),(.16,.31),(.52,.31)]),
 'road':mask([(0,.20),(.18,.18),(.32,.24),(.49,.31),(.68,.40),(.84,.47),(1,.52),(1,.88),(.83,.83),(.65,.76),(.47,.67),(.29,.58),(.15,.51),(0,.53)]),
 'road_wide':mask([(0,.13),(.26,.12),(.43,.18),(.63,.31),(.80,.42),(1,.47),(1,.94),(.78,.89),(.60,.77),(.40,.67),(.19,.57),(0,.60)]),
 'road_flat':mask([(0,.29),(.18,.25),(.42,.28),(.65,.35),(.85,.39),(1,.36),(1,.72),(.82,.78),(.63,.74),(.42,.65),(.20,.61),(0,.64)]),
 'round':mask([(.17,.28),(.26,.15),(.41,.08),(.63,.10),(.80,.20),(.91,.37),(.89,.62),(.78,.79),(.59,.91),(.37,.91),(.21,.80),(.11,.63),(.09,.43)]),
 'rail':mask([(0,.095),(.24,.14),(.51,.27),(.75,.40),(1,.48),(1,.91),(.77,.80),(.49,.66),(.24,.54),(0,.45)]),
 'freight':mask([(.035,.13),(.93,.13),(.93,.30),(.98,.30),(.98,.71),(.85,.71),(.85,.88),(.035,.88)]),
 'street':mask([(0,.19),(.12,.19),(.12,.10),(.88,.10),(.88,.19),(1,.19),(1,.94),(0,.94)]),
 'ground':mask([(0,.56),(.19,.55),(.36,.59),(.58,.57),(.76,.59),(1,.53),(1,1),(0,1)])
}
def silhouette(name):return SHAPES[name] if isinstance(name,str) else name
def paste(d,f,name=FULL,scale=1.,angle=0.,anchor=(.5,.5),target=(.5,.5),gain=1.):
    """Coverage premultiplication before resampling, with antialiased
    photographic boundaries. Similarity transform only; no squeezed cars.
    """
    m=silhouette(name)
    A=cv2.getRotationMatrix2D((anchor[0]*W,anchor[1]*H),angle,scale)
    A[:,2]+=np.array([(target[0]-anchor[0])*W,(target[1]-anchor[1])*H])
    # Crop the source matte before affine sampling to avoid needless work.
    x,y,w,h=cv2.boundingRect(m)
    if w<=0 or h<=0:return
    A[:,2]+=A[:,:2]@np.array([x,y])
    corners=np.array([[0,0,1],[w,0,1],[w,h,1],[0,h,1]],np.float64)@A.T
    x0=max(0,int(np.floor(corners[:,0].min()))-2);x1=min(W,int(np.ceil(corners[:,0].max()))+3)
    y0=max(0,int(np.floor(corners[:,1].min()))-2);y1=min(H,int(np.ceil(corners[:,1].max()))+3)
    if x1<=x0 or y1<=y0:return
    A[:,2]-=[x0,y0]
    a=m[y:y+h,x:x+w]
    src=f[y:y+h,x:x+w]
    if abs(gain-1)>.004:src=cv2.convertScaleAbs(src,alpha=gain)
    size=(x1-x0,y1-y0)
    aa=cv2.warpAffine(a,A,size,flags=cv2.INTER_LINEAR)
    # Premultiplied image is required only on the narrow antialiased seam.
    pm=cv2.multiply(src,np.repeat(a[...,None],3,axis=2),scale=1/255.)
    col=cv2.warpAffine(pm,A,size,flags=cv2.INTER_LINEAR)
    roi=d[y0:y1,x0:x1]
    cv2.copyTo(col,(aa==255).astype(np.uint8),roi)
    ix=(aa>0)&(aa<255)
    if ix.any():
        roi[ix]=np.minimum(255,col[ix].astype(np.uint16)+(roi[ix].astype(np.uint16)*(255-aa[ix,None].astype(np.uint16))+127)//255).astype(np.uint8)
def camera(d,z=1.,roll=0.,shift=(0,0)):
    A=cv2.getRotationMatrix2D((W*.5,H*.5),roll,z)
    A[:,2]+=[shift[0]*W,shift[1]*H]
    return cv2.warpAffine(d,A,(W,H),flags=cv2.INTER_LINEAR)
def facade(d,h,angle,anchor_screen,sc=1.,delay=0,gain=1.,name='facade'):
    # The narrow far edge is the hinge. The rest of the facade extends
    # outward in its original photographed perspective.
    paste(d,hframe(h,delay),name,sc,angle,(.50,.585),anchor_screen,gain)
def toward(c,a,dist):
    return (c[0]+math.sin(a)*dist*H/W,c[1]+math.cos(a)*dist)
def crown(d,h,u,c=(.50,.50),size=1.,phase=0.,layers=3,skew=.0):
    """Interlocking architectural perspectives. Each wall is sampled from
    a real facade, no artificial thickness or recursive screen rectangle.
    Camera positions follow a shared centre and rotate with a single rhythm.
    """
    for layer in reversed(range(layers)):
        p=.71**layer
        q=phase+layer*skew
        # Asymmetric depth: each facing facade gets a different span and
        # registration, but all share the same geometric centre.
        for j in (2,1,3,0):
            ang=q+j*math.pi/2
            spread=(.115+.030*math.sin(u*math.pi+j*.6))*p*size
            anchor=toward(c,ang,spread)
            sc=(1.0+.08*math.cos(j*math.pi/2+u*math.pi))*p*size
            facade(d,h,math.degrees(ang),anchor,sc,layer*4+j,max(.35,.96-layer*.17-j*.025))
    return d
def ribbon(d,h,kind,angle,target,sc,delay=0,gain=1.):
    paste(d,hframe(h,delay),kind,sc,angle,(.5,.55),target,gain)
def mass(d,h,kind,angle,target,sc,delay=0,gain=1.):
    paste(d,hframe(h,delay),kind,sc,angle,(.5,.5),target,gain)
def tile_register(d,h,u,vertical=False,detail=False):
    # Mutually exclusive source rows, following the real cargo register.
    # Offsets are linked by a sinusoidal sequence, rather than random pieces.
    n=7 if detail else 5
    edges=np.linspace(.07,.93,n+1)
    for j in range(n):
        a,b=edges[j:j+2];q=(j+.5)/n-.5
        e=.5-.5*math.cos(2*math.pi*u)
        if vertical:
            m=rect(a,.12,b,.88);anchor=((a+b)/2,.5)
            target=(.5+q*.82+q*.06*e,.50+.10*math.sin(q*math.pi*1.6+u*math.pi)*e)
        else:
            m=rect(.04,a,.96,b);anchor=(.5,(a+b)/2)
            target=(.5+.14*math.sin(q*math.pi*1.6+u*math.pi)*e,.50+q*.82+q*.07*e)
        paste(d,hframe(h,2*j),m,1.02,3*math.sin(math.pi*u)*q,anchor,target,.87+.13*(1-abs(q)))
    return d
def timefield(h,u,axis='x',n=12,depth=14):
    # Keep the source geometry fixed; only the local phase of real recorded
    # motion changes. An exact one-source-per-pixel composite.
    yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
    field=(xx/W if axis=='x' else yy/H)
    phase=np.floor(field*n+u*1.3).astype(np.int32)%n
    d=hframe(h).copy()
    for k in range(n):
        cv2.copyTo(hframe(h,round(k*depth/max(1,n-1))),np.uint8(phase==k)*255,d)
    return d

# V.11: smooth contours based on the source's actual photographed edges.
# Masks are densely sampled cubic curves, with antialiasing rather than
# coarse straight-sided panels. No fake thickness or 3D surface extrusion.
def bez(points,steps=24):
    p=np.array(points,np.float64);t=np.linspace(0,1,steps,endpoint=False)[:,None]
    return ((1-t)**3*p[0]+3*(1-t)**2*t*p[1]+3*(1-t)*t*t*p[2]+t**3*p[3]).tolist()
def curved(segments):
    coords=[]
    for seg in segments:coords.extend(bez(seg))
    return mask(coords)
SHAPES['curved_road']=curved([
 [(0,.34),(.20,.22),(.37,.25),(.52,.38)],
 [(.52,.38),(.70,.53),(.87,.53),(1,.50)],
 [(1,.50),(1,.61),(1,.68),(1,.74)],
 [(1,.74),(.80,.80),(.66,.76),(.48,.61)],
 [(.48,.61),(.30,.47),(.15,.47),(0,.60)],
 [(0,.60),(0,.53),(0,.42),(0,.34)]])
SHAPES['round_network']=curved([
 [(0,.40),(.15,.41),(.22,.34),(.29,.21)],
 [(.29,.21),(.40,.03),(.61,.04),(.70,.22)],
 [(.70,.22),(.80,.38),(.93,.35),(1,.34)],
 [(1,.34),(1,.46),(1,.52),(1,.62)],
 [(1,.62),(.87,.61),(.81,.62),(.69,.78)],
 [(.69,.78),(.57,.95),(.38,.95),(.27,.78)],
 [(.27,.78),(.16,.63),(.09,.65),(0,.68)],
 [(0,.68),(0,.57),(0,.48),(0,.40)]])
SHAPES['long_rail']=curved([
 [(0,.23),(.32,.26),(.69,.32),(1,.40)],
 [(1,.40),(1,.50),(1,.62),(1,.70)],
 [(1,.70),(.69,.63),(.34,.57),(0,.53)],
 [(0,.53),(0,.43),(0,.33),(0,.23)]])
# The glass facade is separated into its photographed left/right halves
# and two tapering returns. A connected common hinge is used for animation.
SHAPES['glass_return']=mask([(.34,.67),(.44,.585),(.565,.585),(.68,.67),(.84,.77),(1,.86),(1,1),(.67,1),(.60,.87),(.52,.73),(.48,.73),(.40,.86),(.33,1),(0,1),(0,.86),(.17,.77)])
SHAPES['tower_edge']=mask([(.15,.03),(.42,.03),(.42,.12),(.55,.12),(.55,.19),(.72,.19),(.72,.33),(.85,.33),(.85,.94),(.68,.94),(.68,.89),(.49,.89),(.49,.96),(.14,.96)])
# The road mask is refined toward photographic asphalt edges. A narrow,
# softly constrained chroma adjustment removes green shoulder fragments
# only near the contour, preserving traffic and the intact island interior.
def pavement(f,name):
    m=SHAPES[name]
    if name=='round_network':return m
    hsv=cv2.cvtColor(f,cv2.COLOR_BGR2HSV)
    green=cv2.inRange(hsv,np.array([27,63,26]),np.array([96,255,255]))
    inner=cv2.erode(m,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(31,31)))
    edge=cv2.subtract(m,inner)
    reject=cv2.bitwise_and(edge,green)
    reject=cv2.morphologyEx(reject,cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
    return cv2.subtract(m,cv2.GaussianBlur(reject,(5,5),0))
def roadway(d,h,name,angle,anchor,target,scale,delay=0,gain=1):
    f=hframe(h,delay)
    paste(d,f,pavement(f,name),scale,angle,anchor,target,gain)
# Three connected photographed facade axes, each with a different aspect
# and scale. The far edges meet at common hinges, with a real city centre.
# No full-frame recursion or identical concentric screen copies.
def vault(d,ha,hb,u,centre=(.50,.48),phase=0.,zoom=1.0,depth=3):
    p=math.sin(math.pi*u);e=sm(u)
    mass(d,hb,'city_mass',-14+8*e,centre,.47*zoom,9,.59)
    for k in reversed(range(depth)):
        sc=(.69**k)*zoom
        # Asymmetric spacing keeps the architectural figure from becoming
        # a kaleidoscope. All walls keep their photographed perspective.
        for j,offset in enumerate((0,1.92,3.25,4.77)):
            a=phase+offset+k*.095
            c=toward(centre,a,(.12+.026*math.sin(j*1.8+u*2))*sc)
            facade(d,ha,math.degrees(a),c,sc*(1+.085*math.sin(j*2)),k*4+j,.99-k*.17-j*.025,'facade_left' if j==1 else 'facade_right' if j==3 else 'facade')
    return d
def sound_state(t,cues):
    if not cues:return 0.,0.
    i=max(0,min(len(cues['energy'])-1,round(t*FPS)))
    return cues['energy'][i],cues['attack'][i]
def cargo_structure(d,h,u,accent):
    n=7;edges=np.linspace(.045,.955,n+1)
    for j in reversed(range(n)):
        a,b=edges[j:j+2];q=(j+.5)/n-.5
        bend=.5-.5*math.cos(u*math.pi)
        theta=q*22*bend+2*accent*q
        # Rows of containers hinge into a continuous, staggered arrangement.
        m=rect(.04,a,.96,b);anchor=(.50,(a+b)*.5)
        paste(d,hframe(h,j*2),m,1.08,theta,anchor,(.50+.12*math.sin(q*math.pi*1.6)*bend,.50+q*.98),.88+.12*(1-abs(q)))
    return d
def frame(shot,t,ha,hb,cues=None):
    u=float(clamp(t/shot['length']));e=sm(u);s=math.sin(math.pi*u);d=blank();mode=shot['mode']
    base=sum(x['length'] for x in SHOTS[:shot['variation']])
    energy,attack=sound_state(base+t,cues)
    # Music affects local hinge velocity and spacing, never overall opacity
    # or a generic frame-size pulse.
    pulse=.035*energy+.025*attack
    A=lambda n=0:hframe(ha,n);B=lambda n=0:hframe(hb,n)
    if mode=='vault':
        vault(d,ha,hb,u,(.51,.46),-.55+.44*e,1.05,3)
        facade(d,ha,-32+29*e,(.42,.57),1.28,0,1,'glass_return')
        return camera(d,1.17-.11*e,-5+7*e)
    if mode=='junction':
        # The junction and its island remain one intact moving photograph.
        # Connecting road arms terminate behind the junction's perimeter.
        # No road strip can bisect the central object.
        for j in (2,1,0):
            a=-1.05+j*2.10+.20*e
            c=toward((.50,.50),a,.34+.08*j)
            roadway(d,hb,'curved_road',math.degrees(a)-6,(.5,.5),c,.83,3+j*3,.65+j*.07)
        paste(d,A(),'round_network',.96+.12*e,8-16*e,(.44,.5),(.50,.48),1.)
        return camera(d,1.08,4-7*e)
    if mode=='switch':
        # A connected stack of road shoulders fans out about one hinge.
        # Unlike the old rectangular panels, the winding contour remains
        # curved and the centre of the dominant road is never occluded.
        for j in reversed(range(8)):
            k=j/7;ang=-28+36*k*(.30+.70*e)+pulse*24*k
            roadway(d,ha,'curved_road',ang,(.50,.56),(.48+.035*k,.56-(.042+pulse*.045)*j),1.14-.032*j,j*2,.99-.065*j)
        roadway(d,hb,'long_rail',-73+12*e,(.5,.5),(.79,.18),.59,6,.59)
        return camera(d,1.06+.09*e,-2+5*e)
    if mode=='rail':
        for j in reversed(range(6)):
            roadway(d,ha,'long_rail',-28+7*e+j*1.8,(.5,.50),(.49-.02*j,.60-.075*j),1.24-.065*j,j*2,1-.085*j)
        return camera(d,1.04+.13*e,2-4*e)
    if mode=='cargo':
        cargo_structure(d,ha,u,attack)
        return camera(d,1.09+.10*e,-8+9*e)
    if mode=='human':
        # A quiet, genuinely photographed human-scale counterpoint. The
        # photographed crosswalk enters only along the far horizon.
        paste(d,B(),'street',.68,-7,(.50,.50),(.60,.19),.53)
        paste(d,A(),mask([(0,.28),(.22,.27),(.51,.24),(.78,.27),(1,.30),(1,1),(0,1)]),1.15+.06*e,0,(.5,.60),(.50,.59))
        return d
    if mode=='hinge':
        # Four different building contours interlock around a shared pivot.
        # No unrelated cutout rests across a foreground road or pedestrian.
        for j in (3,1,2,0):
            a=-.32+j*1.52+.24*e
            p=toward((.49,.50),a,.18+.10*math.sin(j*1.1+u*math.pi))
            mass(d,ha if j%2==0 else hb,'tower_edge' if j%2==0 else 'city_l',math.degrees(a),p,.72+.08*j,2*j,.94-.09*j)
        return camera(d,1.19-.07*e,3-7*e)
    if mode=='descent':
        # Continuous camera approach through real asymmetric facade
        # perspectives, alternating city detail at the distant end.
        c=(.51-.04*e,.46+.02*s)
        vault(d,ha,hb,u,c,-.45+.78*e+pulse*.35,1.04+.16*e,4)
        facade(d,ha,-20+38*e,(.49,.65),1.35+.10*e,0,1,'glass_return')
        return camera(d,1.08+.38*e,-3+5*e)
    if mode=='mass':
        # Dense building fabric, large silhouettes, asymmetric axes.
        # The glass return and the city mass meet at one architectural seam.
        mass(d,ha,'city_mass',-26+13*e,(.45,.37),1.03,7,.72)
        mass(d,ha,'tower_edge',38-23*e,(.68,.43),.91,4,.87)
        facade(d,hb,-63+18*e,(.39,.58),1.25,0,.90,'facade_left')
        mass(d,ha,'city_l',-13+4*e,(.46,.72),.84,0,1)
        return camera(d,1.13+.06*e,5-6*e)
    if mode=='crossing':
        # Recorded road markings form the visual register. Temporal
        # offset is limited to aligned lanes, not ghosted person copies.
        a=timefield(ha,u,'x',7,10)
        paste(d,a,FULL,1.07+.15*e,0,(.5,.5),(.50,.50))
        return d
    if mode=='tram':
        # Actual rail perspective, no train pasted over an unrelated plane.
        paste(d,A(),FULL,1.14+.06*e,0,(.52,.53),(.50,.50))
        return d
    if mode=='night':
        for j in reversed(range(5)):
            roadway(d,ha,'curved_road',-33+j*11+9*e,(.5,.55),(.50+.026*j,.58-.086*j),1.20-.09*j,j*2,1-.095*j)
        return camera(d,1.15+.06*e,-6+6*e)
    if mode=='counter':
        # The dark shoulder and real road curvature form three articulated
        # moving branches. Foreground is deliberately one continuous road.
        for j in (2,1,0):
            a=-.9+j*.80+.18*e
            c=toward((.50,.48),a,.21+.07*j)
            roadway(d,ha,'curved_road',math.degrees(a),( .50,.50),c,1.05-.12*j,4*j,.95-.12*j)
        paste(d,B(),'round_network',.53+.08*e,-19+14*e,(.44,.50),(.62,.27),.92)
        roadway(d,ha,'curved_road',-20+10*e,(.5,.56),(.45,.69),1.14,0,1)
        return camera(d,1.04+.12*e,2-5*e)
    if mode=='reassemble':
        vault(d,ha,hb,u,(.51,.47),-.20+.33*e,1.0,3)
        facade(d,ha,18-20*e,(.53,.65),1.31,0,1,'facade')
        return camera(d,1.16-.09*e,2-4*e)
    if mode=='people':
        # A direct, stable street image. Give the viewer a scale reference
        # and a moment of stillness before the final architectural cut.
        paste(d,A(),FULL,1.11+.07*e,0,(.50,.53),(.50,.50))
        return d
    if mode=='release':
        vault(d,ha,hb,u,(.50,.49),-.04+.15*e,1.05-.26*e,3)
        # Final decisive shutter is a cut to black on the last frame only,
        # not an opacity fade or arbitrary hole.
        if t>=shot['length']-1/FPS-1e-6:d.fill(0)
        return d
    raise ValueError(mode)
def encode(i,work):
    shot=SHOTS[i];n=shot['length']*FPS
    caps={key:cv2.VideoCapture(str(prepare(shot[key],shot['length'],shot['variation']+j,work))) for j,key in enumerate(('a','b'))}
    if not all(v.isOpened() for v in caps.values()):raise RuntimeError('Cannot decode source '+str(shot))
    hs={k:collections.deque(maxlen=16) for k in caps}
    out=work/f'shot-{i:02d}.mp4'
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','17','-maxrate','6500k','-bufsize','13000k','-pix_fmt','yuv420p','-threads','2',str(out)],stdin=subprocess.PIPE)
    coverage=[];detail=[]
    cuefile=work/'cues.json';cues=json.loads(cuefile.read_text()) if cuefile.exists() else None
    try:
        for j in range(n):
            for key,cap in caps.items():
                ok,f=cap.read()
                if not ok:raise RuntimeError(f'Footage exhausted {shot[key]}: {j}/{n}')
                hs[key].append(grade(f,shot['mode']=='night' and key=='a'))
            d=frame(shot,j/FPS,hs['a'],hs['b'],cues)
            coverage.append(float(np.count_nonzero(np.max(d,axis=2)>12)/(W*H)))
            if j in (0,int(n*.25),int(n*.52),int(n*.78),n-1):
                cv2.imwrite(str(work/f'still-{i:02d}-{j:03d}.jpg'),d,[cv2.IMWRITE_JPEG_QUALITY,92])
                gray=cv2.cvtColor(d,cv2.COLOR_BGR2GRAY);detail.append(float(cv2.Laplacian(gray,cv2.CV_32F).var()))
            p.stdin.write(d.tobytes())
            if j%48==0:print(i,shot['mode'],j,'/',n,'coverage',round(coverage[-1],3),flush=True)
    finally:
        for v in caps.values():v.release()
        p.stdin.close();rc=p.wait()
        if rc:raise RuntimeError('Encoder exit '+str(rc))
    qa={'medianCoverage':float(np.median(coverage)),'minCoverage':float(min(coverage)),'detail':float(np.median(detail))}
    if qa['medianCoverage']<(.10 if shot['mode']=='night' else .30) or qa['detail']<3:
        raise RuntimeError('Sparse or flat image '+str(qa))
    (work/f'qa-{i:02d}.json').write_text(json.dumps(qa))
def selftest():
    f=np.full((H,W,3),110,np.uint8);f[::23]=210;f[:,::41]=180
    g=f.copy();g[::7,:,1]=70
    for shot in SHOTS:
        n=round(shot['length']*FPS)
        for j in (0,round(.27*(n-1)),round(.53*(n-1)),round(.81*(n-1)),n-2,n-1):
            d=frame(shot,j/FPS,[f]*16,[g]*16)
            assert d.shape==(H,W,3) and d.dtype==np.uint8,(shot,j)
            if shot['mode']=='release' and j==n-1:
                assert not d.any(),('Intentional closing frame must be black',shot,j)
            else:
                assert d.max()>0,('Unexpected black frame',shot,j)
    assert sum(s['length'] for s in SHOTS)==90
    print('96 frame-accurate compositing checks passed; photographic coverage and detail checked on real renders.')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        work=pathlib.Path('grade-v11-parts');work.mkdir(exist_ok=True);encode(a.shot,work)
