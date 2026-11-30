"""Grade Separation v.07: a 90-second optical film.
No foreign layers, repeated photographs, extrusions, blended transitions or
stretched video planes. Each pixel has at most one source sample per frame.
The only exception is antialiasing at a 1-pixel photographic matte edge.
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
    # The reference has a restrained, dark photographic tonal register.
    # Preserve highlight contrast while lowering bright grass and concrete.
    if not night:l=np.uint8(np.clip(l.astype(np.float32)*.86+4,0,255))
    cr=cv2.addWeighted(cr,.67,cr*0+128,.33,0);cb=cv2.addWeighted(cb,.71,cb*0+128,.29,0)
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

# Image-space inverse maps. Coordinates use physical pixels so a circle
# remains circular on a widescreen canvas. Every effect is a continuous
# sample of one photograph; there are no repeated image tiles.
YY,XX=np.mgrid[0:H,0:W].astype(np.float32)
def smooth01(x):
    x=np.clip(x,0,1);return x*x*(3-2*x)
def camera_map(z=1,roll=0,anchor=(.5,.5),target=(.5,.5)):
    x=XX-target[0]*W;y=YY-target[1]*H
    a=np.deg2rad(roll);c=np.cos(a);s=np.sin(a)
    return ((c*x-s*y)/z+anchor[0]*W).astype(np.float32),((s*x+c*y)/z+anchor[1]*H).astype(np.float32)
def sample(src,mx,my):
    return cv2.remap(src,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
def hard_alpha(dst,m):
    # Coverage only at the actual contour. Never fade the photographic field.
    return ((dst.astype(np.uint16)*m.astype(np.uint16)[...,None]+127)//255).astype(np.uint8)
def contour(src,mx,my,mask):
    m=cv2.remap(mask,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
    return hard_alpha(sample(src,mx,my),m)
def polygon(points):
    return poly(points)
def optical_void(mx,my,centre,radius,opening,pull,twist=0,aspect=1,power=2):
    """One-to-one annular radial map outside the actual black aperture.
    At the outer boundary the displacement and its derivative are zero.
    It has no stacked copies, and never samples backwards through a car.
    """
    cx,cy=centre[0]*W,centre[1]*H
    dx=(mx-cx)/aspect;dy=my-cy
    r=np.hypot(dx,dy) if power==2 else (np.abs(dx)**power+np.abs(dy)**power)**(1./power)
    R=float(radius);inner=float(opening)
    span=max(1,R-inner)
    q=np.clip((r-inner)/span,0,1)
    # f(r)=r+pull*(1-q)^2, monotonic if pull < span/2.
    p=min(float(pull),span*.45)
    d=p*(1-q)**2
    rr=r+d
    angle=twist*(1-q)**2
    scale=rr/np.maximum(r,1e-5)
    ax=(dx*np.cos(angle)-dy*np.sin(angle))*scale
    ay=(dx*np.sin(angle)+dy*np.cos(angle))*scale
    active=(r<R)
    x=np.where(active,cx+ax*aspect,mx)
    y=np.where(active,cy+ay,my)
    # All source motion is retained. Only the optical opening is black.
    matte=np.uint8(np.rint(255*np.clip((r-inner)*.8+.5,0,1))) if inner>0 else FULL
    return x.astype(np.float32),y.astype(np.float32),matte
def wave_map(mx,my,axis,amplitude,phase,anchor=.5):
    """A smooth shear localised to a strip, not a set of torn picture panels.
    The inverse transform's displacement is continuous and bounded."""
    if axis=='x':
        v=(my/H-anchor);q=np.exp(-((v/.34)**4));return (mx+amplitude*q*np.sin(v*PI*2+phase)).astype(np.float32),my
    v=(mx/W-anchor);q=np.exp(-((v/.30)**4));return mx,(my+amplitude*q*np.sin(v*PI*2+phase)).astype(np.float32)
def fault_map(mx,my,width,amount):
    # A photographed urban section opens around an irregular central fault.
    # Left and right are disjoint parts of the SAME image, not unrelated clips.
    y=my/H
    centre=W*(.5+.047*np.sin(y*PI*1.8)-.025*np.sin(y*PI*3.4))
    d=mx-centre
    half=width*(.72+.28*np.cos((y-.5)*PI))
    gap=np.abs(d)-half
    # Each side slides outward from the original seam without scaling
    # or duplicating the underlying pixels. Displacement tapers at edges.
    shift=np.sign(d)*half*amount
    x=mx-shift
    matte=np.uint8(np.rint(255*np.clip(gap*.9+.5,0,1)))
    return x.astype(np.float32),my,matte
