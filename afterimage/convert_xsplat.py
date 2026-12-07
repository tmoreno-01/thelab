#!/usr/bin/env python3
"""Convert a joint X-Splat checkpoint into two browser-ready 3DGS PLY layers.

Outputs:
  surface_rgb.ply       original RGB surface Gaussians and spherical harmonics
  interior_density.ply  non-surface Gaussians, coloured by X-ray density

Density-to-opacity is an artistic display approximation, not a physically exact
X-ray projection. Only use checkpoints from sources you trust.
"""
from __future__ import annotations

import argparse
import json
import pickle
from pathlib import Path

import numpy as np

C0 = 0.28209479177387814
PALETTE = np.array([
    [17, 24, 43], [35, 73, 111], [67, 145, 153],
    [147, 132, 174], [202, 145, 154], [235, 211, 187],
], dtype=np.float32) / 255.0


class NumpyCheckpointUnpickler(pickle.Unpickler):
    """Allow only NumPy array reconstruction used by official X-Splat checkpoints."""
    def find_class(self, module, name):
        if module in ("numpy.core.numeric", "numpy._core.numeric") and name == "_frombuffer":
            core = getattr(np, "_core", np.core)
            return core.numeric._frombuffer
        if module == "numpy" and name == "dtype":
            return np.dtype
        raise pickle.UnpicklingError(f"Disallowed checkpoint object: {module}.{name}")


def read_checkpoint(path: Path):
    with path.open("rb") as handle:
        return NumpyCheckpointUnpickler(handle).load()


def find_checkpoint(path: Path) -> Path:
    if path.is_file():
        return path
    candidates = list(path.rglob("iteration_*.pickle"))
    if not candidates:
        raise FileNotFoundError(f"No iteration_*.pickle checkpoint found under {path}")
    def iteration_number(p: Path) -> int:
        try:
            return int(p.stem.rsplit("_", 1)[-1])
        except ValueError:
            return -1
    candidates.sort(key=lambda p: (iteration_number(p), str(p)), reverse=True)
    print("Using checkpoint:", candidates[0])
    return candidates[0]


def sample_rows(indices: np.ndarray, maximum: int, seed: int, weights=None) -> np.ndarray:
    if maximum <= 0 or len(indices) <= maximum:
        return indices
    rng = np.random.default_rng(seed)
    if weights is None:
        chosen = rng.choice(indices, size=maximum, replace=False)
    else:
        w = np.asarray(weights, dtype=np.float64)
        w = np.clip(w, 0.0, None)
        w = 0.25 + 0.75 * (w / max(float(w.max()), 1e-12))
        w /= w.sum()
        chosen = rng.choice(indices, size=maximum, replace=False, p=w)
    return np.sort(chosen)


def normalise_quaternions(rotation: np.ndarray) -> np.ndarray:
    q = np.asarray(rotation, dtype=np.float32).copy()
    norm = np.linalg.norm(q, axis=1, keepdims=True)
    bad = norm[:, 0] < 1e-10
    q /= np.maximum(norm, 1e-10)
    q[bad] = (1.0, 0.0, 0.0, 0.0)
    return q


def density_colours(density: np.ndarray) -> np.ndarray:
    values = np.log10(np.maximum(density, 1e-12))
    low, high = np.percentile(values, [2.0, 99.0])
    t = np.clip((values - low) / max(float(high - low), 1e-8), 0.0, 1.0)
    t = t ** 0.82
    position = t * (len(PALETTE) - 1)
    index = np.minimum(position.astype(np.int32), len(PALETTE) - 2)
    fraction = (position - index)[:, None]
    return PALETTE[index] * (1.0 - fraction) + PALETTE[index + 1] * fraction


