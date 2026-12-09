# Structural Drift v.27 — Monumental Excavation

v.27 refines the composition engine rather than adding a cosmetic filter layer.

## Composition system
- Adds a seed-stable hero-region field shared by source-detail and material-coverage passes
- Plans dominant structural masses, with secondary regions and quieter source-derived material around them
- Adds six visual worlds: Monumental Excavation, Tectonic Collision, Suspended Facade, Colour Territories, Ruined Wall and Dense Relic Field
- Biases random looks towards stronger structural compositions and away from uniform source-neighbourhood mosaics

## Material and renderer
- Strengthens medium-scale grouping and adjusts quality scoring to favour useful mid-scale structure
- Reduces broad underpainting and sweep footprints, opacity and blanket coverage
- Keeps hero structures crisp and gives fine residue a lower default presence
- Adds a shaped scrape / peel field to excavation, combining directional cuts with local source variation
- Improves colour separation while retaining the loaded capture's palette

## Presets
Six complete presets set both visual and material-grouping parameters. When a source is loaded, selecting a preset recombines the cached source so its material recipe is actually applied.

## Preservation
All previous playable builds v.01–v.26 remain available. Version switchers on current and archived pages include v.27.

## Known limits
Composition quality still depends on source PLY capture quality, point distribution and colour information. Synthetic diagnostics validate WebGL2 setup, not final aesthetics against every real capture.