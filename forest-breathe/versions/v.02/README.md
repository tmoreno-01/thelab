# Forest Breathe v.02

A real-time Three.js walk through a captured forest. The camera climbs a spline through the scan for 37 seconds at normal speed. Each pass changes the viewpoint slightly and generates a new sequence of light and sound.

Touch the trees to send light through their neighbours. Drag to look around. The wheel and up or down arrows move along the path. The speed button cycles between 1×, 1.5×, 2× and 0.5×. P switches between splats and their centres, M toggles sound, Space pauses and F opens fullscreen. Sound starts muted. With reduced motion enabled, start with Play or a tap on the scene.

## From scan to particles

[Forest Scan](https://superspl.at/scene/259c0051) by **draftmode**, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), was made with RealityScan and LichtFeld Studio. This adaptation crops, quantises, recolours, lights and animates the scan. The scan, adapted data files and rendered preview retain that attribution. The work takes inspiration from [A Conversation Between Trees by Dan Hoopert](https://cifra.com/project/a-conversation-between-trees). This is a different location and an independent renderer and score.

- The original SOG v2 scene has 2,142,439 Gaussians. The selected trail uses 1,638,400 on desktop and 983,040 on small screens and coarse pointers. The most visible 327,680 records arrive first. Each additional block is 5 MiB.
- Each 16-byte record carries its centre, three log scales, an orientation quaternion, opacity and colour. The packer evaluates degree-three spherical harmonics for a viewpoint along the path. Colour stays fixed as you turn your head. Very close foliage and the edges of the capture can look soft or stretched.
- A Web Worker culls and depth-sorts Gaussian IDs. The WebGL 2 shader projects the covariance of each oriented ellipsoid into screen space and composites the resulting footprints from back to front.
- Travelling waves change the colour, footprint and displacement of the original splats. Each particle keeps its Gaussian ID. Points mode takes every footprint back to a small grain at its recorded centre.
- A spatial index of the first data block connects the light sources and filaments to the scan. Taps search this block for a surface near the view ray. Each activated location supplies local density, green-channel intensity and stereo position to the Web Audio score.

## Running and rebuilding

Serve the repository root over HTTP and open `forest-breathe/`. No build step is needed. The archived player uses the same modules and the existing local Three.js library in `../v.01/three/`. The Lab tile is a still from the renderer.

To regenerate the data from the original SOG v2 files, put `meta.json` and the seven WebP data maps in one directory. Run `python3 build/pack.py /path/to/scene` from this version folder with NumPy and Pillow installed.

The [v.01 archive](../v.01/) keeps the earlier depth studies and Wytham beech laser scan. Its first two views support only limited parallax.
