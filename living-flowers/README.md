# Living Flowers

An autonomous garden for a wall, a projection or a browser window. [Play the latest garden](./) or choose [v.01](versions/v.01/) or [v.02](versions/v.02/).

## Installation

Open the page in a WebGL 2 browser. Press **F** for fullscreen. After two seconds of stillness the controls and cursor disappear. Move or touch the screen to bring them back. Where supported, the page requests a screen wake lock during fullscreen playback. On devices without native fullscreen the same button hides the controls within the browser window.

- Move or drag to stir nearby stems.
- Click or tap to open the flowers in a slow wave. **B** starts one in the centre.
- **N** grows a new garden. **Space** pauses or resumes when the field has focus.
- If the device requests reduced motion the garden opens paused. Press Play to start.

## Versions

**[v.02](versions/v.02/)** grows a layered canopy of flowers, pendant bells, branching sprays, spotted and split leaves, and ferns. The plants share a slow breeze. Petals open at different rates around fixed stems. A directional shadow pass and soft contact shadows follow the moving geometry. Veins, pigment, fine fibres and small beads of water use local surface coordinates. In a densely planted garden overlapping foliage can hide parts of a flower.

**[v.01](versions/v.01/)** is the original night garden of spiralling petals, orbiting pollen and four slowly changing colour palettes. It has much more pronounced motion and open space.

Both builds require WebGL 2 for animation. Other browsers show a still. Very large displays render at up to 8.8 million pixels before scaling to fill the screen. Each version folder contains the original entry page in `source.html`, its original scripts and preview, and a playable `index.html` with relative links and version navigation.
