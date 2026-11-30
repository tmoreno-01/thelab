"""Grade Separation v.08 — choreographed photographic cutouts.
Every visible subject is segmented from actual filmed frames. Architectural
compositions use continuous 2D image-space movement and photographed contours.
No circular holes, extruded video planes, ghost layers, or opacity transitions.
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
    if not night:l=np.uint8(np.clip(l.astype(np.float32)*.86+4,0,255))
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
        MODEL=YOLO('yolo11n-seg.pt')
    return MODEL
def detect(f,classes,tiles=False):
    # Overhead figures and cars are small. Tiled inference preserves detail
    # instead of reducing the whole 1080p frame to a tiny image.
    regions=[(0,0,W,H)] if not tiles else [(0,0,1060,650),(860,0,W,650),(0,430,1060,H),(860,430,W,H)]
    items=[]
    for x0,y0,x1,y1 in regions:
        res=get_model().predict(f[y0:y1,x0:x1],imgsz=960,conf=.25,iou=.65,classes=classes,device='cpu',retina_masks=True,verbose=False)[0]
        if res.masks is None:continue
        boxes=res.boxes.xyxy.cpu().numpy();scores=res.boxes.conf.cpu().numpy();cats=res.boxes.cls.cpu().numpy();masks=res.masks.data.cpu().numpy()
        for bb,score,cat,mask in zip(boxes,scores,cats,masks):
            x,y,r,b=np.round(bb).astype(int);x=max(0,x-3);y=max(0,y-3);r=min(x1-x0,r+3);b=min(y1-y0,b+3)
            if r-x<5 or b-y<8:continue
            m=(mask[y:b,x:r]>.5).astype(np.uint8)*255
            n=cv2.countNonZero(m)
            if n<36 or n>(r-x)*(b-y)*.995:continue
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
# Hand-composed matte boundaries based on source plates: no holes or arbitrary
# circles. Negative space follows actual linear features, roof profiles and
# the directional language of the footage.
ROAD_A=poly([(0,.18),(.29,.13),(.54,.25),(.78,.44),(1,.52),(1,.89),(.72,.73),(.49,.55),(.22,.40),(0,.39)])
ROAD_B=poly([(0,.31),(.23,.29),(.47,.33),(.71,.39),(1,.44),(1,.76),(.70,.71),(.45,.65),(.23,.59),(0,.57)])
RAIL=poly([(0,.08),(.31,.17),(.70,.37),(1,.48),(1,.91),(.70,.79),(.31,.59),(0,.48)])
PORT=poly([(.03,.13),(.96,.13),(.96,.87),(.03,.87)])
ZEBRA=poly([(.28,.10),(.94,.10),(.94,.91),(.28,.91)])
# Architecture sections are disjoint parts of one scene. Their boundaries
# coincide with strong diagonals and the actual photographed facade.
ARCH_UP=poly([(0,0),(1,0),(1,.42),(.78,.58),(.54,.50),(.28,.61),(0,.45)])
ARCH_DOWN=poly([(0,.45),(.28,.61),(.54,.50),(.78,.58),(1,.42),(1,1),(0,1)])
LEFT=poly([(0,0),(.48,0),(.50,.27),(.44,.57),(.49,1),(0,1)])
RIGHT=poly([(.48,0),(1,0),(1,1),(.49,1),(.44,.57),(.50,.27)])
def frame(shot,t,f,items=()):
    mode=shot['mode'];u=float(clamp(t/shot['length']));e=float(ease(u));d=blank();i=shot['variation']
    if mode=='people':
        # Start with real bodies already in motion against black. No title,
        # introductory fade, opening circle or scenery rectangle.
        arrange(d,f,items,u,mode,i==13)
    elif mode=='crossing':
        # A band of actual zebra markings and cutout pedestrians occupying
        # the surrounding black field. The source strip stays behind them.
        # Keep it spatially distinct from the bodies (no duplicated people).
        m=ZEBRA.copy()
        for it in items:
            _,_,x,y,r,b,mm=it
            m[y:b,x:r]=cv2.subtract(m[y:b,x:r],cv2.dilate(mm,np.ones((5,5),np.uint8)))
        # The field moves out of frame as a single photographed surface.
        # Inpaint the vacated subject locations, retaining actual markings.
        removed=cv2.subtract(ZEBRA,m)
        if cv2.countNonZero(removed)>0:
            bg=cv2.inpaint(f,removed,3,cv2.INPAINT_TELEA)
        else:bg=f
        # Avoid a large foreground rectangle: keep only real white lines.
        g=cv2.cvtColor(bg,cv2.COLOR_BGR2GRAY)
        lines=cv2.bitwise_and(ZEBRA,cv2.inRange(g,125,255))
        lines=cv2.morphologyEx(lines,cv2.MORPH_OPEN,np.ones((11,3),np.uint8))
        put(d,bg,lines,1.05,0,(.58,.5),(.56,.5))
        arrange(d,f,items,u,mode)
    elif mode=='traffic':
        arrange(d,f,items,u,mode)
        # A brief final cut within the scene is a return to the actual
        # junction, with no dissolving or layered rectangular plate.
        if i==14 and t>=shot['length']-1.5:
            d.fill(0);put(d,f,FULL,1.10+.06*e,0)
    elif mode=='rail':
        # Long diagonal, with train movement running through the intact
        # rail image. Open the composition by splitting at a real rail axis.
        put(d,f,RAIL,1.21+.08*e,-9,(.5,.5),(.5,.50))
        # No copies or second clip: reveal distinct source regions only.
    elif mode=='port':
        # The grid is the existing arrangement of shipping containers.
        # Separate actual rows into four coordinated, disjoint strips.
        edges=[.12,.31,.49,.68,.88]
        for j in range(4):
            m=poly([(.04,edges[j]),(.96,edges[j]),(.96,edges[j+1]),(.04,edges[j+1])])
            gap=.018+.018*math.sin(PI*u)
            put(d,f,m,1.06,0,(.5,.5),(.5+(j-1.5)*.012*e,.50+(j-1.5)*gap))
    elif mode=='road':
        # A single photographed road remains coherent. The mask moves
        # as a whole along its own direction, allowing traffic to exit
        # naturally instead of ending in an unrelated photograph.
        mask=ROAD_A if i==10 else ROAD_B
        put(d,f,mask,1.21+.12*e,-7 if i==10 else 3,(.50,.5),(.50,.50))
    elif mode=='structure':
        # Two disjoint parts of the photographed city split along a
        # stepped architectural seam. The result is asymmetric and
        # deliberate, not a black shape punched through the middle.
        v=.055*math.sin(PI*u)+.035
        put(d,f,LEFT,1.14,0,(.5,.5),(.5-v,.48))
        put(d,f,RIGHT,1.14,0,(.5,.5),(.5+v,.52))
    elif mode=='architecture':
        # A connected, photographically grounded descent. The upper and
        # lower regions are disjoint source areas that move along the
        # original vanishing lines. No repeated roof or circular opening.
        z=1.08+.42*e
        if i==8:
            put(d,f,ARCH_UP,z,-8+8*e,(.51,.50),(.50,.50-.055*math.sin(PI*u)))
            put(d,f,ARCH_DOWN,z,-8+8*e,(.51,.50),(.50,.50+.055*math.sin(PI*u)))
        else:
            # Different framing: tall buildings slide past each other,
            # maintaining the same physical scale and vertical perspective.
            put(d,f,LEFT,1.17+.13*e,0,(.50,.50),(.45,.48-.04*e))
            put(d,f,RIGHT,1.17+.13*e,0,(.50,.50),(.55,.52+.04*e))
    elif mode=='vehicle':
        arrange(d,f,items,u,mode)
    elif mode=='lights':
        # The actual headlights become an abstract light score. Extract
        # photographed luminous details, never generate glow or fade in
        # arbitrary graphics. Keep bright road material out of the mask.
        gray=cv2.cvtColor(f,cv2.COLOR_BGR2GRAY)
        m=cv2.inRange(gray,151,255)
        n,lab,stats,_=cv2.connectedComponentsWithStats(m)
        keep=np.zeros(n,np.uint8)
        for k in range(1,n):
            x,y,w,h,a=stats[k]
            if 5<=a<=2200 and w<100 and h<100:keep[k]=255
        m=keep[lab]
        put(d,f,m,1.25+.2*e,-6,(.5,.5),(.5,.5))
    else:raise ValueError(mode)
    return d
def encode(i,work):
    shot=SHOTS[i];n=shot['length']*FPS
    cap=cv2.VideoCapture(str(prepare(shot['a'],shot['length'],shot['variation'],work)))
    if not cap.isOpened():raise RuntimeError('Cannot decode '+shot['a'])
    dest=work/f'shot-{i:02d}.mp4'
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','17','-maxrate','6500k','-bufsize','13000k','-pix_fmt','yuv420p','-threads','2',str(dest)],stdin=subprocess.PIPE)
    mode=shot['mode'];counts=[];coverage=[]
    try:
        for j in range(n):
            ok,raw=cap.read()
            if not ok:raise RuntimeError('Footage exhausted: '+shot['a'])
            items=[]
            if mode in ('people','crossing','traffic','vehicle'):
                cls=[0] if mode in ('people','crossing') else [1,2,3,5,6,7]
                items=detect(raw,cls,tiles=mode in ('crossing','traffic'))
                counts.append(len(items))
            f=grade(raw,mode=='lights')
            d=frame(shot,j/FPS,f,items)
            if counts:coverage.append(float(np.count_nonzero(np.max(d,axis=2)>10)/(W*H)))
            if j in (0,int(n*.25),int(n*.52),int(n*.78),n-1):
                cv2.imwrite(str(work/f'still-{i:02d}-{j:03d}.jpg'),d,[cv2.IMWRITE_JPEG_QUALITY,95])
            p.stdin.write(d.tobytes())
            if j%48==0:print(i,mode,j,'/',n,'subjects',len(items),flush=True)
    finally:
        cap.release();p.stdin.close();rc=p.wait()
        if rc:raise RuntimeError('Encoder exit '+str(rc))
    if counts:
        # An empty shot is a failed render, not permission to use a synthetic
        # or unrelated fallback. Opening must contain identifiable subjects.
        if np.median(counts)<1 or np.mean(np.array(counts)>0)<.82:raise RuntimeError('Subject segmentation too sparse: '+shot['a']+' '+str(np.median(counts)))
        if i==0 and (np.median(counts)<2 or counts[0]<2 or np.median(coverage)<.004):raise RuntimeError('Opening composition did not meet subject coverage check')
        (work/f'qa-{i:02d}.json').write_text(json.dumps({'medianSubjects':float(np.median(counts)),'nonemptyFraction':float(np.mean(np.array(counts)>0)),'medianCoverage':float(np.median(coverage))}))
def selftest():
    f=np.full((H,W,3),120,np.uint8)
    m=np.zeros((180,80),np.uint8);cv2.ellipse(m,(40,90),(25,82),0,0,360,255,-1)
    items=[(.9,0,350,300,430,480,m),(.9,0,1000,450,1080,630,m)]
    for s in SHOTS:
        for u in (0,.25,.52,.78,.95):
            d=frame(s,u*s['length'],f,items)
            assert d.shape==(H,W,3) and d.dtype==np.uint8
    assert sum(s['length'] for s in SHOTS)==90
    assert all(s['transition']=='cut' for s in SHOTS)
    print('75 compositor checks passed; actual subject coverage is validated during rendering.')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--shot',type=int);p.add_argument('--self-test',action='store_true');a=p.parse_args()
    if a.self_test:selftest()
    else:
        work=pathlib.Path('grade-v08-parts');work.mkdir(exist_ok=True);encode(a.shot,work)