def write_gaussian_ply(path: Path, xyz, f_dc, f_rest, opacity, scaling, rotation):
    """Write a binary little-endian Graphdeco-compatible Gaussian PLY."""
    n = len(xyz)
    names = (
        ["x", "y", "z", "nx", "ny", "nz"]
        + [f"f_dc_{i}" for i in range(3)]
        + [f"f_rest_{i}" for i in range(45)]
        + ["opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
    )
    columns = np.concatenate([
        np.asarray(xyz, dtype=np.float32),
        np.zeros((n, 3), dtype=np.float32),
        np.asarray(f_dc, dtype=np.float32).reshape(n, 3),
        np.asarray(f_rest, dtype=np.float32).reshape(n, 45),
        np.asarray(opacity, dtype=np.float32).reshape(n, 1),
        np.asarray(scaling, dtype=np.float32).reshape(n, 3),
        normalise_quaternions(rotation),
    ], axis=1)
    vertex = np.empty(n, dtype=[(name, "<f4") for name in names])
    for column, name in enumerate(names):
        vertex[name] = columns[:, column]
    header = (
        "ply\nformat binary_little_endian 1.0\n"
        f"element vertex {n}\n"
        + "".join(f"property float {name}\n" for name in names)
        + "end_header\n"
    )
    with path.open("wb") as handle:
        handle.write(header.encode("ascii"))
        vertex.tofile(handle)
    print(f"  {path.name}: {n:,} Gaussians · {path.stat().st_size / 1e6:.1f} MB")


def convert(checkpoint: dict, output: Path, max_gaussians: int, density_gain: float):
    xyz = np.asarray(checkpoint["xyz"], dtype=np.float32)
    density = np.logaddexp(0.0, np.asarray(checkpoint["density"], dtype=np.float32).reshape(-1))
    scaling = np.minimum(np.asarray(checkpoint["scaling"], dtype=np.float32), 15.0)
    rotation = np.asarray(checkpoint["rotation"], dtype=np.float32)
    surface_mask = checkpoint.get("surface_mask")
    if surface_mask is None:
        raise ValueError("This is not a full joint X-Splat checkpoint: surface_mask is missing.")
    surface_mask = np.asarray(surface_mask, dtype=bool).reshape(-1)
    if len(xyz) != len(density) or len(xyz) != len(surface_mask):
        raise ValueError("xyz, density and surface_mask have inconsistent Gaussian counts")

    n = len(xyz)
    dc = np.asarray(checkpoint["features_dc"], dtype=np.float32)
    rest = np.asarray(checkpoint["features_rest"], dtype=np.float32)
    dc = dc.transpose(0, 2, 1).reshape(n, 3) if dc.ndim == 3 else dc.reshape(n, 3)
    rest = rest.transpose(0, 2, 1).reshape(n, 45) if rest.ndim == 3 else rest.reshape(n, 45)
    opacity = np.asarray(checkpoint["opacity"], dtype=np.float32).reshape(n, -1)[:, 0]

    surface_indices = sample_rows(np.flatnonzero(surface_mask), max_gaussians, 17)
    interior_indices = sample_rows(
        np.flatnonzero(~surface_mask), max_gaussians, 29, weights=density[~surface_mask]
    )
    output.mkdir(parents=True, exist_ok=True)

    write_gaussian_ply(
        output / "surface_rgb.ply",
        xyz[surface_indices], dc[surface_indices], rest[surface_indices],
        opacity[surface_indices], scaling[surface_indices], rotation[surface_indices],
    )

    rho = density[interior_indices]
    linear_scale = np.exp(scaling[interior_indices])
    geometric_sigma = np.cbrt(np.maximum(np.prod(linear_scale, axis=1), 1e-30))
    # Approximate integrated density through a Gaussian along a ray. The gain
    # deliberately boosts the volume for legibility as a translucent artwork layer.
    optical_depth = rho * (np.sqrt(2.0 * np.pi) * geometric_sigma) * max(density_gain, 0.01)
    alpha = np.clip(1.0 - np.exp(-optical_depth), 0.0005, 0.97)
    opacity_logits = np.log(alpha) - np.log1p(-alpha)
    rgb = density_colours(rho)
    interior_dc = (rgb - 0.5) / C0
    interior_rest = np.zeros((len(interior_indices), 45), dtype=np.float32)

    write_gaussian_ply(
        output / "interior_density.ply",
        xyz[interior_indices], interior_dc, interior_rest,
        opacity_logits, scaling[interior_indices], rotation[interior_indices],
    )

    manifest = {
        "source_checkpoint": "X-Splat joint iteration checkpoint",
        "total_gaussians": int(n),
        "surface_gaussians": int(len(surface_indices)),
        "interior_density_gaussians": int(len(interior_indices)),
        "density_display": "softplus(raw density) integrated over Gaussian-scale path length with artistic display gain; not a physically exact X-ray projection",
        "density_display_gain": float(density_gain),
        "interior_alpha_percentiles": {
            str(p): float(np.percentile(alpha, p)) for p in [0, 5, 25, 50, 75, 95, 99, 100]
        },
        "palette": "ink / blue / mineral teal / lavender / rose / bone",
        "license_note": "Archive README states CC BY-NC 4.0. Flower source data have separate terms; cite X-Splat and Ijiri et al. (2014). Non-commercial experimental use unless permissions state otherwise.",
    }
    (output / "afterimage_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", required=True, help="Full iteration_*.pickle checkpoint or a specimen folder")
    parser.add_argument("--output-dir", default="afterimage_assets")
    parser.add_argument("--max-gaussians", type=int, default=450000, help="Maximum per layer; 0 keeps all")
    parser.add_argument("--density-gain", type=float, default=60.0, help="Artistic display gain for the interior density layer")
    args = parser.parse_args()

    checkpoint_path = find_checkpoint(Path(args.checkpoint).expanduser())
    print("Reading trusted X-Splat checkpoint:", checkpoint_path)
    checkpoint = read_checkpoint(checkpoint_path)
    print(f"Source points: {len(checkpoint['xyz']):,}")
    print("Converting surface and internal density…")
    convert(checkpoint, Path(args.output_dir).expanduser(), args.max_gaussians, args.density_gain)
    print("\nDone. Load surface_rgb.ply and interior_density.ply from the output folder.")


if __name__ == "__main__":
    main()
