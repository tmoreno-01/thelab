# Pigment Weather II — v2-02 (development)

Offline Python synthesis. No GPU server. Compared with v2-01: stronger opaque colour plates on an abstraction ground; directionally clipped pigment ribbons derived from region covariance, image structure tensor and measured optical flow; slower keyframe replacement; measured local strain; premultiplied pigment edges; restrained source-derived detail. The default key interval is 36 frames. This is not a physical paint simulation.

Install dependencies with `python -m pip install -r requirements.txt`. Run:

```
python render.py input.mp4 --out renders --seconds 6 --fps 18 --analysis-width 480 --width 960 --abstraction .9 --ribbons .85 --keyframe 36
```

For final render use --width 1920 --analysis-width 640 --fps 24. --ribbons 0 disables directional cuts; --ribbons 1.5 increases density; --abstraction 0 to 1 adjusts colour reduction and opacity; --strength 0 to 3 changes local strain. --flow raft optionally uses CUDA with separately installed torch/torchvision. Use local render folder in the player to view the four output videos. Built-in media, real footage visual comparison, mobile playback and final navigation validation remain required before publication.
