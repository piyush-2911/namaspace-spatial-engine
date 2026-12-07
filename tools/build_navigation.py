"""Derive a conservative, unverified navigation draft from an OWN compact SPLAT.

No walls or room shapes are authored. Unknown cells stay blocked. A splat is an
appearance representation, so this output still requires a physical-room audit.
Run: python tools/build_navigation.py --scene docs/living/capture-3/scene.json
"""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np


def build(scene_path, root, cell_size=.18):
    config = json.loads(scene_path.read_text())
    raw = b''.join((root / p).read_bytes() for p in config['parts'])
    digest = hashlib.sha256(raw).hexdigest()
    if digest != config['sha256']:
        raise ValueError('Scene asset hash does not match scene.json')
    rows = np.frombuffer(raw, np.uint8).reshape(-1, 32)
    xyz = rows[:, :12].copy().view('<f4').astype(float)
    scales = rows[:, 12:24].copy().view('<f4')
    up = np.array(config['up']); up /= np.linalg.norm(up)
    keep = np.isfinite(xyz).all(1) & (rows[:, 27] >= 128) & (scales.max(1) < .25)
    points = xyz[keep]
    cam_h = np.median([np.dot(v['position'], up) for v in config['views']])
    # A floor must be below the cameras, near the supplied up vector, and supported
    # by many captured points. Deterministic RANSAC, never a synthetic floor box.
    heights=points @ up
    candidates = points[(heights < min(cam_h-1, np.quantile(heights,.12))) & (heights > cam_h - 5)]
    rng = np.random.default_rng(42)
    sample = candidates[rng.choice(len(candidates), min(20000, len(candidates)), replace=False)]
    best = None; score = 0
    for _ in range(800):
        a, b, c = sample[rng.choice(len(sample), 3, replace=False)]
        normal = np.cross(b-a, c-a); norm = np.linalg.norm(normal)
        if norm < 1e-8: continue
        normal /= norm
        if normal @ up < 0: normal = -normal
        if normal @ up < .96: continue
        offset = a @ normal
        inliers = np.abs(sample @ normal - offset) < .08
        count = int(inliers.sum())
        if count > score: best = (normal, offset); score = count
    if best is None or score < 500: raise ValueError('No well-supported floor plane; recapture or supply calibrated geometry')
    normal, offset = best
    inliers = candidates[np.abs(candidates @ normal-offset) < .08]
    center = inliers.mean(0)
    _, _, vt = np.linalg.svd(inliers-center, full_matrices=False)
    normal = vt[-1]
    if normal @ up < 0: normal = -normal
    offset = center @ normal
    axis_x = np.array([1.,0,0]); axis_x -= normal * (axis_x @ normal); axis_x /= np.linalg.norm(axis_x)
    axis_z = np.cross(axis_x, normal)
    origin = normal * offset
    q = np.column_stack(((points-origin) @ axis_x, (points-origin) @ axis_z, (points-origin) @ normal))
    floor_pts = q[np.abs(q[:,2]) < .12]
    lo, hi = np.quantile(floor_pts[:,:2], [.01,.99], axis=0)
    lo = np.floor(lo/cell_size)*cell_size; hi = np.ceil(hi/cell_size)*cell_size
    w,h = np.ceil((hi-lo)/cell_size).astype(int)+1
    if w*h > 250000: raise ValueError('Grid too large')
    floor_counts = np.zeros((h,w),int); obstacles = np.zeros((h,w),bool)
    ij = np.floor((q[:,:2]-lo)/cell_size).astype(int)
    valid=(ij[:,0]>=0)&(ij[:,0]<w)&(ij[:,1]>=0)&(ij[:,1]<h)
    floor_mask=valid & (np.abs(q[:,2])<.12)
    np.add.at(floor_counts,(ij[floor_mask,1],ij[floor_mask,0]),1)
    eye = float(np.median([np.dot(np.array(v['position'])-origin,normal) for v in config['views']]))
    body = eye*1.15
    # Project splat extents into obstacle cells, then reserve a body radius.
    obstacle_mask = valid & (q[:,2]>.18) & (q[:,2]<body)
    obstacles[ij[obstacle_mask,1],ij[obstacle_mask,0]]=True
    supported=floor_counts>=3
    blocked=obstacles | ~supported
    radius=.32; cells=int(np.ceil((radius+cell_size*.71)/cell_size))
    inflated=blocked.copy()
    for dz in range(-cells,cells+1):
        for dx in range(-cells,cells+1):
            if np.hypot(dx,dz)*cell_size>radius+cell_size*.71: continue
            shifted=np.ones_like(blocked)
            ys=slice(max(0,dz),min(h,h+dz)); xs=slice(max(0,dx),min(w,w+dx))
            shifted[ys,xs]=blocked[slice(max(0,-dz),min(h,h-dz)),slice(max(0,-dx),min(w,w-dx))]
            inflated |= shifted
    walkable=~inflated
    print('Floor plane',normal,offset,'camera height',eye,'supported',int(supported.sum()),'obstacle cells',int(obstacles.sum()),'clear before radius',int((supported & ~obstacles).sum()))
    if not walkable.any(): print('No supported clear floor remains. Routing stays unavailable until better geometry is supplied.')
    # Colors are an orthographic projection of actual captured splat colors.
    color=np.zeros((h,w,3)); count=np.zeros((h,w))
    colors=rows[keep,24:27]
    near=valid & (q[:,2]>-.12) & (q[:,2]<body)
    for k in range(3): np.add.at(color[:,:,k],(ij[near,1],ij[near,0]),colors[near,k])
    np.add.at(count,(ij[near,1],ij[near,0]),1)
    color=np.where(count[:,:,None]>0,color/np.maximum(count[:,:,None],1),np.array([22,31,29]))
    floor={'id':'living','name':'Living room','origin':origin.tolist(),'axisX':axis_x.tolist(),
           'axisZ':axis_z.tolist(),'up':normal.tolist(),'min':lo.tolist(),'cellSize':cell_size,
           'width':int(w),'height':int(h),'eyeHeight':eye,'bodyRadius':radius,
           'cells':[''.join('1' if c else '0' for c in row) for row in walkable],
           'mapColors':np.round(color).astype(int).reshape(-1,3).tolist()}
    nav={'version':1,'sceneId':digest,'units':'reconstruction units','metersPerUnit':None,
         'status':'draft','method':'RANSAC floor and occupied-height projection from captured splat centers',
         'limitations':'Unverified geometry estimate. Reflections, missing surfaces and floaters can misclassify space. Validate with raw footage and physical measurements before relying on routes.',
         'floors':[floor],'links':[],
         'evidence':{'inputGaussians':len(rows),'retainedPoints':len(points),'floorInliers':len(inliers),
                     'walkableCells':int(walkable.sum()),'totalCells':int(w*h),'floorTolerance':.12,'bodyHeight':body}}
    output=scene_path.parent/'navigation.json'; output.write_text(json.dumps(nav,separators=(',',':')))
    print(json.dumps(nav['evidence'],indent=2)); print(output)
    return nav

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scene',type=Path,required=True)
    parser.add_argument('--root',type=Path,default=Path('docs'))
    args=parser.parse_args(); build(args.scene,args.root)
