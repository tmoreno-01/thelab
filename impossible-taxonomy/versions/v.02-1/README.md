# Impossible Taxonomy v.02-1

[Play this version](https://tmoreno-01.github.io/thelab/impossible-taxonomy/versions/v.02-1/) · [Lime and violet](https://tmoreno-01.github.io/thelab/impossible-taxonomy/versions/v.02-1/?seed=72) · [Rose and lapis](https://tmoreno-01.github.io/thelab/impossible-taxonomy/versions/v.02-1/?seed=6654)

A black field of unfurling fabric, beaten gold, enamel, blown glass and tiny moving sculptures. A close view of a single sweep can reveal a chain of polished stitches, patches where a pattern thins out, and smaller shapes turning in the gaps. The camera follows a different part of the field every few seconds. There is no recorded loop or soundtrack.

## Playback

Use Chrome with WebGPU and hardware acceleration over HTTPS or localhost. The page loads its own JavaScript and WGSL. It generates the meshes and textures on the viewer's device. There is no rendering service, external model, video, CDN or library download. A WebGL 2 link to v.25 is available if WebGPU fails.

- **F** or double-click toggles fullscreen. **Escape** returns to the controls. A tap exits the expanded view on browsers without native element fullscreen.
- **Space** pauses and resumes. **R** picks a new random seed. Density changes take several seconds as existing shapes withdraw and new ones open.
- Auto adjusts the pixel budget from measured frame time. Low, 1080p and 4K set pixel budgets at the canvas aspect ratio. Select 4K on a 16:9 exhibition screen and check performance before hiding the controls. On slower equipment start with Auto.
- Append `?seed=72&quality=ultra` to choose a starting composition and quality. The displayed seed identifies the initial conditions. Viewport, frame pacing, quality and subsequent controls can change the trajectory.

## Shapes and motion

[Geometry](abyss/anatomy.js) starts with 22 families. They include twisted ladders, pleated cloth, loose calligraphic strokes, interlocked cushions, clipped Voronoi lace, pearl clusters and smooth implicit solids with a variable number of passages. Curve sweeps use transported frames, rounded caps and extra samples at the poles. Shared edges of the implicit surfaces use tangent-plane subdivision. Two reversible shears reshape each mesh, its supports and its attachment points together. Each shear has 12 choices of profile and direction with continuously variable phase and strength. Surface normals follow the inverse transpose.

[Motion](abyss/ecosystem.js) begins with 34 large shapes at default density, with space for up to 48. The first draw samples all families before reusing one. A shape can change pace, coil, tuck, stretch, drift into a temporary group or split away. Local travelling fronts twist, scatter or draw several shapes together in succession. The field favours less common families as openings appear. New shapes can inherit colour and structural traits with changes. A [worker](abyss/nursery.js) builds replacement meshes and transfers them to the render thread. Individual details emerge from their attachments at different times. Topology is determined at construction and revealed through growth. New topology enters with new shapes.

[Miniatures](abyss/ornaments.js) use an instanced periodic grid, with three strings of twelve forms per large shape. Their profiles, folds, speed, phase and size vary. That gives 1,224 possible miniature meshes at the default density, with some hidden, dormant, distant or outside the frame. Their geometry is separate from the 4,320 drifting fleck and burst instances. [Trailing threads](abyss/silk.js) use pinned chains with drag and momentum.

## Motion and contact

The [GPU solver](abyss/physics.js) advances an elastic cage with local stiffness, damping, distance and bending links, contracting rest lengths and signed tetrahedral volume constraints. It projects once per small substep, using one to four substeps. A two-scale spatial hash gathers nearby contact spheres. A separate pass compares up to 256 sampled surface points per shape and transfers self-contact corrections to the supporting nodes. Two workgroup iterations protect compressed tetrahedra after the main projection. The approach follows [XPBD](https://mmacklin.com/xpbd.pdf) and [Small Steps](https://mmacklin.com/smallsteps.pdf) with multipliers reset for each small step.

The [clearance model](abyss/clearance.js) lets shapes approach and occasionally rebound. Each pair shares the space between its centres according to current scale, leaving a small inset. As a fold approaches its boundary it compresses along rays from the centre. The fourth norm bounds the maximum pressure from all planes at once. Triangles whose vertices lie inside the same convex region also lie inside it. The shadow pass, motion vectors, filaments and miniatures use the same separation rule. This can shorten or flatten a crowded shape. Pressure inside the cage and the visible compression of the outer surface are separate approximations.

## Materials and light

The [material atlas](abyss/materials.js) combines periodic [Gray–Scott pigment](https://www.karlsims.com/rd.html), nap, fibres and fine inclusions. Each local finish blends a different amount of twill, chain stitch, irregular metallic edging, lacquer and iridescence. Rest coordinates preserve the placement of worn areas across folds. A [surface-gradient normal](https://jcgt.org/published/0009/03/04/) follows the deformed tangent plane. The lighting model combines anisotropic GGX, a cloth sheen lobe, thin-film interference and thickness-dependent transmission. [Filament's material notes](https://github.com/google/filament/blob/main/docs/Filament.md.html) informed the shading choices.

[Afterlight](https://afterlight-piscine-des-ormes.openai.chatgpt.site/) inspired the separation of direct light, diffuse transport and camera effects. Moving shapes prevent reuse of fixed surface illumination. Each frame [the renderer](abyss/radiance.js) draws the current deformed geometry into a 2,048² reflective shadow map. It gathers 80 samples at each of 32 × 16 × 32 probe positions, storing an average and three directional colour terms. [Low-order irradiance](https://graphics.stanford.edu/papers/envmap/) keeps these fields compact. The result estimates a diffuse bounce from the light's view. It can miss occluded contributors and leak light across narrow gaps.

The camera pass adds filtered shadows, a moving rear light, local specular highlights and shaped reflections. [Optics](abyss/optics.js) adds short-range screen-space colour exchange and occlusion, restrained shadowed scattering, motion-vector reprojection with history rejection, depth-dependent lens blur and four levels of highlight spread. Black space receives no background fog. Rotating the occlusion pattern once per frame lets neighbouring pixels reuse cached samples. The final image is tone-mapped from linear floating-point buffers to SDR.

## Archive

[The source snapshot](source.html) is the exact latest-page entry point at release. [The playable copy](index.html) adjusts only relative paths. Both load the same immutable [versioned modules](abyss/). The Lab thumbnail is a frame rendered by this engine. Earlier source snapshots, including the original v.02 and v.25, are preserved.

## Measurements on 12 December 2026

Local hardware-accelerated Chrome 158.0.8127.109, Apple M3 Pro, Metal, non-fallback adapter. The same seed (1927) and default density were timed at both fixed canvas sizes after a 2.6-second warm-up. The initial set had 1,285,484 main mesh triangles before the instanced details. Results use animation frame timestamps, with a check that the app advanced on every frame.

| Canvas | Sample | Frames | Mean fps | 95th percentile frame | Longest frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1920 × 1080 | 24.016 s | 1,441 | 60.0 | 16.7 ms | 16.8 ms |
| 3840 × 2160 | 24.016 s | 1,081 | 45.0 | 33.4 ms | 33.5 ms |

Separating opaque geometry from translucent surfaces allowed early rejection of hidden samples. The previous blended 4K run averaged 29.2 fps over 22 seconds. The final test retained full lighting, occlusion and depth-of-field sampling. The 4K average includes a mixture of 16.7 and 33.3 ms intervals. It does not establish a locked frame rate over a whole installation.

- Both modes passed pause, resume, native canvas-only fullscreen, restore, slow and fast playback, density changes and four regenerations while paused. Graphics resource counts returned to 84 buffers and 17 textures at equal density. These are short allocation checks. A full-day soak and an RTX 3090 run remain outstanding.
- The geometry sweep generated 3,300 meshes across all 22 families and three detail levels. It checked finite geometry, indices, normals, binding weights, constraint limits and extreme parameter values. Separate motion tests checked 128 openings and density changes in landscape and portrait.
- Two GPU simulation runs, seeds 1927 and 31721, advanced 15,842 steps over 636 simulated seconds. They generated 309 main meshes, 213 of them during playback, and 67 travelling fronts. There was one high-speed rebound. Across 130 checkpoints, the renderer's own deformation function produced zero separation-plane violations among 10,802,648 sampled main-surface points. This is a sample, not continuous triangle collision detection.
- The mean absolute local volume error at the checkpoints was about 3.8%. One cage tetrahedron inverted among 1,077,705 observations. Self-contact is approximate. Tightly curled parts of a single shape can still overlap. Fine strands can shimmer, and transparency ordering and out-of-focus edges can show artifacts in crowded views.
- The version switcher was tested on the latest page and all 26 archives at 1440 × 900 and emulated 390 × 844. The tests captured the destinations of 1,404 clicks and taps and checked the target pages separately. The offline check blocks the older externally hosted dependencies in v.10 and v.21. Native mobile GPU performance remains unverified.

Run the CPU suite from the experiment directory with a current Node release.

```sh
ANATOMY_CASES=50 CLEARANCE_FRAMES=120 node --test tests/*.mjs
```

For the optional GPU test, pause the latest page and run these commands in the Chrome console. This diagnostic creates a separate device and reads back samples. The artwork itself runs without these readbacks.

```js
const { stress } = await import('./tests/stress.js')
await stress(1927)
await stress(31721)
```
