# Living Flowers

[Play v.01](versions/v.01/) · Generative installation for LifeAfterLogic Lab

Six imaginary flower families grow on a dark field. Their petals fold into spirals, their filaments let go of pollen, and waves of colour drift through the garden. The first arrangement is composed for the shape of the screen. Each new garden varies the species, pigment, scale and position of the blooms.

## Installation

Open the page in a WebGL 2 browser. Press **F** for fullscreen. After two seconds of stillness the controls and cursor disappear. Move or touch the screen to bring them back. Where supported the page requests a screen wake lock during fullscreen playback. On devices without native fullscreen the same button hides the controls within the browser window.

- Move or drag to bend nearby stems.
- Click or tap to set off a travelling bloom. **B** starts one in the centre.
- **N** grows a new garden. **Space** pauses or resumes when the field has focus.
- If the device requests reduced motion the garden opens paused. Press Play to start.

## Version note

**v.01** is the first playable garden, with procedural petal meshes, pollen, four slowly changing colour palettes and autonomous bloom waves. It requires WebGL 2 for animation. Other browsers show a still. Very large displays render at up to 8.8 million pixels before scaling to fill the screen.

The original entry page is preserved in [source.html](versions/v.01/source.html). The adjacent scripts and preview are exact copies of the v.01 assets. The playable archive adjusts only relative navigation and icon paths.
