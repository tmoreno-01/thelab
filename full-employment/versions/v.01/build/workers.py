"""Render the two worker atlases and frame coordinates. Requires C++17, Python 3.9+ and Pillow with WebP."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import json

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def render(key):
    angle, mode, beat, count = key
    scale = 590 if angle == 0 else 328
    output = work / f'{angle}-{mode}-{beat}.raw'
    subprocess.run([worker, str(mode), str(beat / count), str(angle), str(scale), output], check=True)
    image = Image.frombytes('RGBA', (4 * scale, 4 * scale), output.read_bytes())
    output.unlink()
    # Keep the data small by cropping transparent areas before filtering.
    box = image.getbbox()
    assert min(box[:2]) > 0 and max(box[2:]) < 4 * scale, key
    return image.crop(box), box[0] - 2 * scale, box[1] - 2 * scale, scale


def pack(frames, ppm, width, height, gutter):
    items = []
    for index, (image, ox, oy, scale) in enumerate(frames):
        w, h = round(image.width * ppm / scale), round(image.height * ppm / scale)
        items.append((h, w, index, round(ox * ppm / scale), round(oy * ppm / scale)))
    # First-fit decreasing height, leaving room for sampling at low resolution.
    shelves = []
    info = [None] * len(frames)
    bottom = 0
    for h, w, index, ox, oy in sorted(items, reverse=True):
        for row in shelves:
            if row[0] + w + gutter * 2 <= width:
                break
        else:
            row = [0, bottom]
            shelves.append(row)
            bottom += h + gutter * 2
            if bottom > height:
                return
        info[index] = [row[0] + gutter, row[1] + gutter, w, h, ox, oy]
        row[0] += w + gutter * 2
    return info


def atlas(frames, path, width, height, gutter, maximum, detail=False):
    for ppm in range(maximum, 0, -1):
        info = pack(frames, ppm, width, height, gutter)
        if info:
            break
    sheet = Image.new('RGBA', (width, height))
    print(path, ppm, 'px / m', flush=True)
    for (image, *_), (x, y, w, h, *_) in zip(frames, info):
        sheet.paste(image.resize((w, h), Image.Resampling.LANCZOS), (x, y))
    # Preserve a continuous ramp in the contact shadows on the close-up.
    table = [min(255, round(a / 4) * 4) for a in range(256)]
    table[:48] = range(48) if detail else [round(a / 2) * 2 for a in range(48)]
    sheet.putalpha(sheet.getchannel('A').point(table))
    sheet.save(ROOT / path, quality=92 if detail else 88, method=5)
    return f'{{ppm:{ppm},width:{width},frames:[\n' + ',\n'.join(
        '  ' + json.dumps(row, separators=(',', ':')) for row in info) + '\n]}'


if __name__ == '__main__':
    with TemporaryDirectory() as directory:
        work = Path(directory)
        worker = work / 'worker'
        subprocess.run(['c++', '-O3', '-std=c++17', '-ffast-math', ROOT / 'build/worker.cpp', '-o', worker], check=True)
        # 36 poses for the first slow walk, 24 for the faster scrub.
        # Share every third or second pose with the smaller 16-direction atlas.
        keys = []
        for angle in range(16):
            for mode, count in enumerate((36, 24, 1) if angle == 0 else (12, 12, 1)):
                keys.extend((angle, mode, beat, count) for beat in range(count))
        with ThreadPoolExecutor(3) as pool:
            frames = list(pool.map(render, keys))
        reduced = frames[:36:3] + frames[36:60:2] + frames[60:]
        normal = atlas(reduced, 'workers.webp', 4096, 4096, 6, 132)
        detail = atlas(frames[:61], 'workers-detail.webp', 3584, 3072, 3, 256, detail=True)
        code = (ROOT / 'build/workers.in.js').read_text()
        (ROOT / 'workers.js').write_text(code.replace('NORMAL_ATLAS', normal).replace('DETAIL_ATLAS', detail))
