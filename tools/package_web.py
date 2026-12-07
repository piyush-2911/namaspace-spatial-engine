"""Create a clean static viewer package containing only the configured capture.

Usage: python tools/package_web.py --output ../work/round2-web
The new output directory must not exist. This does not publish the site.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

def package(source,output):
    source=source.resolve(); output=output.resolve()
    if output.exists(): raise ValueError('Choose a new output directory')
    if source==output or source in output.parents: raise ValueError('Output must be outside source')
    config=json.loads((source/'scene.json').read_text())
    files=['index.html','app.js','round2.css','round2.mjs','spatial.mjs','movement-input.js','credits.txt','scene.json',*config['parts']]
    for key in ['navigation','pois']:
        if config.get(key): files.append(config[key])
    resolved=[]
    for name in files:
        p=(source/name).resolve()
        if source not in p.parents or not p.is_file(): raise ValueError(f'Invalid asset path {name}')
        resolved.append((name,p))
    raw=b''.join((source/x).read_bytes() for x in config['parts'])
    if len(raw)!=config['bytes'] or hashlib.sha256(raw).hexdigest()!=config['sha256']: raise ValueError('Model integrity check failed')
    for key in ['navigation','pois']:
        if config.get(key) and json.loads((source/config[key]).read_text())['sceneId']!=config['sha256']: raise ValueError('Scene data mismatch')
    output.mkdir(parents=True)
    for name,p in resolved:
        dest=output/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest)
    shutil.copytree(source/'vendor',output/'vendor')
    (output/'.nojekyll').touch()
    manifest={name:hashlib.sha256(p.read_bytes()).hexdigest() for name,p in resolved}
    (output/'asset-manifest.json').write_text(json.dumps(manifest,indent=2))
    print(f'Packaged {len(resolved)} capture-specific files plus renderer dependencies into {output}')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--source',type=Path,default=Path('docs'));p.add_argument('--output',type=Path,required=True)
    a=p.parse_args();package(a.source,a.output)
