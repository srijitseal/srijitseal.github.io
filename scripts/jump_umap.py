#!/usr/bin/env python3
"""Make static/data/jump-umap.bin, the map of the JUMP compounds on the home page.

  pip install rdkit umap-learn pandas
  python3 scripts/jump_umap.py compound.csv.gz

compound.csv.gz is metadata/compound.csv.gz of github.com/jump-cellpainting/datasets.
The file holds one 32-bit number per compound, 10 bits for each of x, y and z, and
after those one byte per compound for the calculated logP. The site build does not
need this script.
"""
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / "static" / "data" / "jump-umap.bin"


def describe(smiles):
    """Morgan fingerprint (radius 2, 1,024 bits) and calculated logP."""
    from rdkit import Chem, RDLogger
    from rdkit.Chem import Crippen, rdFingerprintGenerator
    RDLogger.DisableLog("rdApp.*")
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:  # an unusual valence, such as hexafluorophosphate
        mol = Chem.MolFromSmiles(smiles, sanitize=False)
        mol.UpdatePropertyCache(strict=False)
        Chem.SanitizeMol(mol, Chem.SANITIZE_ALL ^ Chem.SANITIZE_PROPERTIES)
    maker = rdFingerprintGenerator.GetMorganGenerator(radius=2, fpSize=1024)
    return np.packbits(maker.GetFingerprintAsNumPy(mol)), Crippen.MolLogP(mol)


def pack(points, logp) -> bytes:
    points = points - np.median(points, axis=0)
    radius = np.linalg.norm(points, axis=1)
    # The few far points are drawn closer in, so that they do not shrink the rest.
    far = radius / np.quantile(radius, 0.96)
    drawn = np.where(far > 0.8, 0.8 + 0.2 * (1 - np.exp(-(far - 0.8) / 0.2)), far)
    points = points * (drawn / np.maximum(radius, 1e-9))[:, None]
    grid = np.clip(np.round((points + 1) * 511.5), 0, 1023).astype(np.uint32)
    low, high = np.quantile(logp, [0.07, 0.93])
    colour = (np.clip((logp - low) / (high - low), 0, 1) * 255).astype(np.uint8)
    print(f"{len(points):,} compounds, logP colours run from {low:.1f} to {high:.1f}")
    return (grid[:, 0] | grid[:, 1] << 10 | grid[:, 2] << 20).astype("<u4").tobytes() + colour.tobytes()


def main():
    import pandas as pd
    import umap
    table = pd.read_csv(sys.argv[1])
    smiles = table["Metadata_SMILES"].dropna().tolist()
    print(f"{len(table):,} compounds, {len(smiles):,} with a structure")
    with Pool() as pool:
        rows = pool.map(describe, smiles, chunksize=500)
    bits = np.unpackbits(np.stack([r[0] for r in rows]), axis=1).astype(np.float32)
    points = umap.UMAP(n_components=3, n_neighbors=15, min_dist=0.12, metric="jaccard", init="pca", n_epochs=250).fit_transform(bits)
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_bytes(pack(points, np.array([r[1] for r in rows])))


if __name__ == "__main__":
    main()
