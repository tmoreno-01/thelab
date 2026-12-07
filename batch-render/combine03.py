from pathlib import Path
import shutil,json
p=Path('batch-output');p.mkdir(exist_ok=True)
allmeta=[];sources=[];logs=[]
for folder in sorted(Path('shard-results').glob('*')):
    for f in folder.glob('*.png'): shutil.copy2(f,p/f.name)
    for name,arr in [('manifest',allmeta),('sources',sources),('log',logs)]:
        f=folder/(name+'.json')
        if f.exists(): arr.extend(json.loads(f.read_text()))
for name,arr in [('manifest',allmeta),('sources',sources),('log',logs)]:
    (p/(name+'.json')).write_text(json.dumps(arr,indent=2))
