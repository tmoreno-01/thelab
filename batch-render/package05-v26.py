from pathlib import Path
from collections import defaultdict
from PIL import Image, ImageDraw, ImageFont
import json, math, shutil
import numpy as np

root = Path("batch-output")
delivery = root / "deliverable"
stills = delivery / "stills"
stills.mkdir(parents=True, exist_ok=True)
manifest = json.loads((root / "manifest.json").read_text()) if (root / "manifest.json").exists() else []
by_file = {m.get("file"): m for m in manifest}
accepted, rejected, seen = [], [], []

for path in sorted(root.glob("*.webp")):
    try:
        with Image.open(path) as src:
            im = src.convert("RGB")
            thumb = im.resize((96, 64), Image.Resampling.LANCZOS)
            arr = np.asarray(thumb, dtype=np.float32) / 255.0
            dark_ratio = float((arr.max(axis=2) < .035).mean())
            coarse = np.asarray(im.resize((24, 16), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
            gray = coarse.mean(axis=2)
            contrast = float(gray.std())
            gx, gy = np.diff(gray, axis=1), np.diff(gray, axis=0)
            edge = np.sqrt(gx[:15, :23] ** 2 + gy[:15, :23] ** 2)
            edge_mean = float(edge.mean())
            blocks = [float(gray[y:y+4, x:x+4].std()) for y in range(0, 16, 4) for x in range(0, 24, 4)]
            active = float((np.asarray(blocks) > .05).mean())
        meta = by_file.get(path.name, {})
        reasons = []
        if dark_ratio > .18: reasons.append("excessive black area")
        if contrast < .028: reasons.append("flat tonal structure")
        if edge_mean < .008 and active < .18: reasons.append("insufficient visible structure")
        score = (1-dark_ratio)*.30 + min(contrast/.18, 1)*.25 + min(edge_mean/.12, 1)*.20 + active*.25
        record = {**meta, "file": path.name, "quality_score": round(score, 4),
                  "metrics": {"black_ratio": round(dark_ratio, 4), "contrast": round(contrast, 4),
                              "edge_mean": round(edge_mean, 4), "active_blocks": round(active, 4)}}
        if reasons:
            rejected.append({**record, "reasons": reasons})
            continue
        duplicate = None
        for old_thumb, old_record in seen:
            diff = float(np.abs(np.asarray(thumb, dtype=np.int16)-np.asarray(old_thumb, dtype=np.int16)).mean())/255
            if diff < .038:
                duplicate = old_record["file"]
                break
        if duplicate:
            rejected.append({**record, "reasons": ["near-duplicate of " + duplicate]})
            continue
        seen.append((thumb.copy(), record))
        accepted.append(record)
    except Exception as exc:
        rejected.append({"file": path.name, "reasons": ["inspection failed: " + str(exc)]})

# Select round-robin by recipe so the pack cannot collapse into one visual family.
buckets = defaultdict(list)
for record in accepted:
    buckets[record.get("recipe", "unclassified")].append(record)
for bucket in buckets.values():
    bucket.sort(key=lambda r: r["quality_score"], reverse=True)
selected = []
while len(selected) < 50 and any(buckets.values()):
    for key in sorted(buckets):
        if buckets[key] and len(selected) < 50:
            selected.append(buckets[key].pop(0))
if len(selected) < 24:
    raise SystemExit(f"Only {len(selected)} unique candidates passed; refusing to publish a weak pack.")

def encode(records, max_edge, quality):
    for folder in (stills,):
        for p in folder.glob("*"): p.unlink()
    output = []
    for index, record in enumerate(records, 1):
        source = root / record["file"]
        name = f"{index:02d}_{record.get('recipe','composition')}_seed-{record.get('seed','unknown')}.webp"
        dest = stills / name
        with Image.open(source) as im:
            image = im.convert("RGB")
            if max_edge >= 1800 and quality >= 88 and max(image.size) <= max_edge:
                shutil.copy2(source, dest)
            else:
                image.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
                image.save(dest, "WEBP", quality=quality, method=6)
        with Image.open(dest) as final_image:
            dimensions = list(final_image.size)
        output.append({**record, "render_file": record["file"], "file": "stills/" + name,
                       "bytes": dest.stat().st_size, "dimensions": dimensions})
    return output

final_records = encode(selected, 1800, 88)
size = sum(p.stat().st_size for p in delivery.rglob("*") if p.is_file())
if size > 92 * 1024 * 1024:
    final_records = encode(selected, 1600, 82)
size = sum(p.stat().st_size for p in delivery.rglob("*") if p.is_file())
if size > 92 * 1024 * 1024:
    final_records = encode(selected, 1440, 78)
size = sum(p.stat().st_size for p in delivery.rglob("*") if p.is_file())
if size > 92 * 1024 * 1024:
    raise SystemExit(f"Compact collection still exceeds 100 MB ({size/1024/1024:.1f} MB)")

(delivery / "manifest.json").write_text(json.dumps(final_records, indent=2))
sources = json.loads((root / "sources.json").read_text()) if (root / "sources.json").exists() else []
(delivery / "sources.json").write_text(json.dumps(sources, indent=2))
(delivery / "review-summary.json").write_text(json.dumps({
    "rendered_candidates": len(manifest), "unique_accepted": len(accepted),
    "selected": len(final_records), "rejected": len(rejected),
    "format": "WebP", "max_edge_px": 1800, "target_quality": 88,
    "uncompressed_pack_bytes": size, "hard_limit_bytes": 100*1024*1024
}, indent=2))

# One high-quality contact sheet; no full-resolution PNGs or duplicate candidates in the download.
cols, thumb_w, thumb_h, label_h = 5, 300, 190, 32
rows = math.ceil(len(final_records) / cols)
sheet = Image.new("RGB", (cols*thumb_w, rows*(thumb_h+label_h)), (12, 13, 15))
draw = ImageDraw.Draw(sheet)
try: font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 11)
except Exception: font = ImageFont.load_default()
for i, record in enumerate(final_records):
    path = delivery / record["file"]
    with Image.open(path) as src:
        im = src.convert("RGB")
        im.thumbnail((thumb_w, thumb_h), Image.Resampling.LANCZOS)
    x, y = (i % cols)*thumb_w, (i // cols)*(thumb_h+label_h)
    sheet.paste(im, (x+(thumb_w-im.width)//2, y+(thumb_h-im.height)//2))
    draw.text((x+5, y+thumb_h+7), f"{i+1:02d} · {record.get('recipe','composition')}", fill=(232,232,232), font=font)
sheet.save(delivery / "contact-sheet.jpg", quality=88, optimize=True)

credits = """STRUCTURAL DRIFT — COLLECTION 05 / v26 MATERIAL EXCAVATION

The Met object splats are from cfahlgren1/met-splats-ply, derived from The Metropolitan Museum of Art Open Access images and released CC0 1.0. These are 32,768-Gaussian single-photo reconstructions; unseen backsides are inferred rather than scanned.
Dataset: https://huggingface.co/datasets/cfahlgren1/met-splats-ply

Pompeii, Ani Ruins, Xiaoxitian Hanging Sculptures and Van Castle scenes are from the FUNES.WORLD Cultural Heritage Collection, CC BY-NC 4.0. Attribution to FUNES.WORLD and the canonical scene records is required. Non-commercial use only; separate written permission is required for commercial use.
Dataset: https://huggingface.co/datasets/FUNESWORLD/3dgs-cultural-heritage

The train, garden, treehill and stump environment splats are from a cakewalk / Mip-NeRF 360 dataset mirror. Their original source licence was not independently verified; treat these as research/testing material pending verification.

Source-specific rights and attribution remain applicable. The selected stills are derived experimental compositions, not original source scans.
"""
(delivery / "SOURCE-CREDITS.txt").write_text(credits)
size = sum(p.stat().st_size for p in delivery.rglob("*") if p.is_file())
if size > 100 * 1024 * 1024:
    raise SystemExit(f"Final delivery pack exceeds the 100 MB ceiling ({size/1024/1024:.1f} MB)")
(delivery / "README.txt").write_text(
    f"Structural Drift Collection 05 — v26 Material Excavation\n\n"
    f"{len(final_records)} selected stills from {len(manifest)} rendered candidates.\n"
    f"Images are WebP, maximum 1800 px long edge, quality target 88.\n"
    f"Pack size: {size/1024/1024:.1f} MB (hard ceiling 100 MB).\n"
    f"Use contact-sheet.jpg to browse; manifest.json contains seeds, recipes, controls and source attribution.\n"
    f"No raw PNG intermediates or rejected candidates are included.\n\n"
    f"Note: source licences in SOURCE-CREDITS.txt remain applicable.\n"
)
size = sum(p.stat().st_size for p in delivery.rglob("*") if p.is_file())
if size > 100 * 1024 * 1024:
    raise SystemExit(f"Final delivery pack exceeds the 100 MB ceiling ({size/1024/1024:.1f} MB)")
print(f"Collection 05: {len(final_records)} WebP stills / {size/1024/1024:.1f} MB; {len(rejected)} rejected.")
