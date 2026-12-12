# 09 — Full Employment · v.01

One shoeprint starts the shift. The first cleaner removes it and leaves two behind. When the backlog outgrows the workforce, more cleaners arrive. Pairs form, lines sweep the floor, and relay teams take turns stopping to scrub. Each line measures the number of prints removed per worker and can try a different technique on its next shift.

## Playing

Open the Lab’s `full-employment/` page or its playable archive at `full-employment/versions/v.01/`. The camera pulls back automatically. Tap a cleaner to follow them, drag to explore, or scroll or pinch to change scale. Tap again or press 0 to restore the automatic view. The speed button switches between 1× and 3×.

Space stops the work. The ink clears and the figures stand still. Start work to set them moving again, or press R to return to the original shoeprint. M toggles sound and F toggles fullscreen. With reduced motion enabled the first shift waits for Start work.

## Implementation and limits

The simulation runs locally on a canvas. Each step deposits a mark and each mop checks the floor around its head. At a distance the marks become dry brush strokes. The workforce is capped at 2,400 and residual ink dries over 15 seconds to keep long runs bounded. The figures can overlap where routes intersect. On devices without native fullscreen the fullscreen control hides the interface after three seconds.

The shoe tread, brush texture and optional stereo sound are generated in the browser. The two WebP sheets contain original orthographic renders of a jointed 3D figure. To regenerate the sheets and their frame coordinates, run `python3 build/workers.py` with a C++17 compiler and Python 3.9+ with Pillow 10 or newer and WebP support. The tile shows a frame from the simulation.

This directory contains the runtime files for v.01. `source.html` is an exact snapshot of the original experiment page with its original relative paths. The playable archive adds a base URL and labels the version button for replay.
