"""Generate the Forest Breathe point cloud with Python 3 and NumPy 2.3.5.

Usage: python3 pack_beech.py /path/to/wytham_beech.zip cloud.bin

Source: Mathias Disney & Phil Wilkes (UCL), 2021. Wytham Woods beech.
https://doi.org/10.5281/zenodo.5076519
CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
Adaptations: crop, subsample, reorient, convert to monochrome, quantise.
"""

import argparse
import shutil
import tempfile
from zipfile import ZipFile

import numpy as np

ROOT_X, ROOT_Y, ROOT_Z = 6.56, -15.18, -1.38
COUNT = 845_000
RAW = np.dtype([("xyz", "<f4", (3,)), ("rgb", "<i4", (3,))])
PACKED = np.dtype([("xyz", "<u2", (3,)), ("light", "u1")])


def crop(cloud):
    """Trim the sloping ground, retaining a small radius around the roots."""
    x, y, z = cloud["xyz"].T
    low = np.flatnonzero(z < 0.1)
    xx, yy, height = x[low] - ROOT_X, y[low] - ROOT_Y, z[low] - ROOT_Z
    cut = (xx * xx + yy * yy > 2.12**2) | (height < np.maximum(0, 0.12 - 0.18 * xx))
    keep = np.ones(len(z), bool)
    keep[low[cut]] = False
    return np.flatnonzero(keep).astype(np.int32)


def voxels(points, cell):
    """Linear indices for 3D cells. The scan spans fewer than 1024 cells per axis."""
    x, y, z = points.T
    return (
        (x / cell + 512).astype("i4")
        + 1024 * (y / cell + 512).astype("i4")
        + 1048576 * (z / cell + 512).astype("i4")
    )


def sample(cloud):
    rng = np.random.default_rng(20261212)
    ids = crop(cloud)

    # Select one real return per 4 cm voxel, avoiding an artificial regular grid.
    rng.shuffle(ids)
    cells = voxels(cloud["xyz"][ids], 0.04)
    _, first = np.unique(cells, return_index=True)
    ids = ids[first]
    del cells, first

    # Reduce the bias towards near-scanner surfaces while protecting the lower
    # trunk and main limbs from being lost among the much larger canopy.
    p = cloud["xyz"][ids]
    _, index, counts = np.unique(voxels(p, 0.16), return_inverse=True, return_counts=True)
    weights = counts[index] ** -0.44
    radial = (p[:, 0] - ROOT_X) ** 2 + (p[:, 1] - ROOT_Y) ** 2
    weights *= 0.98 + 2.2 * np.exp(-0.021 * radial - 0.032 * (p[:, 2] - ROOT_Z) ** 2)

    # Weighted sampling without replacement, then shuffle for progressive draw.
    keys = rng.exponential(size=len(ids)) / weights
    pick = np.argpartition(keys, COUNT)[:COUNT]
    rng.shuffle(pick)
    return cloud[ids[pick]]


def pack(tree, path):
    # 7 bytes per return. Decode each little-endian u16 at offsets 0, 2, 4
    # with (value - 32768) / 1024 to get metres, Y up. Byte 6 is luminance.
    data = np.empty(len(tree), dtype=PACKED)
    x, y, z = tree["xyz"].T
    metres = np.stack([x - ROOT_X, z - ROOT_Z, -y + ROOT_Y], axis=1)
    data["xyz"] = np.rint(metres * 1024 + 32768)
    light = tree["rgb"] @ np.array([0.2126, 0.7152, 0.0722])
    data["light"] = np.rint(np.clip((light - 3) * 1.52, 0, 255))
    data.tofile(path)


def main():
    parser = argparse.ArgumentParser(description="Pack the Wytham Woods beech scan")
    parser.add_argument("archive", help="Zenodo wytham_beech.zip")
    parser.add_argument("output", help="Destination cloud.bin")
    args = parser.parse_args()

    with ZipFile(args.archive) as archive, tempfile.TemporaryFile() as ply:
        with archive.open("tree_v5_ground_keep_w_shade_good_colours.ply") as src:
            shutil.copyfileobj(src, ply, length=8 * 1024**2)
        if ply.tell() != 239 + 31_785_535 * RAW.itemsize:
            raise ValueError("Unexpected PLY layout. Use Zenodo record 5076519, v1.")
        cloud = np.memmap(ply, mode="r", dtype=RAW, offset=239)
        pack(sample(cloud), args.output)


if __name__ == "__main__":
    main()
