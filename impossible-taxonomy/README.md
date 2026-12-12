# Impossible Taxonomy

## v2 - 02 — Shapes in motion

Twenty-six families of moving shapes unfold, swell, pinch and turn through a black field. Each follows its own route while pressure runs through the surface, pulling fine threads and coloured highlights along with it. Use Chrome with hardware acceleration. Press **F** for fullscreen, **R** for another starting composition and **Space** to pause.

[Play v2 - 02](https://tmoreno-01.github.io/thelab/impossible-taxonomy/versions/v2-02/) · [Build notes and measurements](versions/v2-02/README.md) · [Versioned source](versions/v2-02/abyss/)

## v.02-1 — Shapes in motion

A new WebGPU engine for a black field of changing, interwoven shapes. Twenty-two starting patterns combine with local forces, growth, travelling waves and moving light. Chrome with hardware acceleration is the primary target. On browsers without WebGPU the page offers a link to v.25.

[Play v.02-1](https://tmoreno-01.github.io/thelab/impossible-taxonomy/versions/v.02-1/) · [Build notes, controls, measurements and limits](versions/v.02-1/README.md) · [Versioned source](versions/v.02-1/abyss/)

The name starts a second series. The original v.02 is still available alongside every other build in the first series. Each page has the complete version switcher at the bottom.

## v.01

First browser-native prototype. WebGL 2 parametric 3D geometry, independent travelling deformation pulses, proximity-responsive strain, emerging subsidiary forms, procedural surface colour and bump, three-light BRDF shading and shadow mapping. No models, images or video required.

Local Chromium smoke tests at 1440, 768 and 390 CSS pixels passed renderer initialisation, pause/play and overflow checks. Native iPhone Safari and hardware performance remain unverified. This is not a full physics or topology-changing simulation; its surfaces are parametrically deformed and subsidiary forms scale in/out. Material diversity and choreography need artistic iteration.

The playable v.01 archive and exact source snapshot are in versions/v.01/.

## v.02 — independent choreography

42 bodies with five stochastic movement states, smooth transitions between angular velocities and local deformation events, six continuous parametric surface families, conservative bounding-sphere separation, five distinct material models and four-direction lighting. Removed intersecting subsidiary meshes. Wide composition, adaptive size/density on narrow screens. Exact v.01 source retained; playable v.01 receives only navigation.

Validation: GLSL ES vertex/fragment shaders compiled and linked on Mesa ES 3.2; actual 960×400 render produced with no GL errors. JavaScript syntax checked and 60-second CPU simulation at three aspect ratios retained positive sphere clearance. Browser WebGL was unavailable in this environment; native browser performance, iPhone Safari and artistic quality remain unverified. Conservative separation does not mathematically prove every deformed surface is free of self-intersection. No topology-changing physics.

## v.03 — branching tissue

Replaced the floating-body renderer with a persistent network of ten branching colonies. Stems, independently extending and retracting ribs, smaller forks, buds, folded membranes, and curved proximity-dependent links are generated as indexed geometry every update. Smooth surface normals, stable material gradients, roughness differentiation, thin-surface lighting approximation and a 1536px soft shadow map replace noisy marbling. Black background, close composition, no external media. The initial unpublished implicit-surface test was rejected in favour of this more detailed mesh network. This is not a volumetric fusion or collision-free tissue simulation; attachments can overlap, and thin-surface shading is not true optical transmission.

Validation: JavaScript syntax passed; 241 simulated frames with finite indexed geometry and four actual Mesa OpenGL ES 3.2 rendered frames, no GL errors. Chromium layout checks at 1440, 768 and 390 CSS pixels passed overflow/control visibility. Browser WebGL is disabled in the test environment, so real-time browser performance and iPhone Safari rendering remain unverified. The rendered preview is from the actual engine, not an illustration.

## v.04 — continuous volumetric growth

Replaces independent mesh surfaces with a shared 240×140×100 scalar density and pigment field. Twelve seeded colonies generate folds, perforated sheets, branching tendrils, cellular lobes, webbing and local bridges; stochastic growth targets, changing directions and branch lifecycles vary their development. One ray-marched isosurface joins overlapping density contributions without intersecting mesh boundaries. Density updates run in a Web Worker; adjacent fields are interpolated, and a conservative per-column occupancy texture skips empty space. Lighting uses density-gradient normals, directional shadow samples, ambient occlusion and thickness-dependent shading. No external media or model downloads. This is a procedural field, not a physical collision, fluid or biological simulation; thin detail is limited by grid resolution and opacity is an approximation.

Validation: JS syntax checked, 121 successive field updates generated, four actual Mesa OpenGL ES 3.2 renders compiled/linked and returned zero GL errors. Chromium layout checks at 768 and 390 CSS pixels showed no horizontal overflow and visible control buttons. Browser WebGL is disabled in the test environment, so live browser motion, performance, mobile rendering and worker integration remain unverified. The tile is an actual engine render. Earlier source snapshots preserved.

## v.05 — elastic growth networks

Removed volumetric extraction. Persistent position-based elastic chains with distance and bending constraints, local width fields, time-varying directional forces, spatial-hash contact repulsion, branch attachment, birth, retraction and retirement. Twenty main systems and up to 175 total chains at full density. Eight geometry families including open lattices, asymmetric perforated membranes, braided tendons and secondary fronds. Depth-layered close perspective, GGX lighting, shadow map, sorted translucent surfaces, antialiased directional microstriation. No external inputs.

Validation: JavaScript syntax passed; over 60 seconds of deterministic CPU simulation remained finite, with 590 branch births and 435 retirements including initial population. Three actual Mesa OpenGL ES 3.2 renders at 1.5, 5.5 and 13.5 simulated seconds, shader compilation/link passed, no GL errors. Chromium layout checks at 1440, 768 and 390 CSS pixels passed overflow. WebGL is disabled in the local browser, so real-time GPU performance and iPhone visual QA remain unverified. Collision response is node-envelope based, not exact triangle-level collision detection; crossings can still occur. Optical transmission and lighting are approximations, not path-traced. This is an experimental study, not a finished installation.

## v.06 — asynchronous growth and material succession

Five stochastic behavioural modes with independently timed events, local travelling pulses, smooth steering, tip-dependent rest lengths, and root-colony turnover. Replaced the repeated braid with asymmetrical branching lamellae, refined lattice spacing and sheet tessellation. Revised material shader uses filtered vein and microstructure detail, roughness variation, analytic studio reflections, stronger directional contrast and edge illumination. Non-volumetric mesh simulation; collisions remain approximate. No external media or models.

Validation: JS syntax passed; CPU simulation through 62.5 seconds (1,473 events, 699 branch births, 608 retirements, 24 replacement roots, finite positions at sampled checkpoints); three native Mesa OpenGL ES 3.2 renders with compiled/linked shaders and zero GL errors. Responsive layout checks at 390, 768 and 1440 CSS pixels passed. Browser WebGL unavailable in test environment; actual browser motion, frame rate, iPhone Safari and collision-free rendering remain unverified. Visual quality is still a work in progress.

## v.07 — persistent tissue accretion

Deposits and retracts actual centreline nodes instead of rescaling a fully formed chain. Each segment has its own birth time; secondary struts, membranes and branches mature behind the tip. Slow independent growth states, spatial occupancy-guided tip steering, gradual changes in width and curvature, and colony turnover. Revised material coordinates, filtered longitudinal relief, directional studio shading, 2048px soft shadow map and layered translucent membranes. Default growth speed 0.72. No external media or models.

Validation: JS syntax passed. Deterministic CPU simulation sampled at 60, 75, 90 and 105 seconds, finite positions and 1,046 new segments and 1,338 removed between first and last checkpoints. Four native EGL ES renders compiled/linked and returned zero GL errors. Actual rendered tile included. WebGL unavailable in local Chromium, so real-time browser motion, GPU performance and Safari remain unverified. Tip steering is approximate and does not guarantee mesh collision avoidance; shading is an approximation, not physically accurate transmission. Visual quality remains a work in progress.

## v.08 — reactive material fields

A complete departure from the 3D mesh engine. Three independently evolving GPU reaction-diffusion fields with advection, stochastic moving source/sink regions, persistent coverage and age channels. Layered relief shading, thin patterned membranes, contour ribs, local self-shadow approximation and black background. The fields are independently simulated and composited; they do not physically interact across layers. This is a 2.5D material study, not full 3D geometry or physically accurate light transport. No external models or media.

Validation: exact GLSL shaders compiled and linked in Mesa OpenGL ES; 180 warm-up updates and 320 further updates per layer with four rendered checkpoints and zero GL errors. Native test used independently seeded source positions, not the exact JS random sequence. JavaScript syntax passed; Chromium layout at 390, 768 and 1440 CSS pixels had no horizontal overflow. WebGL disabled in test browser; live browser animation, hardware frame rate, native Safari and artistic quality remain unverified. Thumbnail from actual engine output.

## v.09 — Morphological succession

A deep 3D composition replaces the reaction-diffusion study. Eight procedural morphology families include ribbed exoskeletons, folded translucent lamellae, coiled chambers, fine ramification and lobed tissue. Independent 12–36-second life cycles progressively reveal and taper geometry along growth coordinates, then regenerate each colony with a different family, seed and material when dormant. GPU spatial deformation, soft shadow filtering, screen-space contact shading and sorted transparent membranes. No learned model, external imagery or media. Geometry is procedural and precomputed for each lifespan, not a biological or collision-free simulation.

Validation: finite geometry and index bounds for initial and renewed colonies at desktop/mobile densities; JS syntax and mock-renderer control-flow tests through 80 seconds (215 renewals); four actual 1800×750 Mesa ES renders at 0, 7, 15 and 24 seconds, with the geometry regenerated at each sampled lifecycle, zero GL errors. Chromium layout checks at 390, 768 and 1440 CSS pixels passed. Browser WebGL is unavailable in the local environment, so live animation, hardware performance and iPhone rendering remain unverified. The reference's material realism has not been achieved.

## v.10 — specimen-driven accretion (research)

Published for user-requested browser testing. No AI. WebGPU fragment growth engine with source GLB imports. The original Mint requests failed on the user's local browser; added same-origin asset lookup, alternate Smithsonian metadata lookup, retry control and local import. No GLBs bundled yet, and alternate endpoints, shader execution and visual quality remain unverified. The lab tile retains the actual v.09 render, explicitly labelled as a previous preview. v.01–09 exact source archives remain unchanged.

## v.11 — developmental anatomy

Replaced the cropped-scan fragment system with continuous growing paths, asymmetric skeletal rails, ribs, partial membranes, branching fronds and fine secondary fibres. Each primary structure has an independent growth, maturation and retreat lifecycle. Uses vendored Three.js r159 (MIT) with physical materials, studio PMREM lighting, shadow map and antialiasing; no remote assets or AI. This returns to procedural geometry rather than preserving scanned specimens. Transparency is approximate, mesh intersections remain possible, and no real HDR capture or physical tissue solver is included. CPU geometry validated using the actual Three.js library over five checkpoints spanning 60 seconds, with finite vertices/normals and valid indices. GPU rendering, browser frame rate, visual quality and iPhone Safari not verified in this environment. Prior v.09 tile image remains explicitly labelled as an earlier preview until a real v.11 render is available.

## v.12 — surface ecology (previous local prototype)

Preserved from the standalone study: deforming perforated membranes and procedural material surfaces. Software renders were produced; browser GPU performance was not verified. User rejected the direction.

## v.13 — cellular morphogenesis

Independent topology-growing spring graphs with 38 colonies, local stochastic force events, edge rest-length expansion, soft inter-colony node repulsion, boundary accretion and removal, GPU-instanced curved cells and filaments, depth-sorted approximate translucent membranes, microrelief shading and shadow mapping. No AI, no reference images used as assets, no server. CPU simulation checked at 19.5, 34.5 and 49.5 seconds: finite node positions, 5,531 cumulative births and 1,410 removals at final checkpoint. Three actual native Mesa OpenGL renders from exported geometry with equivalent GLSL, no GL errors. Lab tile is a render of v.13, not a mockup. Browser WebGL2 disabled in the test environment, so live motion, actual GPU frame rate, Safari and complete collision avoidance remain unverified. Responsive layout shell checked at 390/768/1440 widths; archive links checked in markup. Material realism remains below the reference.

### v.13 shader hotfix — 11 December 2026

Corrected mismatched integer precision for the shared shadow uniform in the vertex and fragment stages. Reproduced the original link error for all three exact GLSL ES 300 programs using Mesa OpenGL ES 3.2; all three corrected programs compiled and linked successfully. Shader sources verified against the tested versions. No simulation, material or composition changes. Original source.html preserved. Full browser WebGL2 rendering remains unverified because the local Chromium environment cannot create a WebGL2 context.


## v.14 through v.20

Each archive includes notes on its implementation and limitations.

[v.14](versions/v.14/README.md) · [v.15](versions/v.15/README.md) · [v.16](versions/v.16/README.md) · [v.17](versions/v.17/README.md) · [v.18](versions/v.18/README.md) · [v.19](versions/v.19/README.md) · [v.20](versions/v.20/README.md)

## v.21 — Macro mutations

Six distinct mesh grammars, morph targets, independently evolving movement, pigment/bump/roughness maps, HDR lighting, shadow mapping and depth-based optical blur. Browser-native WebGL, pinned Three.js with a fallback CDN. No path tracing or collision solver. Visual quality and performance unverified.


## v.22 — Deformable membranes

v.22 — Deformable membranes. Replaces individually transformed rigid parts with 4 continuous 41 × 27 node sheets, damped Verlet integration, stretch/shear/bend distance constraints, approximate self-contact, and disjoint z ranges preventing cross-organism mesh intersections. Live native WebGL2; no CDN, video or models. Distinct procedural pigments, fiber/pore microrelief, GGX shading, backlighting and depth-map shadows. Native OpenGL ES shader compilation/linking and three 1280 × 720 rendered frames passed; CPU state finite through 385 steps. Browser runtime and device performance unverified; not a full triangle collision solver, not a volumetric soft body or path-traced renderer.


## v.23 — Living ecology

v.23 — Living ecology: 16 independent organisms in 9 separated depth layers; eight surface grammars; 8,536 deforming body vertices; growing, articulated appendages; adaptive rest lengths, damped Verlet dynamics, stretch/shear/bend and approximate foreground particle self-contact; asynchronous shape changes and offscreen life cycles. Material-specific procedural microrelief, pigment, roughness, shadows, depth fog, spores and depth-aware focus. Native OpenGL ES shaders compiled and three geometry/lighting frames rendered; finite and bounded main-body state through 214 steps. Browser WebGL2 unavailable in the test environment; full browser performance, appendage intersections and continuous triangle collision freedom not verified. No prerecorded video or external runtime.


## v.24 — Volumetric morphogenesis

v.24 — Volumetric morphogenesis. Living branching node graph with new tips, adaptive branch extension, resorption, damped dynamics and approximate node contact. Compact capsule density fields with six parameterised morphologies; surface nets reconstruct the changing isosurface with vertex smoothing. Ten independent depth-separated colonies, new local 3D procedural pigment and microrelief, revised key and rim lighting. Native OpenGL ES shaders linked and three main-pass frames rendered. Node simulation remained finite for 120 steps, including births and resorption. Chromium WebGL2 was unavailable in the test environment; actual browser motion, frame rate and collision freedom not verified. Volumetric tissue appearance remains stylised, not photorealistic.


## v.25 — Pressure skins

v.25 — Pressure skins. Closed triangulated soft skins with permanent per-vertex material coordinates; 12 organisms, 12 depth bands, 8 anatomies, 12,976 simulated skin vertices and 25,904 triangles. Damped Verlet integration with structural, shear, bend and signed-volume constraints. Independently changing rest metric and target volume drive growth, contraction and twisting; moving pressure waves. Material-specific roughness, object-attached microrelief, vein pigmentation, GGX lighting, directional shadows and optical focus. Native GLSL compiled and 3 main-pass rendered frames passed. A 90-step simulation remained finite; per-vertex material coordinates identical across sampled frames, relative volume error below 0.06%. Browser WebGL2 unavailable in the testing environment, so playback and full postprocess unverified. No full triangle collision solver, no volumetric FEM or path tracing. Fixed closed topology within individual lifetimes.