# Silhouettes traced against the source composition, based on the actual
# photographic contact sheets. Broad connected pieces preserve real curbs,
# rail direction and architectural vanishing lines.
JUNCTION=polygon([(.40,0),(.62,0),(.62,.345),(1,.345),(1,.675),(.64,.675),(.64,1),(.39,1),(.39,.675),(0,.675),(0,.345),(.40,.345)])
RAIL_FIELD=polygon([(0,.10),(.30,.17),(.69,.34),(1,.44),(1,.94),(.69,.80),(.30,.63),(0,.49)])
ROAD_FIELD=polygon([(0,.08),(.33,.08),(.72,.31),(1,.43),(1,.90),(.71,.78),(.31,.57),(0,.45)])
PORT_FIELD=polygon([(0,.12),(1,.12),(1,.87),(0,.87)])
CROSS_FIELD=polygon([(.02,.08),(.98,.08),(.98,.92),(.02,.92)])
def frame(shot,t,h):
    A=history(h,'a');mode=shot['mode'];u=float(np.clip(t/shot['length'],0,1));e=float(ease(u))
    # All cuts are editorial. No global exposure fades, wipes or second plate.
    if mode=='round':
        # A clear, immediately legible roundabout. Gradually introduce
        # an aperture INSIDE the grass island rather than a strip across it.
        cx,cy=.39,.51
        z=2.85-1.55*e
        mx,my=camera_map(z,-6*(1-e),(cx,cy),(.50,.50))
        q=float(ease(u))
        # Begin on the aperture itself, then reveal the intact traffic.
        # A monotonic radial map produces the rim from the surrounding
        # photograph, rather than repeating cars into the centre.
        mx,my,m=optical_void(mx,my,(cx,cy),H*.34,H*(.102-.028*q),H*(.115-.018*q),.075*(1-q),1.08)
        return hard_alpha(sample(A,mx,my),m)
    if mode=='junction':
        # An intact four-way road network. The black corners follow the
        # urban block silhouette, not a second competing photograph.
        mx,my=camera_map(1.14-.05*e,0,(.52,.51),(.50,.50))
        return contour(A,mx,my,JUNCTION)
    if mode=='road':
        # Low-frequency movement follows the photographed road diagonal.
        # Keep actual vehicles at source scale; no repeated road slices.
        mx,my=camera_map(1.22+.10*e,-11,(.49,.49),(.50,.50))
        mx,my=wave_map(mx,my,'x',18*e,PI*(u-.5))
        return contour(A,mx,my,ROAD_FIELD)
    if mode=='rail':
        # A measured view of an actual train and intact rails.
        mx,my=camera_map(1.23+.07*e,-12,(.50,.52),(.50,.50))
        return contour(A,mx,my,RAIL_FIELD)
    if mode=='port':
        # Let the container grid supply the composition. A small optical
        # push follows the real container aisles. No cuboids, no second footage.
        mx,my=camera_map(1.12+.12*e,0,(.50,.50),(.50,.50))
        return contour(A,mx,my,PORT_FIELD)
    if mode=='crossing':
        # Human movement carries the rhythm. No segmentation fragments:
        # pedestrians and markings remain in their original context.
        mx,my=camera_map(1.10+.18*e,0,(.58,.51),(.54,.50))
        return contour(A,mx,my,CROSS_FIELD)
    if mode=='fault':
        # One real construction scene opens like a fault line. Both sides
        # retain original perspective and continuous photographic motion.
        mx,my=camera_map(1.22+.08*e,0,(.50,.50),(.50,.50))
        q=float(ease((u-.12)/.72))
        mx,my,m=fault_map(mx,my,H*(.012+.085*q),1)
        return hard_alpha(sample(A,mx,my),m)
    if mode=='shaft':
        # The actual downward-looking facade supplies depth. One uninterrupted
        # camera journey, anchored to its real vanishing area. A bounded local
        # radial compression opens a deeper optical void without repeating roofs.
        cx,cy=.51,.44
        z=1.05+.72*e
        mx,my=camera_map(z,-3.5*(1-e),(cx,cy),(.50,.48))
        q=float(ease((u-.15)/.75))
        mx,my,m=optical_void(mx,my,(cx,cy),H*.35,H*(.018+.11*q),H*.10*q,0,.82,power=5)
        return hard_alpha(sample(A,mx,my),m)
    if mode=='release':
        # A true wide photographic view resets scale after the descent.
        # Straight cut to intact motorway photography, no frame overlays.
        mx,my=camera_map(1.04+.06*e,0,(.50,.53),(.50,.50))
        return sample(A,mx,my)
    if mode=='counter':
        # Asymmetry and real car flow. Restrict a continuous shear to the
        # shoulder; the surface remains a single coherent image.
        mx,my=camera_map(1.20+.08*e,0,(.48,.52),(.50,.50))
        mx,my=wave_map(mx,my,'y',24*math.sin(PI*u),u*PI,.50)
        return sample(A,mx,my)
    if mode=='night':
        # Same optical language, radically different photographed lighting.
        # Actual highlights remain intact; no artificial bloom or luminance fade.
        cx,cy=.51,.52
        mx,my=camera_map(1.12+.10*e,0,(cx,cy),(.50,.50))
        q=float(ease((u-.20)/.66))
        mx,my,m=optical_void(mx,my,(cx,cy),H*.31,H*(.006+.10*q),H*.11*q,.12*q)
        return hard_alpha(sample(A,mx,my),m)
    if mode=='final':
        # Return to the SAME circular photographic form, from another time
        # within the original footage. The aperture closes geometrically.
        cx,cy=.39,.51
        z=1.30+.12*e
        mx,my=camera_map(z,0,(cx,cy),(.50,.50))
        q=float(ease((u-.08)/.62))
        mx,my,m=optical_void(mx,my,(cx,cy),H*.28,H*(.007+.082*q),H*.10*q,-.075*q,1.08)
        result=hard_alpha(sample(A,mx,my),m)
        if u>.88:
            # An opaque contour contracts onto the already-established void.
            # The frame remains full contrast until it is occluded.
            k=float(ease((u-.88)/.09));radius=H*(1.15*(1-k))
            r=np.hypot(XX-.50*W,YY-.50*H)
            shutter=np.uint8(np.rint(255*np.clip((radius-r)*.8+.5,0,1)))
            result=hard_alpha(result,shutter)
        return result
    raise ValueError(mode)
