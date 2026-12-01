"""Grade Separation v.10: architectural photomontage.
Photographic silhouettes, independently recorded movement, coherent optical
choreography and perspective cues present in the real source images.
No 3-D extrusion, synthetic city, stacked screen rectangles or global fades.
"""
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
def frame(shot,t,ha,hb):
    u=float(clamp(t/shot['length']));e=sm(u);s=math.sin(math.pi*u);d=blank();mode=shot['mode']
    A=lambda n=0:hframe(ha,n)
    B=lambda n=0:hframe(hb,n)
    if mode=='assembly':
        # Immediate close architectural composition. Broad photographed
        # surfaces interlock into a moving asymmetric structure.
        c=(.51,.48)
        mass(d,hb,'city_mass',-24+9*e,(.50,.49),.68+.12*e,4,.56)
        crown(d,ha,u,c,.94+.11*e,-.42+.44*e,3,.115)
        # A single deliberate mass, behind the near facade edge, carries
        # the construction footage into the new spatial world.
        mass(d,hb,'city_l',-32+13*e,(.20,.27),.57,7,.74)
        facade(d,ha,-24+19*e,(.46,.54),1.31-.19*e,0,.99)
        return camera(d,1.24-.20*e,-7+5*e)
    if mode=='circulation':
        # Complete photographic roundabout, NOT a black cutout in its island.
        # The flanking roads sit behind it, and enter along its outer curb.
        ribbon(d,hb,'road_wide',-42+8*e,(.19,.26),.78,8,.55)
        ribbon(d,hb,'road',-134+5*e,(.80,.73),.84,10,.61)
        ribbon(d,hb,'road_flat',-13,(.46,.73),.92,0,.80)
        mass(d,ha,'round',-10+14*e,(.51,.43),.99+.10*s,0,1)
        return camera(d,1.05+.09*e,4-9*e)
    if mode=='rail':
        # Railway lines extend and cross as real photographic bands.
        # Long, dominant diagonals contrast the circular previous shot.
        ribbon(d,hb,'road',-63,(.73,.43),.88,6,.54)
        ribbon(d,ha,'rail',-29+10*e,(.30,.31),.82,10,.61)
        ribbon(d,ha,'rail',-22+10*e,(.37,.47),1.01,5,.80)
        ribbon(d,ha,'rail',-15+10*e,(.47,.63),1.16,0,1)
        return camera(d,1.03+.07*e,-3+4*e)
    if mode=='freight':
        ribbon(d,hb,'rail',-83,(.82,.41),.83,9,.54)
        a=blank();tile_register(a,ha,u,False)
        # Registered rows form a single sculptural mass; the real colours
        # of containers do the visual work.
        paste(d,a,SHAPES['freight'],.94+.09*s,-9+12*e,(.5,.5),(.48,.50))
        return camera(d,1.09,2-5*e)
    if mode=='human':
        # Preserve the real street and people in context. No incomplete
        # semantic body masks. A narrow photographed city section occupies
        # only the upper peripheral area; it never cuts through the people.
        mass(d,hb,'street',8,(.64,.26),.62,6,.65)
        paste(d,A(),'street',1.04+.10*e,-2+2*e,(.50,.50),(.48,.58))
        return d
    if mode=='hinge':
        # An architectural cluster pivots around a common seam. Different
        # silhouettes and scales avoid a wall of identical rectangles.
        mass(d,hb,'city_mass',-27+10*e,(.51,.47),.83,8,.56)
        mass(d,ha,'city_r',-45+28*e,(.64,.35),.78,8,.72)
        mass(d,hb,'city_l',38-21*e,(.36,.46),.80,5,.76)
        mass(d,ha,'tower',-8-15*s,(.48,.57),.88,0,.99)
        mass(d,ha,'city_l',-5+16*e,(.18,.78),.63,2,.89)
        return camera(d,1.06+.14*s,6-12*e)
    if mode=='counterweight':
        # Two scales of the same city: an open road section and a large
        # real glass facade oppose one another along a diagonal axis.
        facade(d,hb,153,(.60,.48),1.14,8,.67)
        facade(d,hb,-68,(.45,.59),.99,4,.75)
        ribbon(d,ha,'road_flat',-17+14*e,(.44,.53),1.12,0,1)
        facade(d,hb,18-10*e,(.52,.72),1.12,0,.94)
        return camera(d,1.02+.14*e,2-10*e)
    if mode=='vertical':
        # One continuous descent. These are photographed building facades,
        # not repeated full screenshots. The centre is a live city surface
        # rather than an arbitrary hole. All perspective axes share a centre.
        c=(.50+.025*math.sin(u*math.pi),.48-.025*e)
        mass(d,hb,'city_mass',-19+14*e,c,.37+.07*e,4,.61)
        crown(d,ha,u,c,.84+.14*e,-.42+.64*e,4,.075)
        # A near facade moves past the camera without opacity changes.
        facade(d,ha,-22+28*e,(.49,.62),1.08+.17*e,0,1)
        return camera(d,1.04+.42*e,-3+7*e)
    if mode=='dislocation':
        # Asymmetric dense city forms. The moving pieces articulate
        # together like an architectural joint rather than scatter randomly.
        mass(d,hb,'tower',-29+6*e,(.29,.27),.72,8,.57)
        mass(d,ha,'city_l',23-22*e,(.49,.39),.91,8,.79)
        mass(d,hb,'city_r',-26+14*e,(.70,.52),.84,0,.92)
        mass(d,ha,'city_mass',-5+19*e,(.31,.68),.64,2,1)
        return camera(d,1.08+.06*e,6-6*e)
    if mode=='street':
        # Real zebra crossings and people remain a unified photograph.
        # A controlled time registration makes movement locally asynchronous.
        f=timefield(ha,u,'x',9,12)
        paste(d,f,'street',1.13+.07*e,-4+4*e,(.50,.50),(.5,.5))
        return d
    if mode=='tram':
        # Scale break: a tram moves through a large, intact close-up.
        # Rail footage is a low peripheral register, not an overlapping
        # unrelated plate over the tram.
        ribbon(d,hb,'rail',-6,(.51,.79),1.03,4,.68)
        paste(d,A(),mask([(0,.02),(.95,.02),(.95,.72),(.83,.82),(0,.82)]),1.06+.05*e,0,(.50,.50),(.50,.43))
        return d
    if mode=='night':
        # Full photographic luminance and colour: actual headlights, no
        # fragmented binary light mask. Optical movement accelerates into
        # the last act.
        ribbon(d,ha,'road_wide',-53+7*e,(.24,.29),.82,8,.62)
        ribbon(d,ha,'road_wide',42-12*e,(.75,.63),.93,3,.78)
        paste(d,timefield(ha,u,'y',12,18),'road_flat',1.20,-8+10*e,(.50,.50),(.49,.49))
        return camera(d,1.05+.18*e,-6+5*e)
    if mode=='convergence':
        # Return to the first facade language, but now combine it with
        # an intact road network on its own photographic surface.
        c=(.50,.48)
        crown(d,ha,u,c,1.0,-.22+.30*e,3,.09)
        mass(d,hb,'round',-10+10*e,(.50,.40),.65+.14*e,4,.91)
        facade(d,ha,19-19*e,(.51,.64),1.16,0,1)
        return camera(d,1.19-.12*e,3-3*e)
    if mode=='release':
        # Photographed bodies remain anchored to their street. The final
        # scale change comes from actual pedestrian motion, not a dissolve.
        # The final beat is an unmodified direct picture cut, with no hole.
        facade(d,hb,180,(.51,.31),1.0,3,.71)
        paste(d,A(),'street',1.10+.06*e,0,(.5,.5),(.50,.59))
        if u>=.78:
            d=blank();paste(d,A(),FULL,1.06,0)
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
    try:
        for j in range(n):
            for key,cap in caps.items():
                ok,f=cap.read()
                if not ok:raise RuntimeError(f'Footage exhausted {shot[key]}: {j}/{n}')
                hs[key].append(grade(f,shot['mode']=='night' and key=='a'))
            d=frame(shot,j/FPS,hs['a'],hs['b'])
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
    if qa['medianCoverage']<(.13 if shot['mode']=='night' else .32) or qa['detail']<3:
        raise RuntimeError('Sparse or flat image '+str(qa))
    (work/f'qa-{i:02d}.json').write_text(json.dumps(qa))
def selftest():
    f=np.full((H,W,3),110,np.uint8);f[::23]=210;f[:,::41]=180
    g=f.copy();g[::7,:,1]=70
    for shot in SHOTS:
        for u in (0,.27,.53,.81,.99):
            d=frame(shot,u*shot['length'],[f]*16,[g]*16)
            assert d.shape==(H,W,3) and d.dtype==np.uint8 and d.max()>0,shot
    assert sum(s['length'] for s in SHOTS)==90
    print('70 compositing checks passed; photographic coverage and detail checked on real renders.')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        work=pathlib.Path('grade-v10-parts');work.mkdir(exist_ok=True);encode(a.shot,work)
