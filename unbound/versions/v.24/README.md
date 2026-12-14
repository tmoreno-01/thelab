# Unbound V.24

Performance and startup recovery release.

## Changes
- Desktop defaults to 300 books (60 per layer × 5 layers); mobile defaults to 120.
- Hard population caps: 600 desktop and 240 mobile, with the per-layer limit adjusted to the selected layer count.
- Rapier solver iterations reduced from 9 to 5 for the normal runtime, with an automatic 4–6 iteration adjustment based on measured physics cost.
- Continuous collision detection is disabled for resting books and enabled only for actively driven / fast-moving bodies and opened covers.
- Initial pile construction and settling yield to the browser between batches instead of blocking the main thread.
- Reduced the maximum number of simultaneously open bindings and their additional solver iterations.
- Reduced shadow-map cost and update frequency.
- The orthographic camera now contains the complete 36:12 world at 3:1, 4:1 and fill-display ratios rather than cropping the height on wider displays.

## Notes
This is a performance-focused recovery pass. The book geometry, binding construction, paper simulation and interaction model remain based on V.23. The browser page still requires WebGL and the external Three.js / Rapier modules.
