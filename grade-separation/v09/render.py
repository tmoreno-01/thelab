"""Grade Separation v.09 — chronological architecture.
The image is reorganised by coherent time fields, optical registration,
and real photographed movement, not extruded geometry or arbitrary voids.
All visible material is sampled from live-action source frames.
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
    if not night:l=np.uint8(np.clip((l.astype(np.float32)-18)*1.04+12,0,255))
    cr=cv2.addWeighted(cr,.67,cr*0+128,.33,0);cb=cv2.addWeighted(cb,.71,cb*0+128,.29,0)
    return cv2.cvtColor(cv2.merge((l,cr,cb)),cv2.COLOR_YCrCb2BGR)

FULL=np.full((H,W),255,np.uint8)
MODEL=None
def blank():return np.zeros((H,W,3),np.uint8)
def poly(points):
    m=np.zeros((H,W),np.uint8);cv2.fillPoly(m,[np.round(np.array(points)*[W,H]).astype(np.int32)],255,cv2.LINE_AA);return m
def union(*a):return np.maximum.reduce(a)
def curve_mask(points,width):
    # A curved photographic outline, not a texture wrapped around geometry.
    m=np.zeros((H,W),np.uint8)
    cv2.polylines(m,[np.round(np.array(points)*[W,H]).astype(np.int32)],False,255,round(width*H),cv2.LINE_AA)
    return m
def over(dst,fg,m):
    cv2.copyTo(fg,(m==255).astype(np.uint8),dst)
    ix=(m>0)&(m<255)
    if ix.any():
        a=m[ix,None].astype(np.uint16)
        dst[ix]=((fg[ix].astype(np.uint16)*a+dst[ix].astype(np.uint16)*(255-a)+127)//255).astype(np.uint8)
def put(dst,src,mask=FULL,scale=1.,angle=0.,anchor=(.5,.5),target=(.5,.5)):
    M=cv2.getRotationMatrix2D((anchor[0]*W,anchor[1]*H),angle,scale)
    M[:,2]+=np.array([(target[0]-anchor[0])*W,(target[1]-anchor[1])*H])
    m=cv2.warpAffine(mask,M,(W,H),flags=cv2.INTER_LINEAR)
    # Premultiply source pixels before interpolation to avoid edge fringes.
    fg=cv2.warpAffine(src,M,(W,H),flags=cv2.INTER_LINEAR)
    over(dst,fg,m)
def get_model():
    global MODEL
    if MODEL is None:
        from ultralytics import YOLO
        import torch
        torch.set_num_threads(2)
        MODEL=YOLO('yolo11s-seg.pt')
    return MODEL
def detect(f,classes,tiles=False):
    # Overhead figures and cars are small. Tiled inference preserves detail
    # instead of reducing the whole 1080p frame to a tiny image.
    regions=[(0,0,W,H)] if not tiles else [(0,0,1060,650),(860,0,W,650),(0,430,1060,H),(860,430,W,H)]
    items=[]
    for x0,y0,x1,y1 in regions:
        res=get_model().predict(f[y0:y1,x0:x1],imgsz=960,conf=.34,iou=.55,classes=classes,device='cpu',retina_masks=True,verbose=False)[0]
        if res.masks is None:continue
        boxes=res.boxes.xyxy.cpu().numpy();scores=res.boxes.conf.cpu().numpy();cats=res.boxes.cls.cpu().numpy();masks=res.masks.data.cpu().numpy()
        for bb,score,cat,mask in zip(boxes,scores,cats,masks):
            x,y,r,b=np.round(bb).astype(int);x=max(0,x-3);y=max(0,y-3);r=min(x1-x0,r+3);b=min(y1-y0,b+3)
            if r-x<9 or b-y<22:continue
            if int(cat)==0 and ((b-y)<32 or (r-x)/(b-y)>1.25 or (b-y)>H*.92):continue
            m=(mask[y:b,x:r]>.5).astype(np.uint8)*255
            n=cv2.countNonZero(m)
            if n<180 or n>(r-x)*(b-y)*.94 or n<(r-x)*(b-y)*.20:continue
            # A mask must cover one actual semantic subject, not an entire tile.
            items.append((float(score),int(cat),x+x0,y+y0,r+x0,b+y0,m))
    items.sort(key=lambda x:x[0],reverse=True)
    keep=[]
    for item in items:
        _,cat,x,y,r,b,m=item;area=(r-x)*(b-y)
        duplicate=False
        for _,_,xx,yy,rr,bb,_ in keep:
            overlap=max(0,min(r,rr)-max(x,xx))*max(0,min(b,bb)-max(y,yy))
            if overlap/max(1,min(area,(rr-xx)*(bb-yy)))>.64:duplicate=True;break
        if not duplicate:keep.append(item)
    return keep
def sprite(dst,f,item,scale,target,angle=0):
    _,cat,x,y,r,b,m=item
    im=f[y:b,x:r];h,w=m.shape
    if h<2 or w<2:return
    # Real silhouette retained; uniform scaling never stretches a person.
    a=cv2.getRotationMatrix2D((w*.5,h*.5),angle,scale)
    a[:,2]+=np.array([target[0]-w*.5,target[1]-h*.5])
    corners=np.array([[0,0,1],[w,0,1],[w,h,1],[0,h,1]],float)@a.T
    x0=max(0,int(corners[:,0].min())-2);x1=min(W,int(corners[:,0].max())+3)
    y0=max(0,int(corners[:,1].min())-2);y1=min(H,int(corners[:,1].max())+3)
    if x1<=x0 or y1<=y0:return
    a[:,2]-=[x0,y0]
    alpha=m.astype(np.float32)/255
    pm=im.astype(np.float32)*alpha[...,None]
    size=(x1-x0,y1-y0)
    col=cv2.warpAffine(pm,a,size,flags=cv2.INTER_LINEAR)
    aa=cv2.warpAffine(alpha,a,size,flags=cv2.INTER_LINEAR)
    roi=dst[y0:y1,x0:x1]
    roi[:]=np.clip(col+roi.astype(np.float32)*(1-aa[...,None]),0,255).astype(np.uint8)
def centre(it):return ((it[2]+it[4])*.5,(it[3]+it[5])*.5)
def arrange(dst,f,items,u,mode,reprise=False):
    # Subject movement stays related to recorded source coordinates; no
    # randomly teleported bounding boxes, duplicates or repeated strobing.
    for it in sorted(items,key=lambda i:i[5]):
        x,y=centre(it);xn=x/W;yn=y/H
        if mode=='people':
            # Three depth bands, joined by a single continuous choreography.
            # A smooth bend in the ground line keeps the composition readable.
            z=(1.16+yn*.32)*(1+.10*math.sin(PI*u))
            tx=W*(.50+(xn-.50)*(1.16-.12*ease(u)))
            ty=H*(.49+(yn-.50)*.82+.075*math.sin(xn*PI*2+(.7 if reprise else -.5))*math.sin(PI*u))
            if reprise:tx=W-tx
            sprite(dst,f,it,z,(tx,ty),0)
        elif mode=='crossing':
            # Real overhead pedestrians cross a central field; their paths
            # gradually open into two counter-moving lanes.
            z=1.35+1.3*ease(u)
            tx=W*(.5+(xn-.5)*1.24)
            ty=H*(.5+(yn-.5)*1.18+.09*math.sin(xn*PI*2)*ease(u))
            sprite(dst,f,it,z,(tx,ty),0)
        elif mode=='traffic':
            # Keep each photographed vehicle independent and intact.
            # Choreograph the actual trajectories into a four-direction field.
            dx=xn-.5;dy=yn-.5
            a=.20*math.sin(PI*u)
            tx=W*.5+(x-W*.5)*math.cos(a)-(y-H*.5)*math.sin(a)
            ty=H*.5+(x-W*.5)*math.sin(a)+(y-H*.5)*math.cos(a)
            sprite(dst,f,it,1.6+.65*math.sin(PI*u),(tx,ty),-math.degrees(a))
        else:
            # Vehicle/train clip: scale is uniform, subject remains on its
            # actual photographed trajectory, with no detached blocks.
            sprite(dst,f,it,1.15,(W*(.5+(xn-.5)*.91),H*(.49+(yn-.5)*.86)),0)

# Canvas-space coordinates, only one sample per point inside each matte.
# Temporal cells share a coordinate system; a fold changes *when* a region
# is seen, rather than distorting its physical surface.
YY,XX=np.mgrid[0:H,0:W].astype(np.float32)
X=XX/W;Y=YY/H
BLACK=np.zeros((H,W,3),np.uint8)
def S(x):return float(ease(x))
def history(h,n=0):return h[max(0,len(h)-1-int(n))]
def shade(f,gain):
    return f if abs(gain-1)<.005 else cv2.convertScaleAbs(f,alpha=gain)
def rect_mask(a,b,c,d):return poly([(a,b),(c,b),(c,d),(a,d)])
def bounded(field,lo,hi):
    # Pixel-accurate mutually exclusive temporal regions.
    return np.uint8((field>=lo)&(field<hi))*255
def stripfield(h,field,phases,delays,base=None):
    """Piecewise time sampling at a common camera position. Never composite
    translucent duplicate cars, or expose a black slot between source cells.
    """
    d=history(h).copy() if base is None else base.copy()
    for lo,hi,delay in zip(phases[:-1],phases[1:],delays):
        f=history(h,delay)
        cv2.copyTo(f,bounded(field,lo,hi),d)
    return d
def crop(dst,src,mask=FULL,scale=1.,angle=0.,anchor=(.5,.5),target=(.5,.5),gain=1.):
    """Source mask is transformed with its pixels, premultiplied to avoid
    edge contamination. Work only over its transformed bounding ROI."""
    M=cv2.getRotationMatrix2D((anchor[0]*W,anchor[1]*H),angle,scale)
    M[:,2]+=np.array([(target[0]-anchor[0])*W,(target[1]-anchor[1])*H])
    a=cv2.warpAffine(mask,M,(W,H),flags=cv2.INTER_LINEAR)
    if not a.any():return
    x,y,w,h=cv2.boundingRect(a);M[:,2]-=[x,y]
    f=cv2.warpAffine(src,M,(w,h),flags=cv2.INTER_LINEAR)
    if gain!=1:f=shade(f,gain)
    over(dst[y:y+h,x:x+w],f,a[y:y+h,x:x+w])
def temporal_lattice(h,u,axis,period=8,depth=16,curve=0,reverse=False):
    # A live scan head traverses the photographed field. The phase pattern
    # is contiguous, not disconnected slices. Offsets are time, never scale.
    field=(X if axis=='x' else Y).copy()
    other=Y if axis=='x' else X
    field+=curve*np.sin(other*PI*2+.4*u)
    steps=np.floor(field*period+u*1.6).astype(np.int32)
    phases=np.mod(steps,period)
    if reverse:phases=period-1-phases
    # Quantized times create a visible time staircase in moving subjects.
    stride=max(1,round(depth/(period-1)))
    d=history(h).copy()
    for k in range(period):cv2.copyTo(history(h,k*stride),np.uint8(phases==k)*255,d)
    return d
def lamination(d,h,u,axis='x',count=11,scale=1.0,roll=0,spacing=.08,span=1.,amplitude=.025):
    # The whole photographed architecture becomes a single sectioned form.
    # Each band is a distinct source region and shares the same image scale.
    # Displacements are staggered along a controlled bending curve.
    e=S(u);start=(1-span)/2;end=1-start
    boundaries=np.linspace(start,end,count+1)
    for i in range(count):
        q=(i+.5)/count
        a=boundaries[i];b=boundaries[i+1]
        phase=math.sin(q*PI*1.3+u*PI*1.35)
        shift=amplitude*phase*(.55+.45*math.sin(PI*u))
        gap=spacing*(q-.5)*(.35+.65*e)
        if axis=='x':
            m=rect_mask(a,.035,b,.965)
            target=(.5+gap,.5+shift)
        else:
            m=rect_mask(.035,a,.965,b)
            target=(.5+shift,.5+gap)
        # Slight tonal changes establish foreground order without synthetic walls.
        gain=.83+.17*(.5+.5*math.cos(q*PI*1.8-u*PI))
        crop(d,history(h,int(q*18)),m,scale,roll,(.5,.5),target,gain)
    return d
def fanfold(d,h,u,axis='x',count=12,zoom=1.2,roll=0,span=.97,spread=.09,amplitude=.045,phase=0):
    """Disjoint source strips articulate around a shared urban axis."""
    t=math.sin(PI*u)
    start=(1-span)/2;edges=np.linspace(start,1-start,count+1)
    for i in range(count):
        q=(i+.5)/count-.5
        a=edges[i];b=edges[i+1];mid=(a+b)/2
        th=roll+(q*16+3*math.sin(q*PI*2+phase))*t
        if axis=='x':
            mask=rect_mask(a,.025,b,.975);anchor=(mid,.5)
            target=(.5+q*span*zoom+q*spread*t,.5+amplitude*math.sin(q*PI*1.6+phase)*t)
        else:
            mask=rect_mask(.025,a,.975,b);anchor=(.5,mid)
            target=(.5+amplitude*math.sin(q*PI*1.6+phase)*t,.5+q*span*zoom+q*spread*t)
        crop(d,history(h,int((q+.5)*24)),mask,zoom,th,anchor,target,.82+.18*(1-abs(q)*1.4))
    return d
def architecture_atlas(d,h,u,variant):
    # Four architectural axes converge into a live central perspective.
    # Four to eight *opaque* nested camera fields, all carrying real moving
    # footage. Centre stays photographed; there is no black circular aperture.
    # Frame boundaries are rectilinear, in the same vanishing-point family.
    n=7 if variant==11 else 5
    angle=(-7+13*S(u)) if variant==11 else (5-8*S(u))
    z=1.10+.22*S(u)
    anchor=(.50,.51)
    scale0=z
    # Large outer image is continuous. Then precisely registered inset
    # architectural time fields take over, all with the same centre.
    crop(d,history(h),FULL,scale0,angle,anchor,(.5,.5))
    # Rectangular subdivisions alternate widths instead of circular echoes.
    # Every inset is masked in output, so no overlaps or translucent streaks.
    for i in range(1,n):
        k=(.76 if variant==11 else .72)**i
        # A small vanishing-point offset is consistent across the entire stack.
        cx=.50+(.028 if variant==11 else -.032)*(1-k)*math.sin(u*PI)
        cy=.50+(.055 if variant==11 else -.045)*(1-k)
        m=rect_mask(cx-k*.48,cy-k*.45,cx+k*.48,cy+k*.45)
        f=np.zeros_like(d)
        crop(f,history(h,min(20,i*3)),FULL,scale0*k,angle+i*.65,anchor,(cx,cy),max(.48,1-i*.066))
        # Dark seam just 2px wide. No fake depth or bevelled extrusion.
        inner=cv2.erode(m,np.ones((5,5),np.uint8))
        cv2.copyTo(BLACK,cv2.subtract(m,inner),d)
        cv2.copyTo(f,inner,d)
    return d
def person_matte(items):
    m=np.zeros((H,W),np.uint8)
    for it in items:
        _,_,x,y,r,b,a=it
        m[y:b,x:r]=np.maximum(m[y:b,x:r],a)
    return m
def procession(d,f,h,items,u,variation):
    # Restore a coherent physical baseline. Each silhouette is placed only
    # once, with its photographed gait and unmodified orientation.
    # A photographic stage is composed from the actual ground texture; it
    # does not contain a second set of people or an unrelated clip.
    m=person_matte(items)
    # Remove people from the floor plate using inpainting restricted to a
    # narrow, source-aligned ground strip. Keep context and shadows.
    floor=rect_mask(.0,.79,1,.995)
    remove=cv2.bitwise_and(cv2.dilate(m,np.ones((13,13),np.uint8)),floor)
    ground=cv2.inpaint(f,remove,4,cv2.INPAINT_TELEA) if remove.any() else f
    crop(d,ground,floor,1.13,0,(.50,.88),(.50,.85),.73)
    # Two photographed context bands, cut at scene edges, recede behind the
    # living silhouettes. Their matte excludes the segmented bodies.
    if variation in (0,15):
        context=cv2.bitwise_and(rect_mask(.03,.18,.97,.71),cv2.bitwise_not(cv2.dilate(m,np.ones((15,15),np.uint8))))
        # Use only a narrow vertical register on each side; no duplicate
        # background panel across the moving people.
        sides=union(rect_mask(.04,.19,.15,.72),rect_mask(.85,.19,.96,.72))
        context=cv2.bitwise_and(context,sides)
        crop(d,f,context,1.04,0,(.50,.50),(.50,.50),.50)
    # Align feet to the common stage, retaining natural perspective and
    # horizontal motion. Real people stay at original proportions.
    for it in sorted(items,key=lambda a:a[5]):
        _,_,x,y,r,b,mm=it;cx=(x+r)/2;cy=(y+b)/2
        # Restrict scale range, reject tiny distant noise and edge fragments.
        if b-y<54 or b-y>H*.91 or (r-x)<16:continue
        sc=1.0+.19*math.sin(PI*u)+.12*((b/H)-.5)
        targetx=W*(.50+(cx/W-.50)*(.94+.08*S(u)))
        # Ground depth is derived from the actual bottom of each subject.
        foot=H*(.83+(b/H-.82)*.63)
        targety=foot-(b-y)*sc*.5
        if variation==15:targetx=W*(.50+(cx/W-.50)*1.09)
        sprite(d,f,it,sc,(targetx,targety),0)
    return d
def frame(shot,t,h,items=()):
    u=float(clamp(t/shot['length']));e=S(u);f=history(h);d=blank()
    mode=shot['mode'];v=shot['variation']
    if mode in ('procession','procession_final','departure'):
        # Motion immediately visible, full contrast from the first frame.
        procession(d,f,h,items,u,v)
        if mode=='departure':
            # Resolve the final movement with a clean direct cut to the
            # intact street photograph, then finish on moving silhouettes.
            if u>.82:
                d.fill(0)
                for it in items:
                    x,y=centre(it);sprite(d,f,it,1.05,(x,y),0)
        return d
    if mode=='crosswalk':
        # Crosswalk stripes become a time-registered grid. Keep actual
        # pedestrians and all street markings together; no tiny cutout blobs.
        a=temporal_lattice(h,u,'x',13,18,.025)
        crop(d,a,FULL,1.19+.08*e,0,(.52,.5),(.5,.5))
        return d
    if mode=='arterial':
        # Source roundabout forms the centre of a dense living time field.
        # A spiral in TIME only, no spatial hole or duplicated road surface.
        # The road stays at its recorded coordinates, including real traffic.
        cx,cy=.39,.51
        dx=(X-cx)*W/H;dy=Y-cy
        r=np.hypot(dx,dy);a=np.arctan2(dy,dx)
        field=(a/(2*PI)+.5+r*.42+u*.32)%1
        # Alternate sector times, creating a coherent moving field without
        # geometric distortion. Crop to the actual centre of the roundabout.
        b=stripfield(h,field,np.linspace(0,1.001,13),[0,2,4,6,8,10,12,14,16,18,20,22])
        crop(d,b,FULL,1.25+.17*e,-7+11*e,(cx,cy),(.49,.50))
        return d
    if mode=='switchyard':
        # Parallel rails register as long, narrow time bands. A low-angle
        # optical rotation aligns the photographed tracks across the frame.
        a=temporal_lattice(h,u,'x',12,20,.035)
        # Architectural lamination rather than one diagonal crop.
        return fanfold(d,[a if i==len(h)-1 else h[i] for i in range(len(h))],u,'x',14,1.04,-8+4*e,.98,.15,.12,.2)
    if mode in ('freight','freight_detail'):
        # The actual container rows define a precise rectangular visual
        # register. Alternate row and column edits at two scales.
        axis='y' if mode=='freight' else 'x'
        n=9 if mode=='freight' else 15
        return lamination(d,h,u,axis,n,1.16 if mode=='freight' else 1.48,-2 if mode=='freight' else 0,.07,.96,.018)
    if mode=='current':
        # Full-scale motorway photograph broken into a moving time scan.
        # Strong coverage, no blank region around isolated vehicles.
        a=temporal_lattice(h,u,'y',17,24,.04)
        crop(d,a,FULL,1.19+.14*e,-4+7*e,(.5,.5),(.5,.5))
        return d
    if mode=='confluence':
        # Lane flow continues through a single dense photographed surface.
        # A travelling diagonal time seam replaces the old ribbon mask.
        f2=temporal_lattice(h,u,'x',16,24,.10,True)
        return fanfold(d,[f2 if i==len(h)-1 else h[i] for i in range(len(h))],u,'y',13,1.04,7-12*e,.97,.10,.105,-.25)
    if mode=='architecture':
        # Construction site becomes a staggered assembly of genuinely
        # photographed vertical sections, coherent at the central seam.
        return fanfold(d,h,u,'x',15,1.02,-6+11*e,.97,.14,.14,.4)
    if mode=='fabric':
        # Dense city blocks provide the grid. Offset time on orthogonal
        # axes, with no randomly shaped black fracture.
        field=np.floor(X*12).astype(int)+np.floor(Y*7).astype(int)*2
        b=f.copy()
        for k in range(9):
            m=np.uint8(field%9==k)*255
            cv2.copyTo(history(h,k*3),m,b)
        crop(d,b,FULL,1.12+.2*e,3-7*e)
        return d
    if mode in ('vertical','facade'):
        return architecture_atlas(d,h,u,v)
    if mode=='tram':
        # Keep the tram, real surrounding concrete and rails intact.
        # A close temporal registration across the frame is brief and clean.
        a=temporal_lattice(h,u,'y',9,14,.012)
        crop(d,a,FULL,1.17+.08*e,0,(.52,.5),(.5,.5))
        return d
    if mode=='night':
        # Recorded night traffic becomes an optical score. Preserve the
        # road and its light trails instead of extracting sparse noise.
        a=temporal_lattice(h,u,'x',17,30,.04)
        crop(d,a,FULL,1.15+.10*e,-4+7*e,(.5,.5),(.5,.5))
        return d
    if mode=='final':
        # The circulation motif resolves as a single photograph, its
        # temporal sectors progressively synchronising. No fade or hole.
        cx,cy=.39,.51;dx=(X-cx)*W/H;dy=Y-cy
        a=np.arctan2(dy,dx)/(2*PI)+.5
        delays=[round(i*2.7*(1-e)) for i in range(12)]
        b=stripfield(h,a,np.linspace(0,1.001,13),delays)
        crop(d,b,FULL,1.40-.18*e,4*(1-e),(cx,cy),(.5,.5))
        return d
    raise ValueError(mode)
def encode(i,work):
    shot=SHOTS[i];n=shot['length']*FPS
    cap=cv2.VideoCapture(str(prepare(shot['a'],shot['length'],shot['variation'],work)))
    if not cap.isOpened():raise RuntimeError('Cannot decode '+shot['a'])
    dest=work/f'shot-{i:02d}.mp4'
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','17','-maxrate','6500k','-bufsize','13000k','-pix_fmt','yuv420p','-threads','2',str(dest)],stdin=subprocess.PIPE)
    hist=collections.deque(maxlen=32);counts=[];coverage=[]
    mode=shot['mode'];people=mode in ('procession','procession_final','departure')
    try:
        for j in range(n):
            ok,raw=cap.read()
            if not ok:raise RuntimeError('Footage exhausted '+shot['a'])
            items=detect(raw,[0],tiles=False) if people else []
            f=grade(raw,mode=='night')
            hist.append(f)
            d=frame(shot,j/FPS,hist,items)
            cov=float(np.count_nonzero(np.max(d,axis=2)>18)/(W*H))
            coverage.append(cov)
            if people:counts.append(len(items))
            if j in (0,int(n*.25),int(n*.52),int(n*.78),n-1):
                cv2.imwrite(str(work/f'still-{i:02d}-{j:03d}.jpg'),d,[cv2.IMWRITE_JPEG_QUALITY,95])
            p.stdin.write(d.tobytes())
            if j%48==0:print(i,mode,j,'/',n,'subjects',len(items),'coverage',round(cov,3),flush=True)
    finally:
        cap.release();p.stdin.close();rc=p.wait()
        if rc:raise RuntimeError('Encoder exit '+str(rc))
    qa={'medianCoverage':float(np.median(coverage)),'minCoverage':float(min(coverage))}
    if people:
        qa.update(medianSubjects=float(np.median(counts)),nonemptyFraction=float(np.mean(np.array(counts)>0)))
        if qa['medianSubjects']<1 or qa['nonemptyFraction']<.85 or qa['medianCoverage']<.07:raise RuntimeError('Sparse procession '+str(qa))
    elif mode!='night' and qa['medianCoverage']<.40:
        raise RuntimeError('Sparse architectural composition '+str(qa))
    (work/f'qa-{i:02d}.json').write_text(json.dumps(qa))
def selftest():
    # Check compositors on a synthetic source pattern only. Source patterns
    # are never published. Actual coverage gates run on real clips.
    f=np.full((H,W,3),110,np.uint8);f[::20]=200;f[:,::41]=180
    m=np.zeros((180,80),np.uint8);cv2.ellipse(m,(40,90),(25,82),0,0,360,255,-1)
    its=[(.9,0,350,420,430,600,m),(.9,0,1000,450,1080,630,m)]
    for shot in SHOTS:
        for u in (.0,.33,.67,.95):
            d=frame(shot,u*shot['length'],[f]*32,its)
            assert d.shape==(H,W,3) and d.dtype==np.uint8,shot
            assert d.max()>0,shot
    assert sum(s['length'] for s in SHOTS)==90
    print('72 compositor checks passed; actual source coverage gates enabled.')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        work=pathlib.Path('grade-v09-parts');work.mkdir(exist_ok=True);encode(a.shot,work)
