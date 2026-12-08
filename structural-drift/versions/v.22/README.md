# v.22 — Opacity hierarchy

- Added independent opacity controls for dominant structures, mid-scale fragments and fine material.
- Opacity classes follow the existing source-group hierarchy and anchor ranking, rather than assigning arbitrary per-pixel fades.
- The master Opacity slider and original Gaussian opacity remain in the pipeline.
- Hierarchy strength at zero restores the v.21 opacity path.
- Preserved v.21 unchanged and added the v.22 playable archive and complete version navigation.

Static JavaScript parsing, WebGL shader compilation and live visual checks with representative user PLY captures are still required before calling the renderer visually verified.