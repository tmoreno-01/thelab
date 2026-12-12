"""Offline depth data prepared from original art via Depth Anything V2 Small.
Download Apache 2.0 ONNX weights from https://huggingface.co/onnx-community/depth-anything-v2-small .
Run: venv/bin/python depth.py path/to/albedo.png output_name
"""
from pathlib import Path
import argparse
import time
import numpy as np, cv2, onnxruntime
onnxruntime.disable_telemetry_events()

root = Path(__file__).resolve().parent
p = argparse.ArgumentParser()
p.add_argument("albedo", type=Path)
p.add_argument("name", type=Path)
p.add_argument("--quick", action="store_true")
p.add_argument("--long", type=int, default=1372)
args = p.parse_args()
assert args.name.resolve().parent == root, f'Use {root} as output folder'
src = cv2.imread(str(args.albedo))
assert src is not None
h, w = src.shape[:2]
print(f'Input {w}x{h}', flush=True)
opt = onnxruntime.SessionOptions()
opt.intra_op_num_threads = 5
opt.inter_op_num_threads = 1
opt.enable_cpu_mem_arena = False
opt.enable_mem_pattern = False
opt.add_session_config_entry("session.intra_op.allow_spinning", "0")
session = onnxruntime.InferenceSession(str(root/'model.onnx'), sess_options=opt, providers=['CPUExecutionProvider'])

def estimate(long, flip):
    start = time.time()
    scale = long / max(w,h)
    target = tuple(14*max(1,round(scale*d/14)) for d in (w,h))
    img = cv2.resize(src, target, interpolation=cv2.INTER_CUBIC)
    if flip: img = cv2.flip(img,1)
    norm = img[:,:,::-1].astype(np.float32)/255.
    norm -= np.array([.485,.456,.406],dtype=np.float32)
    norm /= np.array([.229,.224,.225],dtype=np.float32)
    data = np.ascontiguousarray(norm.transpose(2,0,1)[np.newaxis])
    result = session.run(None, {session.get_inputs()[0].name:data})[0].squeeze()
    if flip: result = cv2.flip(result,1)
    print(f'{target}, flip={flip}, {np.percentile(result,[.2,99.8])}, in {time.time()-start:.1f}s',flush=True)
    return cv2.resize(result, (w,h), interpolation=cv2.INTER_CUBIC)

def normalise(d):
    lo,hi=np.percentile(d,[.04,99.96])
    return np.clip((d-lo)/(hi-lo),0.,1.).astype('f')

def guided(channel, depth, radius=3, eps=.009**2):
    # Local linear regression encourages sub-pixel edge alignment.
    k=radius*2+1
    mean=lambda a:cv2.blur(a,(k,k))
    m1,m2=mean(channel),mean(depth)
    slope=(mean(channel*depth)-m1*m2)/(mean(channel**2)-m1**2+eps)
    off=m2-slope*m1
    return mean(slope)*channel+mean(off)

# Sharpen contours by aggregating aligned estimates across scales.
d1=normalise(estimate(min(args.long,1036),False))
if args.quick:
    d=d1
else:
    d2=normalise(estimate(args.long,True))
    d3=normalise(estimate(args.long,False))
    # Affine match to the native-scale reconstruction.
    def align(d):
        a,b=np.polyfit(d[::8,::8].ravel(),d1[::8,::8].ravel(),1)
        return d*np.float32(a)+np.float32(b)
    d=(align(d2)+align(d3))*.365+d1*.27
    diff=d1-d
    # Use native low frequencies while retaining fine features from both.
    d+=.3*cv2.GaussianBlur(diff,(0,0),19)
    d=normalise(d)
guide=cv2.cvtColor(src, cv2.COLOR_BGR2GRAY).astype('f')/255.
g=guided(guide,d,max(2,round(w/660)))
d=np.clip(d*.35+g*.65,0.,1.)
quant=lambda s,t: np.rint(d*s).astype(t)
assert cv2.imwrite(str(args.name)+'.png',quant(255,'u1'),[cv2.IMWRITE_PNG_COMPRESSION,9])
np.save(str(args.name)+'.npy',d)
quant(65535,'<u2').tofile(str(args.name)+'.r16')
print(f'Near=1, far=0. Written PNG, NPY and R16 to {args.name}. Range: {np.percentile(d,[0,5,25,50,75,95,100])}', flush=True)
