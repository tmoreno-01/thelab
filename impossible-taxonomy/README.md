# Impossible Taxonomy — v.01

First browser-native prototype. WebGL 2 parametric 3D geometry, independent travelling deformation pulses, proximity-responsive strain, emerging subsidiary forms, procedural surface colour and bump, three-light BRDF shading and shadow mapping. No models, images or video required.

Local Chromium smoke tests at 1440, 768 and 390 CSS pixels passed renderer initialisation, pause/play and overflow checks. Native iPhone Safari and hardware performance remain unverified. This is not a full physics or topology-changing simulation; its surfaces are parametrically deformed and subsidiary forms scale in/out. Material diversity and choreography need artistic iteration.

The playable v.01 archive and exact source snapshot are in versions/v.01/.

## v.02 — independent choreography

42 bodies with five stochastic movement states, smooth transitions between angular velocities and local deformation events, six continuous parametric surface families, conservative bounding-sphere separation, five distinct material models and four-direction lighting. Removed intersecting subsidiary meshes. Wide composition, adaptive size/density on narrow screens. Exact v.01 source retained; playable v.01 receives only navigation.

Validation: GLSL ES vertex/fragment shaders compiled and linked on Mesa ES 3.2; actual 960×400 render produced with no GL errors. JavaScript syntax checked and 60-second CPU simulation at three aspect ratios retained positive sphere clearance. Browser WebGL was unavailable in this environment; native browser performance, iPhone Safari and artistic quality remain unverified. Conservative separation does not mathematically prove every deformed surface is free of self-intersection. No topology-changing physics.
