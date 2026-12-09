# Structural Drift v.31 — GLSL identifier and type repair

v.31 fixes the remaining WebGL2 vertex-shader compilation errors reported after v.30.

## Root cause
The main() shader declared a vec2 local composition offset and later declared a vec3 local fragment position in the same GLSL scope. GLSL does not permit this redeclaration. The compiler then emitted cascading overload and vector-dimension diagnostics at the later projectMaterial call.

## Fix
- Renames the 2D composition offset to localOffset.
- Renames the 3D fragment position to localPosition.
- Updates every dependent expression and the projectMaterial call without changing composition maths, the PLY parser, or source data.

## Preservation
- v.30 remains unchanged and available.
- v.01–v.30 remain available.
- v.31 is a new version with a matching playable archive and source snapshot.

## Validation
- Confirmed the two conflicting declarations are now uniquely named.
- Confirmed the 3D projection call receives a vec3 local position.
- Shader brace balance and static identifier checks are performed before publication.
- A real browser WebGL2 compile and original-PLY load must still be checked after deployment.

Publication note: this version supersedes the closed draft PR and is queued as a distinct commit for deployment.
