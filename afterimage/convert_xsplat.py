#!/usr/bin/env python3
"""
Convert an official X-Splat training checkpoint into two browser-ready 3DGS PLYs.

Outputs:
  surface_rgb.ply       the original photographic surface set
  interior_density.ply  the non-surface X-ray density Gaussians, colour-mapped for artwork

This is an artistic display conversion, not a physically exact X-ray renderer.
Only run pickle files obtained from the official X-Splat release or another source you trust.
"""
from __future__ import annotations

import argparse
import json
import pickle
from pathlib import Path

import numpy as np
from plyfile import PlyData, PlyElement

C0 = 0.28209479177387814

# A restrained spectral/oxidised palette: ink -> deep blue -> mineral teal -> rose -> bone.
PALETTE = np.array([
    [15, 18, 39],
    [34, 67, 105],
    [65, 145, 155],
    [169, 151, 174],
    [238, 211, 184],
], dtype=np.float32) / 255.0


def arr(data, *names):
    for name in names:
        if name in data and data[name] is not None:
            return np.asarray(data[name])
    raise KeyError("Checkpoint is missing all of these fields: " + ", ".join(names))


def find_checkpoint(path: Path) -> Path:
    if path.is_file():
        return path
    candidates = list(path.rglob("iteration_*.pickle"))
    if not candidates:
        raise FileNotFoundError(
            f"No iteration_*.pickle checkpoint found under {path}. "
            "Extract xsplat_checkpoints_and_results.zip first."
        )
    def iteration_number(p: Path) -> int:
        try:
            return int(p.stem.split("_")[-1])
        except ValueError:
            return -1
    candidates.sort(key=lambda p: (iteration_number(p), str(p)), reverse=True)
    print("Found checkpoints:")
    for item in candidates:
        print("  " + str(item))
    if len(candidates) > 1:
        print("\nUsing the highest-iteration checkpoint shown first.")
    return candidates[0]


def sample_rows(indices: np.ndarray, max_count: int, seed: int, weights=None) -> np.ndarray:
    if max_count <= 0 or len(indices) <= max_count:
        return indices
    rng = np.random.default_rng(seed)
    if weights is None:
        chosen = rng.choice(indices, size=max_count, replace=False)
    else:
        w = np.asarray(weights, dtype=np.float64)
        w = np.clip(w, 0.0, None)
        # Keep a broad sample while gently favouring stronger density.
        w = 0.25 + 0.75 * (w / max(float(w.max()), 1e-12))
        w /= w.sum()
        chosen = rng.choice(indices, size=max_count, replace=False, p=w)
    return np.sort(chosen)


