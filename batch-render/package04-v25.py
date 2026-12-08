from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json, math
import numpy as np

root = Path("batch-output")
manifest_path = root / "manifest.json"
manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else []
by_file = {m.get("file"): m for m in manifest}
candidates = []
accepted = []
rejected = []
seen = []

for path in sorted(root.glob("*.png")):
    try:
        with Image.open(path) as src:
            im = src.convert("RGB")
            thumb = im.resize((96, 64), Image.Resampling.LANCZOS)
            arr = np.asarray(thumb, dtype=np.float32) / 255.0
            dark_ratio = float((arr.max(axis=2) < 0.025).mean())
            nonblack_ratio = float((arr.max(axis=2) > 0.035).mean())

            coarse = np.asarray(im.resize((24, 16), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
            gray = coarse.mean(axis=2)
            contrast = float(gray.std())
            gx = np.diff(gray, axis=1)
            gy = np.diff(gray, axis=0)
            edge = np.sqrt(gx[:15, :23] ** 2 + gy[:15, :23] ** 2)
            edge_mean = float(edge.mean())
            edge_occupancy = float((edge > 0.055).mean())

            block_scores = []
            for y in range(0, 16, 4):
                for x in range(0, 24, 4):
                    block_scores.append(float(gray[y:y+4, x:x+4].std()))
            active_blocks = float((np.asarray(block_scores) > 0.055).mean())

            angles = np.arctan2(gy[:15, :23], gx[:15, :23])
            weights = edge.ravel()
            hist, _ = np.histogram(angles.ravel(), bins=8, range=(-math.pi, math.pi), weights=weights)
            orientation_share = float(hist.max() / max(1e-8, hist.sum()))

        meta = by_file.get(path.name, {})
        macro = float(meta.get("macroCoverage", 0.0))
        metrics = {
            "macro_coverage": round(macro, 4),
            "black_ratio": round(dark_ratio, 4),
            "nonblack_ratio": round(nonblack_ratio, 4),
            "coarse_contrast": round(contrast, 4),
            "edge_mean": round(edge_mean, 4),
            "edge_occupancy": round(edge_occupancy, 4),
            "active_blocks": round(active_blocks, 4),
            "orientation_share": round(orientation_share, 4),
        }

        reasons = []
        if dark_ratio > .20: reasons.append("very dark composition")
        if dark_ratio > 0.045 or nonblack_ratio < 0.95: reasons.append("visible black gaps / incomplete coverage")
        if contrast < 0.035: reasons.append("too little broad composition contrast")
        if edge_mean < 0.012 or edge_occupancy < 0.06: reasons.append("too soft / insufficient structural edges")
        if active_blocks < 0.18: reasons.append("too many visually inactive regions")
        if contrast < .035: reasons.append("flat image")

        score = (
            (1-dark_ratio) * 0.28 +
            min(contrast / 0.18, 1.0) * 0.22 +
            min(edge_mean / 0.12, 1.0) * 0.18 +
            active_blocks * 0.18 +
            orientation_share * 0.14
        )
        record = {**meta, "file": path.name, "quality_score": round(score, 4), "metrics": metrics}
        if reasons:
            rejected.append({**record, "reasons": reasons})
            review_dir = root / "review-candidates"
            review_dir.mkdir(exist_ok=True)
            path.rename(review_dir / path.name)
            continue

        duplicate_of = None
        for old_thumb, old_record in seen:
            diff = float(np.abs(np.asarray(thumb, dtype=np.int16) - np.asarray(old_thumb, dtype=np.int16)).mean()) / 255.0
            if diff < 0.052:
                duplicate_of = old_record["file"]
                break
        if duplicate_of:
            rejected.append({**record, "reasons": ["near-duplicate of " + duplicate_of]})
            review_dir = root / "review-candidates"
            review_dir.mkdir(exist_ok=True)
            path.rename(review_dir / path.name)
            continue

        seen.append((thumb, record))
        accepted.append(record)
        candidates.append((path, thumb.copy(), record))
    except Exception as exc:
        rejected.append({"file": path.name, "reasons": ["image inspection failed: " + str(exc)]})
        try: path.unlink()
        except Exception: pass

# Preserve a diverse, useful collection rather than retaining every marginal frame.
accepted.sort(key=lambda x: x["quality_score"], reverse=True)
(root / "manifest.json").write_text(json.dumps(accepted, indent=2))
(root / "review.json").write_text(json.dumps({
    "attempted": len(manifest),
    "accepted": len(accepted),
    "rejected": len(rejected),
    "rejections": rejected
}, indent=2))

# Build contact sheets from the accepted full-resolution PNGs.
thumb_w, thumb_h, label_h, cols = 320, 213, 34, 4
per_sheet = 24
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 12)
except Exception:
    font = ImageFont.load_default()

for sheet_index in range(math.ceil(len(candidates) / per_sheet)):
    batch = candidates[sheet_index * per_sheet:(sheet_index + 1) * per_sheet]
    rows = math.ceil(len(batch) / cols)
    sheet = Image.new("RGB", (cols * thumb_w, rows * (thumb_h + label_h)), (12, 13, 15))
    draw = ImageDraw.Draw(sheet)
    for i, (path, im, record) in enumerate(batch):
        x = (i % cols) * thumb_w
        y = (i // cols) * (thumb_h + label_h)
        with Image.open(path) as full:
            thumb = full.convert("RGB")
        thumb.thumbnail((thumb_w, thumb_h), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x + (thumb_w - thumb.width)//2, y + (thumb_h - thumb.height)//2))
        label = path.stem[:44] + " · " + str(record["quality_score"])
        draw.text((x + 5, y + thumb_h + 7), label, fill=(230, 232, 235), font=font)
    sheet.save(root / ("contact-sheet-" + str(sheet_index + 1).zfill(2) + ".jpg"), quality=90)

sources = json.loads((root / "sources.json").read_text()) if (root / "sources.json").exists() else []
credits = [
    "STRUCTURAL DRIFT — COLLECTION 04",
    "",
    "v25 painterly composition rebuild; full-frame source-derived support, nine deliberately distinct recipe families and randomized multi-source combinations.",
    "The curation pass rejects black gaps, extremely low contrast, near-duplicates and excessive softness, without forcing every image to contain monumental structures.",
    "",
    "SOURCE RIGHTS / ATTRIBUTION",
    "",
    "The Met object splats are from cfahlgren1/met-splats-ply, derived from The Metropolitan Museum of Art Open Access images and released CC0 1.0. They contain 32,768 Gaussians per object and were reconstructed from a single photograph; unseen backsides are model-inferred rather than scanned.",
    "Dataset: https://huggingface.co/datasets/cfahlgren1/met-splats-ply",
    "",
    "The Pompeii, Ani Ruins, Xiaoxitian Hanging Sculptures, and Van Castle scenes are from the FUNES.WORLD Cultural Heritage Collection, CC BY-NC 4.0. Attribution to FUNES.WORLD and the canonical scene records is required. Non-commercial use only; do not use these scenes in commercial work without separate written permission.",
    "Dataset: https://huggingface.co/datasets/FUNESWORLD/3dgs-cultural-heritage",
    "",
    "The train, garden, treehill, and stump environment splats are from a cakewalk / Mip-NeRF 360 dataset mirror. Their original source licence was not independently verified for this batch; treat these as private research/testing material pending verification.",
    "",
    "All stills are experimental compositions made from the source splats. Source-specific rights and attribution remain applicable."
]
(root / "SOURCE-CREDITS.txt").write_text("\n".join(credits) + "\n")
print("Collection 04: " + str(len(accepted)) + " accepted / " + str(len(rejected)) + " rejected / " + str(len(manifest)) + " attempted")
if len(accepted) < 24:
    raise SystemExit("Too few acceptable stills; keep the run for diagnosis and adjust the quality gates.")
