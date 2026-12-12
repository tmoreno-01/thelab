# Impossible Taxonomy · v2 - 02

[Open this version](https://tmoreno-01.github.io/thelab/impossible-taxonomy/versions/v2-02/) · [Pink spirals and yellow threads](https://tmoreno-01.github.io/thelab/impossible-taxonomy/versions/v2-02/?seed=411) · [Gold pinwheel](https://tmoreno-01.github.io/thelab/impossible-taxonomy/versions/v2-02/?seed=8347)

For an installation, open the page in hardware-accelerated Chrome, select a quality setting and press **F** for fullscreen. **Space** freezes the scene and **R** chooses a fresh seed. **Escape** restores the controls. Auto adjusts the pixel budget. The 1080p and 4K settings target fixed pixel counts at the display aspect ratio. Try `?seed=411&quality=full` to revisit an opening at 1080p. The display size and timing affect the path that follows. The page runs locally after its modules load, without external media, audio input or a rendering service. WebGPU requires HTTPS or localhost. The fallback link opens the v.25 WebGL build.

## What changed

- [Travel](abyss/gesture.js) follows ten kinds of path, including long lateral crossings, climbs, dives, slaloms, spirals and slower drifts. Each path sets a moving destination and a desired velocity. The actual trajectory depends on inertia, neighbouring shapes and travelling disturbances. The camera follows a smaller fraction of the movement so more of the journey stays visible.
- [Form](abyss/growth.js) changes on several clocks. A fold can close as the whole shape swells. A pinch travels down a local axis while the tips rotate, reverse or recoil. An analytic derivative keeps the normal and contact response aligned with the bending surface. The axial stretch trades length against cross-sectional area. Separate changes of scale and growth can still add or lose volume.
- [Geometry](abyss/anatomy.js) now draws from 26 families. Pinwheel, Bellows, Promenade and Parasol introduce staggered growth across arms, pleats, curls and ribs. At default density, 34 primary shapes carry up to 1,224 smaller sculpted forms, plus fine filaments. Some are folded away, offscreen or out of focus. A worker builds replacements as older shapes withdraw.
- [Elastic motion](abyss/physics.js) transfers changes of speed, orientation and stretch into the cage. Local pressure and length corrections run in small GPU steps. A signed-volume check backs off a step if it would turn a chamber inside out. [Steering](abyss/ecosystem.js) guides approaching shapes apart. [Clearance](abyss/clearance.js) applies a smooth compression before their shared boundary and at the camera. The main mesh, its cast shadow and the fine surface pile use the same growth mapping.
- [Material and light](abyss/radiance.js) respond to strain along the folds. Tension changes the sheen, thickness and thin-film colour. Shadows and a field of reflected light are rebuilt from the current geometry. Short-range colour exchange, temporal filtering and depth of field run in the [camera pass](abyss/optics.js). A bright thread against black is filtered separately to reduce isolated sparkles.

## Measurements

Tested on 12 December 2026 in hardware-accelerated Chrome on an Apple M3 Pro, using Metal and the non-fallback WebGPU adapter. Both fixed resolutions used seed 1927 at default density after warmup.

| Canvas | Sample | Frames | Mean fps | 95th percentile | Longest frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1920 × 1080 | 24.016 s | 1,441 | 60.0 | 16.8 ms | 16.8 ms |
| 3840 × 2160 | 24.016 s | 880 | 36.6 | 33.4 ms | 49.9 ms |

- The controls test covered fullscreen and restoration, pause and resume, speed and density changes, and four regenerations while paused. Both modes passed. At equal density, the GPU buffer and texture counts were stable across regenerations.
- Over six one-minute runs at 30 simulation steps per second, mean speed of mature shape centres increased from 0.191 to 1.669 world units per second compared with v.02-1. The samples used seeds 1927, 72, 12, 31721, 97 and 6654. The new build registered 16 hard rebounds over those 360 seconds. This measures motion in the scene, independent of camera travel.
- All 35 Node tests passed. The sweep checked 3,900 generated meshes at three detail levels. A separate clearance check sampled 133,362 pairs across 120 snapshots, including extreme outward excursions. The smallest measured gap was 1.416% of centre separation.
- Two GPU stress runs at landscape and portrait aspect ratios covered 636 simulated seconds with changing density. Across 130 checkpoints, 11,409,114 sampled positions stayed inside the limits, and none of 1,185,984 measured cage tetrahedra inverted. The mean absolute relative chamber volume error was about 3.3%. An earlier pass showed 26 inversions and 8.5% error, which led to the additional pressure correction and step check.
- The latest page and all 27 archives passed 1,512 version button destination checks at 1440 × 900 and emulated 390 × 844. The offline harness blocked the external assets of v.10 and v.21, so their renderers were outside the scope of that test. The v.08 and v.11 playable wrappers now use the literal button paths. All previous source snapshots and engine modules remain intact.

## Limits

The pressure solver works on a coarse cage. Sampling cannot rule out every self-contact inside tightly wound folds, and small translucent threads can overlap visually. The camera uses approximate indirect light and focus. Very thin bright details may still shimmer in motion. The timings cover short local runs on one GPU. Test a long session on the intended installation hardware before a show. The phone layout was emulated in Chrome.

## Archive and checks

[Source snapshot](source.html) · [Playable entry](index.html) · [Complete engine](abyss/) · [Previous version](../v.02-1/)

Run the CPU checks from the experiment directory.

```sh
ANATOMY_CASES=50 CLEARANCE_FRAMES=120 node --test tests/*.mjs
```

For the optional GPU checks, pause the experiment on the latest page and run the following in the browser console. This diagnostic uses a separate device and reads back samples.

```js
const { stress } = await import('./tests/stress.js')
await stress(1927)
await stress(31721)
```