def write_gaussian_ply(path: Path, xyz, f_dc, f_rest, opacity, scaling, rotation):
    n = len(xyz)
    names = (
        ["x", "y", "z", "nx", "ny", "nz"]
        + [f"f_dc_{i}" for i in range(f_dc.shape[1])]
        + [f"f_rest_{i}" for i in range(f_rest.shape[1])]
        + ["opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
    )
    columns = np.concatenate(
        [
            xyz.astype(np.float32, copy=False),
            np.zeros((n, 3), dtype=np.float32),
            f_dc.astype(np.float32, copy=False),
            f_rest.astype(np.float32, copy=False),
            opacity.reshape(n, 1).astype(np.float32, copy=False),
            scaling.astype(np.float32, copy=False),
            rotation.astype(np.float32, copy=False),
        ],
        axis=1,
    )
    vertex = np.empty(n, dtype=[(name, "f4") for name in names])
    vertex[:] = list(map(tuple, columns))
    PlyData([PlyElement.describe(vertex, "vertex")], text=False).write(str(path))
    print(f"Wrote {path}  ({n:,} Gaussians, {path.stat().st_size / 1e6:.1f} MB)")


def density_colours(rho: np.ndarray) -> np.ndarray:
    values = np.log10(np.maximum(rho, 1e-12))
    lo, hi = np.percentile(values, [2.0, 99.0])
    t = np.clip((values - lo) / max(float(hi - lo), 1e-8), 0.0, 1.0)
    pos = t * (len(PALETTE) - 1)
    idx = np.minimum(pos.astype(np.int32), len(PALETTE) - 2)
    frac = (pos - idx)[:, None]
    return PALETTE[idx] * (1.0 - frac) + PALETTE[idx + 1] * frac


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", required=True, help="Full X-Splat iteration_*.pickle checkpoint, or a folder containing checkpoints")
    parser.add_argument("--output-dir", default="afterimage_assets", help="Folder for the two output PLYs")
    parser.add_argument("--surface-ply", default=None, help="Optional existing gaussians_rgb.ply if the supplied pickle is X-ray-only")
    parser.add_argument("--max-gaussians", type=int, default=450000, help="Maximum Gaussians per output layer; 0 keeps all")
    parser.add_argument("--density-gain", type=float, default=1.8, help="Artistic opacity gain for the density-to-alpha conversion")
    args = parser.parse_args()

    checkpoint_path = find_checkpoint(Path(args.checkpoint).expanduser())
    output_dir = Path(args.output_dir).expanduser()
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"Reading trusted X-Splat checkpoint: {checkpoint_path}")
    with checkpoint_path.open("rb") as handle:
        data = pickle.load(handle)

    xyz = arr(data, "xyz").astype(np.float32)
    density_raw = arr(data, "density").astype(np.float32).reshape(-1)
    log_scale = arr(data, "scaling", "scale").astype(np.float32)
    rotation = arr(data, "rotation").astype(np.float32)
    if log_scale.ndim != 2 or log_scale.shape[1] != 3:
        raise ValueError(f"Expected Gaussian scales shaped (N, 3), got {log_scale.shape}")
    if rotation.ndim != 2 or rotation.shape[1] != 4:
        raise ValueError(f"Expected Gaussian rotations shaped (N, 4), got {rotation.shape}")
    if len(xyz) != len(density_raw):
        raise ValueError("xyz and density have different Gaussian counts")

    surface_path = output_dir / "surface_rgb.ply"
    interior_path = output_dir / "interior_density.ply"

    if all(k in data and data[k] is not None for k in ("features_dc", "features_rest", "opacity")):
        mask_data = data.get("surface_mask")
        if mask_data is None:
            surface_mask = np.ones(len(xyz), dtype=bool)
        else:
            surface_mask = np.asarray(mask_data).reshape(-1).astype(bool)
        if len(surface_mask) != len(xyz):
            raise ValueError("surface_mask does not match the Gaussian count")

        surface_indices = np.flatnonzero(surface_mask)
        surface_indices = sample_rows(surface_indices, args.max_gaussians, 17)
        dc_all = np.asarray(data["features_dc"], dtype=np.float32)
        rest_all = np.asarray(data["features_rest"], dtype=np.float32)
        if dc_all.ndim == 3:
            dc_all = np.transpose(dc_all, (0, 2, 1)).reshape(len(xyz), -1)
        else:
            dc_all = dc_all.reshape(len(xyz), -1)
        if rest_all.ndim == 3:
            rest_all = np.transpose(rest_all, (0, 2, 1)).reshape(len(xyz), -1)
        else:
            rest_all = rest_all.reshape(len(xyz), -1)
        write_gaussian_ply(
            surface_path,
            xyz[surface_indices],
            dc_all[surface_indices],
            rest_all[surface_indices],
            np.asarray(data["opacity"], dtype=np.float32).reshape(len(xyz), -1)[surface_indices, 0],
            log_scale[surface_indices],
            rotation[surface_indices],
        )
        interior_indices = np.flatnonzero(~surface_mask)
    else:
        if not args.surface_ply:
            raise ValueError(
                "This pickle has no RGB surface parameters. Supply --surface-ply with the matching "
                "official gaussians_rgb.ply, or use the full iteration_*.pickle checkpoint."
            )
        import shutil
        shutil.copy2(Path(args.surface_ply).expanduser(), surface_path)
        print(f"Copied matching RGB surface: {surface_path}")
        interior_indices = np.arange(len(xyz))

    rho_all = np.logaddexp(0.0, density_raw).astype(np.float32)
    interior_indices = sample_rows(
        interior_indices, args.max_gaussians, 29, weights=rho_all[interior_indices]
    )
    if len(interior_indices) == 0:
        raise ValueError("No interior Gaussians found. Use a full joint X-Splat checkpoint with surface_mask.")

    rho = rho_all[interior_indices]
    scales_linear = np.exp(np.clip(log_scale[interior_indices], -12.0, 8.0))
    geometric_scale = np.cbrt(np.maximum(np.prod(scales_linear, axis=1), 1e-18))
    optical_depth = rho * (2.0 * geometric_scale) * max(args.density_gain, 0.01)
    alpha = np.clip(1.0 - np.exp(-optical_depth), 0.015, 0.97)
    opacity_logits = np.log(alpha / (1.0 - alpha)).astype(np.float32)

    rgb = density_colours(rho)
    dc = ((rgb - 0.5) / C0).astype(np.float32)
    # SH degree 3: 15 higher-order coefficients per colour channel.
    rest = np.zeros((len(interior_indices), 45), dtype=np.float32)
    write_gaussian_ply(
        interior_path,
        xyz[interior_indices],
        dc,
        rest,
        opacity_logits,
        log_scale[interior_indices],
        rotation[interior_indices],
    )

    manifest = {
        "source_checkpoint": checkpoint_path.name,
        "source_gaussians": int(len(xyz)),
        "surface_gaussians": int(len(surface_indices)) if "surface_indices" in locals() else None,
        "interior_gaussians": int(len(interior_indices)),
        "surface_file": surface_path.name,
        "interior_file": interior_path.name,
        "density_display": "softplus density mapped to Gaussian alpha using mean physical scale; artistic approximation, not a physically exact X-ray renderer",
        "palette": "ink / mineral teal / rose / bone",
        "license_note": "X-Splat released checkpoints and data are CC BY-NC 4.0; the software is research/evaluation only, non-commercial. Check upstream terms before redistribution or commercial use.",
    }
    (output_dir / "afterimage_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("\nConversion complete. Load BOTH PLY files into AFTERIMAGE:")
    print(f"  Surface:  {surface_path.resolve()}")
    print(f"  Interior: {interior_path.resolve()}")


if __name__ == "__main__":
    main()
