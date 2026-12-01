"""Combine yearly stacks into a monthly climatology: for each month and 3 km cell, the 5th, 10th, 20th ... 90th, 95th percentiles
(11 levels, uint8 in the same units as the inputs). Writes one file per month: clim_MM.npz (q: 11 x 929 x 1929)."""
import glob, numpy as np
Q = np.array([5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95])
files = sorted(glob.glob('in/**/*.npz', recursive=True)); D = [np.load(f) for f in files]
for m in range(1, 13):
    parts = [z['v'][np.array([int(d[5:7]) == m for d in z['days']])] for z in D]
    S = np.concatenate([p for p in parts if len(p)]).astype(np.float32); S[S == 255] = np.nan
    q = np.nanpercentile(S, Q, axis=0); q = np.where(np.isfinite(q), np.round(q), 255).astype(np.uint8)
    np.savez_compressed(f'clim_{m:02d}.npz', q=q, levels=Q, n=np.int32(len(S)))
    print('month', m, 'samples', len(S), flush=True)
