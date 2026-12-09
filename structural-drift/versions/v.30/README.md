# Structural Drift v.30 — Anchor Fields / Shader Fix

v.30 repairs the v.29 WebGL2 vertex shader scope error.

## Cause
The final world-mode branch declared `med`, `large`, `mscale`, `rr` and `midCenter` inside a nested `else`, then referenced shared values after that nested scope had ended. A premature closing brace also ended the enclosing world block before its hierarchy and opacity calculations. This caused the cascade of undeclared identifiers and type errors.

## Fix
- Hoists shared rank and placement values into the enclosing world-mode scope.
- Keeps the world-mode block open through the final hierarchy/scale calculations.
- Preserves existing world-specific composition overrides and art direction.
- Does not change the PLY parser or require a different PLY file.

## Preservation
- v.29 remains intact as a playable archive.
- v.01–v.29 remain available.
- v.30 is the current build, with a self-contained playable archive and source snapshot.

## Checks
- GLSL vertex braces balance to zero.
- `med`, `large`, and `midCenter` share the enclosing world scope with their later uses.
- `hCount` hierarchy calculations remain inside that same world block.
- A live WebGL2 shader compile and actual PLY load still need confirmation in the browser after deployment.
