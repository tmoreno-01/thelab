# v.17 — Shader hotfix

Rename the reserved GLSL identifier `coherent` to `sdIntactFlag`. No intended visual or architectural behaviour changes from v.16. Prior versions preserved. Static JS and identifier checks passed. Actual browser/PLY validation not yet confirmed. Batch export intentionally deferred until the rendering error is resolved.
