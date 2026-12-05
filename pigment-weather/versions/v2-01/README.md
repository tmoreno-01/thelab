# Pigment Weather II — v2-01

Offline renderer; no GPU server, no cloud AI API. The lab player plays precomputed MP4 files. It does not analyse footage in the browser.

## Run on Windows / Mac / Linux

Use Python 3.10–3.12. Download render.py and requirements.txt from this folder.

```
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
python -m pip install -r requirements.txt
python render.py input.mp4 --out renders --seconds 8 --fps 24 --analysis-width 640 --width 1920 --strength 1.0
```

For a darker palette, append `--palette nocturne`. Use `--start 5` to start five seconds into a clip. Adjust `--keyframe 18` (frame interval) or `--strength 1.0` (geometry/colour emphasis). Use `--cache motion.npz` to retain the full forward/backward flow and activity arrays for inspection; the first release regenerates analysis on each run. RAM scales with clip duration and analysis size, so test short clips first. Default DIS is CPU-based.

Optional RTX 3090 path: install a matching CUDA-enabled PyTorch and torchvision build from https://pytorch.org/get-started/locally/ in the same environment. Run with `--flow raft`; torchvision downloads the pretrained RAFT-small weights on first use. CUDA is automatically selected when available; CPU fallback is slow. This optional path has not been verified on the user's GPU.

The output folder contains film.mp4, geometry.mp4, source.mp4, motion.mp4, poster.jpg and manifest.json. Open the lab page and select **Load local render folder** to view your own results without uploading them. All four MP4s have the same duration and timing. Geometry is an alternate render, motion is a diagnostic. The first and last frames are not guaranteed to form a seamless loop.

First built-in study uses Pexels woodland footage 6937083. The synthesis is independent and does not reproduce Quayola's unpublished algorithms.
