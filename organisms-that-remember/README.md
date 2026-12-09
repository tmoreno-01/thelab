# Organisms That Remember — v.01

**LifeAfterLogic Lab experiment / Artificial life / WebGPU**

Playable page: https://tmoreno-01.github.io/thelab/organisms-that-remember/

## Concept

Three artificial cellular species grow from separate seed colonies and influence one another as their territories meet. Their shared field is driven by a compact neural update rule and reaction-diffusion chemistry.

- **Filament** — branching, fine structures
- **Mineral** — dense cellular clusters
- **Pigment** — flowing, painterly membranes

The interface treats the simulation as a specimen instrument: species readouts, visual-memory presets, adjustable behaviour and mutation records.

## v.01 implementation

- 160 × 120 cellular field, updated locally with WebGPU
- 34 → 64 → 6 neural update network; 2,632 float parameters including global rule values
- Three coupled activator/inhibitor populations with nutrient and age traces
- Cross-species interaction and per-species visibility
- Four visual-memory presets: Old paintings, Mineral forms, Botanical and Architecture
- Local image imprinting from hue, contrast, edge density and saturation
- Live rule mutation and new generations
- PNG still capture and WebM recording

## Important distinction

This is an original NCA-inspired prototype, not a reproduction of Orkhan Mammadov's trained system. The visual-memory presets and image imprint currently influence a compact rule signature and palette; they do not train the network against an image. That learning stage is a possible later direction, not something v.01 claims to have solved.

## Requirements and known issues

WebGPU is required (recent Chrome or Edge with hardware acceleration). The JavaScript has been syntax-checked, but the WGSL shaders still require a real browser/GPU run. Visual quality and long-run stability are not yet validated.
