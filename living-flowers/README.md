# Living Flowers

[Play Rumour](./) in a browser or project the garden across a wall.

## v.03 · Rumour

How many times can a gesture change hands before it belongs to someone else?

The flowers pass on a movement in place of pollen. Each sees only the most recent copy. Six kinds of flower each misremember it differently. One folds the line, one falls behind, one scatters it, one mirrors it, one winds it up and one plays a little of it backwards. Each copy changes the folds of a flower and the path it dances. Smaller flowers pick up the motion a little later.

Draw on a bloom and let go. The nearest large flower takes your gesture. The last sweep of the line helps choose where the gold thread goes next. The white line at the bottom keeps your original for comparison with the latest copy in gold. Left alone, the garden starts with its own line and keeps passing it on.

## Installation

- Press **F** for fullscreen. After two seconds of stillness the controls and cursor disappear. Move or touch the screen to bring them back. Where supported, the page requests a screen wake lock during fullscreen playback. On devices without native fullscreen the same button hides the controls within the browser window.
- Tap a flower or press **B** for a figure of eight. **I** opens the artist’s note.
- **N** grows a new garden. **Space** pauses or resumes when the field has focus.
- If the device requests reduced motion the garden opens paused. Press Play to start.

## Versions

**[v.03 · Rumour](versions/v.03/)** keeps each flower’s last copy in motion until a new one arrives. A drawing is sampled at 64 points, so very fine details can disappear even on the first pass. Forms can overlap as they move.

**[v.02](versions/v.02/)** grows a layered canopy of flowers, pendant bells, branching sprays, spotted and split leaves, and ferns. The plants share a slow breeze. Petals open at different rates around fixed stems. A directional shadow pass and soft contact shadows follow the moving geometry. Veins, pigment, fine fibres and small beads of water use local surface coordinates. In a densely planted garden overlapping foliage can hide parts of a flower.

**[v.01](versions/v.01/)** is the original night garden of spiralling petals, orbiting pollen and four slowly changing colour palettes. It has much more pronounced motion and open space.

All three builds require WebGL 2 for animation. Other browsers show a still. Very large displays render at up to 8.8 million pixels before scaling to fill the screen. Each version folder contains the original entry page in `source.html`, its original scripts and preview, and a playable `index.html` with relative links and version navigation.
