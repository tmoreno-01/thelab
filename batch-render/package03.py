from pathlib import Path
from PIL import Image, ImageDraw
import numpy as np,json,math
p=Path('batch-output');p.mkdir(exist_ok=True)
kept=[];rejected=[];thumbs=[]
manifest=p/'manifest.json'
entries={r['file']:r for r in json.loads(manifest.read_text())} if manifest.exists() else {}
for f in sorted(p.glob('*.png')):
    try:
        im=Image.open(f).convert('RGB')
        a=np.asarray(im.resize((96,64)),dtype=np.float32)/255
        macro=entries.get(f.name,{}).get('macroCoverage',0)
        coarse=np.asarray(im.resize((18,12)),dtype=np.float32)/255
        why='insufficient visible large source regions' if macro<.18 else 'uniform coarse-scale contrast' if coarse.std(axis=(0,1)).mean()<.045 else 'wrong dimensions' if im.size!=(1800,1200) else 'uncovered or low contrast' if (a.max(axis=2)<.035).mean()>.12 or a.std()<.03 else 'near duplicate' if any(np.abs(a-t).mean()<.035 for t in thumbs) else ''
        if why: rejected.append([f.name,why]);f.unlink();continue
        kept.append(f);thumbs.append(a)
    except Exception as e: rejected.append([f.name,str(e)]);f.unlink(missing_ok=True)
for start in range(0,len(kept),24):
    chunk=kept[start:start+24];sheet=Image.new('RGB',(1280,math.ceil(len(chunk)/4)*240),'#121212');d=ImageDraw.Draw(sheet)
    for i,f in enumerate(chunk):
        im=Image.open(f).convert('RGB');im.thumbnail((310,207));x=i%4*320+5;y=i//4*240+5;sheet.paste(im,(x,y));d.text((x,y+211),f.name[:47],fill='white')
    sheet.save(p/f'contact-sheet-{start//24+1:02}.jpg',quality=92)
(p/'review.json').write_text(json.dumps({'accepted':len(kept),'rejected':rejected},indent=2))
manifest=p/'manifest.json'
if manifest.exists():
    valid={f.name for f in kept};manifest.write_text(json.dumps([r for r in json.loads(manifest.read_text()) if r['file'] in valid],indent=2))
(p/'README.txt').write_text(f'Structural Drift collection 03. {len(kept)} accepted actual v20 renders. Automated macro visibility, coarse contrast, blank/duplicate screening, not human curation. Source credits and seeds in manifest.json; failures in log.json. No synthetic substitutes. Research/test use only where original capture rights have not been verified. Source licences apply.\n')
if not kept:
    print('No accepted stills; diagnostic artifact only.')
    raise SystemExit('No accepted stills')
