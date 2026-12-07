# AFTERIMAGE — LifeAfterLogic Lab

**A specimen holds two versions of itself: the surface recorded by light, and the hidden density beneath it.**

Test page: https://tmoreno-01.github.io/thelab/afterimage/

## First test: use a pretrained X-Splat checkpoint

1. Download the 63 MB [X-Splat checkpoints and results archive](https://huggingface.co/datasets/zezeaaa/X-Splat/resolve/main/xsplat_checkpoints_and_results.zip).
2. Extract it. The archive includes pretrained insect and flower models.
3. Choose one full joint checkpoint named `iteration_15000.pickle` (or the highest iteration in that specimen's folder). Prefer one of the flower specimens for this experiment. The flower checkpoint folders are named for the Tulip and Eustoma captures.
4. Download `convert_xsplat.py` and `convert_xsplat_windows.bat` from this folder.
5. For the easiest Windows setup, drag the specimen folder or its `iteration_*.pickle` file onto `convert_xsplat_windows.bat`. It installs NumPy and runs the converter. Alternatively, install them manually:

   ```powershell
   py -m pip install numpy
   ```

6. Run the converter, pointing at the checkpoint file or its specimen folder:

   ```powershell
   py convert_xsplat.py --checkpoint "C:\path\to\data\checkpoints\flower\SPECIMEN" --output-dir "C:\afterimage_assets"
   ```

   If you point at a folder containing more than one specimen, the script chooses the highest-iteration checkpoint it finds. Prefer pointing at the individual specimen folder.

7. The converter writes:
   - `surface_rgb.ply` — the original X-Splat photographic surface set
   - `interior_density.ply` — the non-surface Gaussians, with X-ray density mapped to an artistic spectral colour and display opacity
   - `afterimage_manifest.json` — source and conversion notes

8. Open the test page and load the two matching PLYs in the Surface / RGB and Interior / density slots.

The conversion is CPU-only. You do not need to install X-Splat, PyTorch, CUDA extensions, or retrain anything for this first test.

## What the experiment does

- Keeps the original photographic surface and internal density as separate Gaussian layers.
- Unfolds the hidden density away from the surface.
- Creates delayed, independently deforming ghost copies of both layers.
- Uses density-coloured interior Gaussians to create a spectral, mineral-like internal sculpture.
- Lets the two layers drift, fracture, bloom and overlap.
- Supports camera orbit, still capture and browser video recording.

The X-ray density-to-opacity conversion uses softplus density and a Gaussian-scale path-length approximation with an artistic display gain (default 60). It is designed to make the hidden volume legible as a translucent artwork layer, not to reproduce a physically exact X-ray projection. The surface PLY retains the official X-Splat SH and opacity parameters.

## Performance

The converter defaults to a maximum of 450,000 Gaussians per layer to keep the browser responsive. Set `--max-gaussians 0` to keep every Gaussian if your browser and GPU can handle it.

## Important licence note

The archive README states CC BY-NC 4.0 for the supplied checkpoints. Its DATA.md also notes that the Flower source dataset has separate terms. Cite X-Splat and Ijiri et al. (2014), and treat the resulting Flower-derived assets as non-commercial experimental material unless the relevant rights holders grant broader permission. Check the upstream terms before redistribution.

Sources:
- [X-Splat code](https://github.com/zezeaaa/X-Splat)
- [X-Splat data and pretrained checkpoints](https://huggingface.co/datasets/zezeaaa/X-Splat)
- [X-Splat dataset instructions](https://github.com/zezeaaa/X-Splat/blob/main/DATA.md)
