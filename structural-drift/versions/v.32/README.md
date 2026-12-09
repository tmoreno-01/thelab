# Structural Drift v.32 — shader identifier repair

## Root cause
The v.31 rename removed the duplicate `local` declaration but left two stale references to the old identifier in composition families 2 and 3. Those expressions must read the 2D `localOffset` value.

## Fix
- Correct both remaining `local.x` references to `localOffset.x`.
- Keep the 3D Gaussian fragment vector named `localPosition`.
- Pass the vec3 `localPosition` to `projectMaterial`.
- Preserve the v.31 art direction, PLY parser, source records and controls.

## Preservation
- v.30 and v.31 remain unchanged and available.
- v.32 is the new current build with a self-contained archive and source snapshot.

## Checks
- No stale `local.x` references remain in the composition block.
- The 2D offset and 3D fragment position use distinct identifiers.
- The projection call receives a vec3.
- Browser WebGL2 compilation and loading the original PLY must still be confirmed in the live browser after deployment.
