"""Shared definitions for the Rain Pockets outlook analysis (retired v2 model; kept for the 2027 logging and as the base for v3).

Fixes from the 2026-12-04 independent review, section 3:
  1. "better than usual" is STRICTLY ABOVE the collector's own 75th percentile of fungi finds (the old "at or above" labelled ~75% of
     forays positive, because most forays log a single fungus).
  2. Collector eligibility and each collector's percentile use only the fit years (<= FIT_END_YEAR), never the held-out year.
  3. A dew morning is decided with a small tolerance so values sitting exactly on the threshold are not lost to floating point.
Known limitation: in leave-one-year-out folds a collector's percentile still comes from all fit years, including the held-out one
(a small leak); per-fold thresholds are not implemented."""
import numpy as np
import pandas as pd

FIT_END_YEAR = 2025
DEW_TOL = 1e-6


def fit_mask(V, fit_end_year=FIT_END_YEAR):
    return (V.date.dt.year <= fit_end_year).values


def eligible_collectors(V, min_visits, fit_end_year=FIT_END_YEAR):
    """Collectors with at least min_visits visits in the fit years. Visits after fit_end_year never count."""
    n = V[fit_mask(V, fit_end_year)].groupby('u').size()
    return set(n[n >= min_visits].index)


def better_than_usual(V, fit_end_year=FIT_END_YEAR):
    """1 when n_f is strictly above the collector's 75th percentile of n_f over their fit-year visits, else 0.
    Collectors with no fit-year visits get 0 (and should already have been dropped by eligible_collectors)."""
    p75 = V[fit_mask(V, fit_end_year)].groupby('u').n_f.quantile(0.75)
    thr = V.u.map(p75)
    return (V.n_f > thr).astype(int).where(thr.notna(), 0)


def dew_flag(dep, thr):
    """True where the 6 am temperature minus dew point (C) is at or below thr, tolerant of floating-point noise."""
    return np.asarray(dep, dtype=float) <= np.asarray(thr, dtype=float) + DEW_TOL
