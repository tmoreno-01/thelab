# Structural Drift v.33 — complete GLSL identifier migration

## Root cause
The v.32 rename correctly separated the 2D `localOffset` from the 3D `localPosition`, but two later fragment-field lookups still referenced the removed `local` identifier.

## Fix
- Update both remaining fragment-field lookups to use `localPosition.xy`.
- Keep the 2D composition field on `localOffset`.
- Keep the 3D Gaussian fragment position on `localPosition`.
- Preserve the v.32 art direction, PLY parser, source records and controls.

## Preservation
- v.30, v.31 and v.32 remain unchanged and available.
- v.33 is the new current build with a self-contained archive and source snapshot.

## Checks
- The two fragment-field lookups now use the vec3 fragment position's xy components.
- No removed `local` identifier is used in the final composition block.
- Browser WebGL2 compilation and loading the original PLY must still be confirmed in the live browser after deployment.
