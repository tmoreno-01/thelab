# Organisms That Remember — v.02

**LifeAfterLogic Lab experiment / Artificial life / WebGPU**

Playable page: https://tmoreno-01.github.io/thelab/organisms-that-remember/

## v.02 change

Fixes the startup failure reported in Chrome: the fragment shader used `active` as a WGSL identifier, but that word is reserved. The variable is now named `speciesMask`. This is a shader-compilation fix; no simulation behaviour is intentionally changed.

The original v.01 playable archive remains preserved unchanged as a historical snapshot. It contains the reserved-word shader error and will not start; use the current v.02 page.

## Experiment

Three artificial cellular species grow from separate seed colonies and influence one another as their territories meet. Their shared field is driven by a compact neural update rule and reaction-diffusion chemistry.

- **Filament** — branching, fine structures
- **Mineral** — dense cellular clusters
- **Pigment** — flowing, painterly membranes

## Implementation

- 160 × 120 cellular field, updated locally with WebGPU
- 34 → 64 → 6 neural update network; 2,632 float parameters including global rule values
- Three coupled activator/inhibitor populations with nutrient and age traces
- Cross-species interaction and per-species visibility
- Four visual-memory presets: Old paintings, Mineral forms, Botanical and Architecture
- Local image imprinting from hue, contrast, edge density and saturation
- Live rule mutation and new generations
- PNG still capture and WebM recording

## Important distinction

This is an original NCA-inspired prototype, not a reproduction of Orkhan Mammadov's trained system. The visual-memory presets and image imprint currently influence a compact rule signature and palette; they do not train the network against an image. That learning stage is a possible later direction, not something this version claims to have solved.

## Requirements and known issues

WebGPU is required (recent Chrome or Edge with hardware acceleration). JavaScript syntax and the reserved-word correction have been checked. A real-device run is still required to confirm visual quality, long-run stability and GPU performance.
