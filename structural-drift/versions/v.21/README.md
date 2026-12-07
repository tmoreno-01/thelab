# v.21 — Structured compositions

- Reworked the full-frame support field: 14% source sample, up to 320k Gaussians, larger neighbourhood groups, two offset cohorts and smaller, sharper projected kernels.
- Preserved-region selection now scores luminance/chroma variation, Gaussian scale variation and spatial shape, then favours spatially separated regions.
- Five additional composition families: monumental cut-outs, suspended facades, tectonic cross-section, layered structural collision and broken atrium.
- Macro source regions use composition-aware placement, more varied screen scale and milder deformation; non-hero fragments have a smaller minimum footprint.
- Default clarity and architecture bias increased.

Static JavaScript parsing and synthetic worker tests are checked separately. Browser/WebGL shader compilation and visual quality on user PLY captures still require a live browser check.