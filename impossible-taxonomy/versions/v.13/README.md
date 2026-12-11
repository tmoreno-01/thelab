
## v.13 — cellular morphogenesis

Independent topology-growing spring graphs with 38 colonies, local stochastic force events, edge rest-length expansion, soft inter-colony node repulsion, boundary accretion and removal, GPU-instanced curved cells and filaments, depth-sorted approximate translucent membranes, microrelief shading and shadow mapping. No AI, no reference images used as assets, no server. CPU simulation checked at 19.5, 34.5 and 49.5 seconds: finite node positions, 5,531 cumulative births and 1,410 removals at final checkpoint. Three actual native Mesa OpenGL renders from exported geometry with equivalent GLSL, no GL errors. Lab tile is a render of v.13, not a mockup. Browser WebGL2 disabled in the test environment, so live motion, actual GPU frame rate, Safari and complete collision avoidance remain unverified. Responsive layout shell checked at 390/768/1440 widths; archive links checked in markup. Material realism remains below the reference.

### v.13 shader hotfix — 11 December 2026

Corrected mismatched integer precision for the shared shadow uniform in the vertex and fragment stages. Reproduced the original link error for all three exact GLSL ES 300 programs using Mesa OpenGL ES 3.2; all three corrected programs compiled and linked successfully. Shader sources verified against the tested versions. No simulation, material or composition changes. Original source.html preserved. Full browser WebGL2 rendering remains unverified because the local Chromium environment cannot create a WebGL2 context.