def encode(i,work):
    shot=SHOTS[i];n=shot['length']*FPS
    cap=cv2.VideoCapture(str(prepare(shot['a'],shot['length'],shot['variation'],work)))
    if not cap.isOpened():raise RuntimeError('Could not decode '+shot['a'])
    dest=work/f'shot-{i:02d}.mp4'
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','17','-maxrate','6500k','-bufsize','13000k','-pix_fmt','yuv420p','-threads','2',str(dest)],stdin=subprocess.PIPE)
    try:
        for j in range(n):
            ok,f=cap.read()
            if not ok:raise RuntimeError(f'Footage exhausted: {shot["a"]} at {j}/{n}')
            d=frame(shot,j/FPS,{'a':[grade(f,shot['mode']=='night')]})
            if j in (0,int(n*.25),int(n*.52),int(n*.78),n-1):
                cv2.imwrite(str(work/f'still-{i:02d}-{j:03d}.jpg'),d,[cv2.IMWRITE_JPEG_QUALITY,95])
            p.stdin.write(d.tobytes())
            if j%48==0:print(i,shot['mode'],j,'/',n,flush=True)
    finally:
        cap.release();p.stdin.close();c=p.wait()
        if c:raise RuntimeError('Encoder exit '+str(c))
def selftest():
    f=np.full((H,W,3),128,np.uint8)
    for x in range(0,W,75):cv2.line(f,(x,0),(x,H),(200,200,200),3)
    for y in range(0,H,60):cv2.line(f,(0,y),(W,y),(80,80,80),3)
    for s in SHOTS:
        for u in (0,.25,.52,.78,.95):
            d=frame(s,u*s['length'],{'a':[f]})
            assert d.shape==(H,W,3) and d.dtype==np.uint8
            if not (s['mode']=='final' and u>.9):assert np.count_nonzero(d)>10000,s['mode']
    # The radial map is strictly monotone throughout the active domain;
    # no folds or repeated-source rings can occur.
    for hole in (5,80,120):
        R=350;p=min(130,(R-hole)*.45)
        x=np.linspace(hole,R,1000);mapped=x+p*(1-(x-hole)/(R-hole))**2
        assert np.all(np.diff(mapped)>0)
    assert sum(s['length'] for s in SHOTS)==90
    assert all('b' not in s and s['transition']=='cut' for s in SHOTS)
    print('60 frame samples, source exclusivity, exact timeline and monotone optical mapping validated.')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--group',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        work=pathlib.Path('grade-v07-parts');work.mkdir(exist_ok=True)
        if a.group is not None:
            for i in range(a.group*2,min(len(SHOTS),a.group*2+2)):encode(i,work)
        else:encode(a.shot,work)
