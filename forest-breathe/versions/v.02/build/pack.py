"""Pack the trained SOG v2 scene Forest Scan by draftmode, CC BY 4.0.
python3 build/pack.py /path/to/sog-directory

Run in the v.02 folder with NumPy and Pillow. This trims the model to the
traversed corridor and bakes directional colour along that route. No views
are rendered here. Every output record comes from one trained Gaussian.
"""
import sys
from pathlib import Path
import json
import numpy as np
from PIL import Image

folder = Path(sys.argv[1])
meta = json.loads((folder/"meta.json").read_text())
assert meta['count'] == 2142439 and meta['version'] == 2
N = meta['count']
def read(name):
    return np.asarray(Image.open(folder/(name+'.webp')).convert("RGBA")).reshape(-1,4)

def geometry():
    lo,hi = [np.float32(meta['means'][k]) for k in ('mins','maxs')]
    scaled = read('means_l')[:N,:3] + 256*read('means_u')[:N,:3].astype('f')
    x = lo + scaled*((hi-lo)/65535)
    # PlayCanvas convention. The renderer applies this same half turn to
    # the covariance frames when expanding the smallest-three quaternions.
    xyz = np.sign(x)*np.expm1(np.abs(x))*np.float32([-1,-1,1])
    scale = np.float32(meta['scales']['codebook'])[read('scales')[:N,:3]]
    sh0 = read('sh0')[:N]
    rgb = np.float32(meta['sh0']['codebook'])[sh0[:,:3]]*.28209479+.5
    return xyz,scale,read('quats')[:N],sh0[:,3],rgb

def appearance(xyz, rgb):
    # Degree-three SH basis evaluated in the source coordinate frame, from
    # the eye height of the approach. Keep subtle overbrights for the lens.
    labels = read('shN_labels')[:N]
    codes = labels[:,0]+256*labels[:,1].astype('i')
    palette = np.float32(meta['shN']['codebook'])[read('shN_centroids')[:,:3]].reshape(-1,15,3)
    for i in range(0, N, 80000):
        block = slice(i,i+80000)
        p = xyz[block]
        u = np.clip(-(p[:,0]+p[:,2])*.707107-2.2,-4.3,13.)
        side = np.interp(u,[-5,-1,5,9,13],[.6,0,-.25,-1.,-.72])
        floor = np.interp(u,[-5,0,5,8,11,13],[-.64,0,1.24,1.51,2.22,2.85])
        eye = np.column_stack(((side-u)*.707107,floor+.77,(-u-side)*.707107))
        v = (p-eye)*[-1,-1,1]
        x,y,z = (v/np.maximum(1e-5,np.linalg.norm(v,axis=1,keepdims=True))).astype('f').T
        basis = np.stack([
          -.488603*y,.488603*z,-.488603*x,
          1.092548*x*y,-1.092548*y*z,.315392*(3*z*z-1),-1.092548*x*z,.546274*(x*x-y*y),
          -.590044*y*(3*x*x-y*y),2.89061*x*y*z,-.457046*y*(5*z*z-1),
          .373176*z*(5*z*z-3),-.457046*x*(5*z*z-1),1.445306*z*(x*x-y*y),-.590044*x*(x*x-3*y*y)
        ],axis=1)
        rgb[block] += np.einsum('nk,nkc->nc',basis,palette[codes[block]])

def pack():
    xyz,logs,q,a,rgb = geometry()
    appearance(xyz,rgb)
    x,y,z = xyz.T
    u = -(x+z)*.707107
    lateral = (x-z)*.707107
    keep = ((u>-5.4)&(u<36)&(np.abs(lateral)<np.clip((u+6)*1.7+1,0,28))
            &(np.max(np.abs(xyz),axis=1)<31.98)&(y>-4)&(y<27)&(a>3))
    # Stream the most optically significant samples first. Never synthesize
    # extra means to fill gaps. Keep file order spatially coherent within LOD.
    wide = np.sort(np.exp(logs),axis=1)
    area = (wide[:,2]+.001)*(wide[:,1]+.001)
    dist = np.sqrt((lateral+.37)**2+(y-.76-.216*u)**2+np.maximum(0,u-13)**2)
    priority = (a+1.)**1.3 * np.minimum(1, np.sqrt(area)*150/(1.+dist))
    priority *= np.random.default_rng(7201).uniform(.7,1.3,N)
    order = np.argsort(-np.where(keep,priority,-1))
    block = 327680
    assert keep.sum() >= 5*block
    for j in range(5):
        idx = np.sort(order[block*j:block*(j+1)])
        p = np.rint(32768+xyz[idx]*1024).astype('<u4')
        scales = np.clip(np.rint((logs[idx]+11)*10),0,127).astype('<u4')
        r = q[idx].astype('<u4')
        rgba = np.clip(np.rint(rgb[idx]*225),0,255).astype('<u4')
        output = np.column_stack([
            p[:,0] | p[:,1]<<16,
            p[:,2] | scales[:,0]<<16 | scales[:,1]<<23 | (r[:,3]-252)<<30,
            r[:,0] | r[:,1]<<8 | r[:,2]<<16 | scales[:,2]<<24,
            rgba[:,0] | rgba[:,1]<<8 | rgba[:,2]<<16 | a[idx].astype('<u4')<<24
        ])
        output.astype('<u4').tofile('forest-%d.bin'%j)
        print(j,len(idx),np.mean(a[idx]),np.mean(rgb[idx],axis=0))
if __name__=='__main__':
    pack()
