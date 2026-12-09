# Structural Drift v.28 — Shader Fix

v.28 is a renderer hotfix for the v.27 Monumental Excavation build.

## Fix
- Declares the hero-region field before it is used to scale the coverage-pass fragments
- Re-evaluates the same field after the position mutation, preserving the intended post-mutation regional contrast
- Leaves the v.27 composition worlds, presets, source grouping and art direction unchanged

## Preservation
- v.27 remains preserved exactly as originally published, including its shader-order bug
- v.01–v.27 remain available as playable archives
- v.28 is the current playable build and is linked from every current and archived version switcher

## Validation
The shader source has been checked for declaration order: the first use of `heroField` in the coverage vertex path now follows its declaration. A live WebGL2 shader compile and real-capture PLY smoke test should still be confirmed in the browser after deployment.
