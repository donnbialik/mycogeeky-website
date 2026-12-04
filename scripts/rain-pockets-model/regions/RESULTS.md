# Cross-region replication: results (2026-12-04)

Analysis as specified in `PROTOCOL.md` (committed first; Amendment 1 added before any real-data run). Data: `data/region_day_2026-12-04.csv.gz`. Raw outputs in `results/`. Target: day-to-day swing in the fungi share of iNaturalist records within a region, after removing a day-of-year climatology, year x month means and day-of-week means. Predictors: past rain anomaly in five windows plus humid-spell dew terms, ridge, leave-one-year-out over 2018-2025.

## Decision rules
| Rule | Threshold | Result |
|---|---|---|
| Region replicates (r CI above 0, positive in 6+ of 8 years) | generalises if 12+ of 17 | **17 of 17** (fleshy 17, woody 17) |
| Behaviour check (birders and botanists, top vs bottom fifth odds ratio CI above 1) | report count | **16 of 17** (Puget-Willamette 1.20, CI 0.99 to 1.45, just misses) |
| Mechanism check (fleshy r above woody r where both replicate) | 10+ regions | **17 of 17** |
| Transfer (pooled model, leave one region out, r CI above 0) | 12+ of 17 | **17 of 17** |
| Shuffle control (weather shuffled within region-year-month) | near 0 | largest mean |r| = 0.040 |

Per the protocol, the finding **generalises**, one model **can travel**, and nothing here says which day or spot to go to.

## Per region (leave-one-year-out, 2018-2025)
| Region | Days | r (95% CI) | Years r>0 | Odds top vs bottom fifth | Past over future (R2) | Fleshy r | Woody r |
|---|---|---|---|---|---|---|---|
| Southern California | 2,892 | 0.59 (0.54 to 0.64) | 8/8 | 1.97 (1.57 to 2.47) | +0.346 (+0.274 to +0.419) | 0.61 | 0.21 |
| Mid-Atlantic | 2,876 | 0.58 (0.53 to 0.62) | 8/8 | 1.98 (1.70 to 2.29) | +0.211 (+0.169 to +0.252) | 0.62 | 0.36 |
| Bay Area | 2,892 | 0.53 (0.48 to 0.57) | 8/8 | 1.66 (1.23 to 2.27) | +0.223 (+0.170 to +0.274) | 0.51 | 0.22 |
| Texas Hill Country | 2,889 | 0.51 (0.45 to 0.56) | 8/8 | 2.25 (1.88 to 2.72) | +0.216 (+0.159 to +0.269) | 0.58 | 0.24 |
| NC Piedmont | 2,760 | 0.48 (0.43 to 0.54) | 8/8 | 2.25 (1.79 to 2.81) | +0.145 (+0.108 to +0.184) | 0.45 | 0.27 |
| N Florida | 2,891 | 0.44 (0.39 to 0.48) | 8/8 | 1.88 (1.67 to 2.14) | +0.175 (+0.128 to +0.218) | 0.54 | 0.26 |
| NY Hudson-CT | 2,833 | 0.42 (0.37 to 0.47) | 8/8 | 1.71 (1.47 to 1.97) | +0.140 (+0.102 to +0.178) | 0.47 | 0.23 |
| Lower Michigan | 2,567 | 0.41 (0.37 to 0.46) | 8/8 | 1.68 (1.44 to 1.98) | +0.096 (+0.064 to +0.127) | 0.40 | 0.25 |
| S Appalachians | 2,711 | 0.37 (0.28 to 0.45) | 8/8 | 1.65 (1.35 to 1.98) | +0.063 (+0.018 to +0.109) | 0.43 | 0.17 |
| New England | 2,811 | 0.37 (0.32 to 0.41) | 8/8 | 1.52 (1.33 to 1.74) | +0.077 (+0.050 to +0.103) | 0.43 | 0.17 |
| NE Ohio | 2,587 | 0.36 (0.31 to 0.42) | 8/8 | 1.61 (1.40 to 1.87) | +0.074 (+0.042 to +0.103) | 0.35 | 0.24 |
| Upper Midwest | 2,445 | 0.33 (0.28 to 0.38) | 8/8 | 1.61 (1.37 to 1.90) | +0.063 (+0.028 to +0.096) | 0.39 | 0.18 |
| Puget-Willamette | 2,892 | 0.32 (0.26 to 0.37) | 8/8 | 1.37 (1.05 to 1.78) | +0.102 (+0.069 to +0.138) | 0.34 | 0.12 |
| Ozarks (MO) | 2,143 | 0.31 (0.23 to 0.39) | 8/8 | 1.85 (1.55 to 2.27) | +0.032 (-0.001 to +0.067) | 0.34 | 0.12 |
| Illinois-Indiana | 2,515 | 0.25 (0.18 to 0.32) | 8/8 | 1.61 (1.31 to 1.96) | +0.024 (-0.007 to +0.053) | 0.22 | 0.12 |
| Gulf (LA-MS) | 2,686 | 0.24 (0.19 to 0.30) | 8/8 | 1.85 (1.54 to 2.28) | +0.043 (+0.013 to +0.072) | 0.27 | 0.07 |
| Colorado Front Range | 2,537 | 0.21 (0.12 to 0.29) | 8/8 | 1.48 (1.20 to 1.84) | +0.026 (-0.023 to +0.073) | 0.34 | 0.16 |

## Birders and botanists only (up to 150 observers per region with under 5% fungi records; selected on 2018-2025)
| Region | Group fungi records | r (95% CI) | Odds top vs bottom fifth | Years r>0 |
|---|---|---|---|---|
| Southern California | 23,254 | 0.39 (0.32 to 0.44) | 1.91 (1.51 to 2.37) | 8/8 |
| Bay Area | 24,602 | 0.28 (0.22 to 0.35) | 1.77 (1.38 to 2.26) | 8/8 |
| NC Piedmont | 10,126 | 0.28 (0.23 to 0.33) | 2.04 (1.64 to 2.58) | 8/8 |
| Mid-Atlantic | 28,520 | 0.25 (0.19 to 0.30) | 1.54 (1.30 to 1.85) | 8/8 |
| Texas Hill Country | 16,073 | 0.24 (0.16 to 0.32) | 1.63 (1.32 to 2.03) | 8/8 |
| NE Ohio | 10,574 | 0.24 (0.19 to 0.29) | 1.64 (1.40 to 1.97) | 8/8 |
| N Florida | 12,326 | 0.24 (0.19 to 0.28) | 1.51 (1.31 to 1.76) | 8/8 |
| New England | 19,264 | 0.22 (0.16 to 0.27) | 1.61 (1.39 to 1.84) | 8/8 |
| Ozarks (MO) | 5,857 | 0.19 (0.13 to 0.26) | 1.70 (1.35 to 2.13) | 7/8 |
| S Appalachians | 8,649 | 0.19 (0.14 to 0.23) | 1.47 (1.27 to 1.70) | 8/8 |
| Colorado Front Range | 6,865 | 0.18 (0.11 to 0.24) | 1.44 (1.07 to 1.97) | 7/8 |
| Upper Midwest | 9,757 | 0.15 (0.08 to 0.23) | 1.28 (1.03 to 1.58) | 8/8 |
| Lower Michigan | 10,166 | 0.15 (0.08 to 0.20) | 1.56 (1.27 to 1.89) | 7/8 |
| Illinois-Indiana | 9,530 | 0.12 (0.03 to 0.20) | 1.41 (1.13 to 1.76) | 7/8 |
| NY Hudson-CT | 14,073 | 0.11 (0.03 to 0.18) | 1.55 (1.32 to 1.83) | 7/8 |
| Gulf (LA-MS) | 6,963 | 0.09 (0.04 to 0.14) | 1.57 (1.24 to 2.02) | 7/8 |
| Puget-Willamette | 14,469 | 0.08 (0.03 to 0.13) | 1.20 (0.99 to 1.45) | 8/8 |

## Transfer and 2026 (pooled model fitted on other regions; 2026 scored once)
| Region | Leave-one-region-out r (95% CI) | 2026 r, pooled model | 2026 r, local model | 2026 days |
|---|---|---|---|---|
| Mid-Atlantic | 0.59 (0.54 to 0.63) | 0.50 | 0.49 | 307 |
| Southern California | 0.56 (0.51 to 0.60) | 0.72 | 0.77 | 307 |
| Texas Hill Country | 0.52 (0.46 to 0.57) | 0.49 | 0.45 | 307 |
| Bay Area | 0.50 (0.44 to 0.56) | 0.63 | 0.59 | 307 |
| NC Piedmont | 0.48 (0.42 to 0.53) | 0.36 | 0.34 | 307 |
| N Florida | 0.44 (0.39 to 0.49) | 0.50 | 0.52 | 307 |
| NY Hudson-CT | 0.43 (0.39 to 0.48) | 0.58 | 0.56 | 307 |
| Lower Michigan | 0.41 (0.37 to 0.46) | 0.47 | 0.47 | 305 |
| S Appalachians | 0.40 (0.31 to 0.48) | 0.42 | 0.43 | 307 |
| NE Ohio | 0.39 (0.33 to 0.44) | 0.50 | 0.48 | 300 |
| New England | 0.37 (0.32 to 0.41) | 0.61 | 0.58 | 307 |
| Upper Midwest | 0.36 (0.30 to 0.42) | 0.47 | 0.46 | 296 |
| Puget-Willamette | 0.33 (0.26 to 0.38) | 0.37 | 0.39 | 307 |
| Ozarks (MO) | 0.30 (0.22 to 0.37) | 0.50 | 0.40 | 289 |
| Gulf (LA-MS) | 0.26 (0.20 to 0.31) | 0.41 | 0.37 | 307 |
| Illinois-Indiana | 0.24 (0.17 to 0.31) | 0.56 | 0.52 | 302 |
| Colorado Front Range | 0.22 (0.13 to 0.31) | 0.26 | 0.25 | 307 |
NE Ohio 2026 is not a clean test (the earlier review used that year). The other 16 regions' 2026 values had not been seen.

## Exploratory follow-up (not in the protocol; added after seeing the main results)
Temperature alone (recent highs and lows) predicts the same target, so a large share of the headline correlation is not specific to rain. Held-out R2 with temperature and dew only, and what the five rain windows add on top:

| Region | r, temperature only | R2 temperature + dew | R2 + rain | Rain adds (95% CI) |
|---|---|---|---|---|
| NC Piedmont | 0.38 | 0.151 | 0.261 | +0.110 (+0.077 to +0.140) |
| Mid-Atlantic | 0.48 | 0.296 | 0.389 | +0.093 (+0.069 to +0.120) |
| Texas Hill Country | 0.42 | 0.220 | 0.302 | +0.081 (+0.045 to +0.113) |
| Southern California | 0.49 | 0.279 | 0.358 | +0.079 (+0.054 to +0.106) |
| New England | 0.24 | 0.089 | 0.162 | +0.073 (+0.047 to +0.098) |
| N Florida | 0.33 | 0.140 | 0.212 | +0.072 (+0.047 to +0.096) |
| NE Ohio | 0.30 | 0.100 | 0.155 | +0.054 (+0.024 to +0.083) |
| Lower Michigan | 0.34 | 0.145 | 0.197 | +0.052 (+0.028 to +0.077) |
| S Appalachians | 0.31 | 0.095 | 0.144 | +0.049 (+0.013 to +0.085) |
| NY Hudson-CT | 0.35 | 0.165 | 0.214 | +0.049 (+0.024 to +0.073) |
| Ozarks (MO) | 0.24 | 0.068 | 0.108 | +0.040 (+0.015 to +0.066) |
| Upper Midwest | 0.26 | 0.089 | 0.122 | +0.033 (+0.014 to +0.053) |
| Bay Area | 0.45 | 0.284 | 0.315 | +0.031 (+0.006 to +0.055) |
| Illinois-Indiana | 0.18 | 0.038 | 0.061 | +0.022 (-0.007 to +0.050) |
| Puget-Willamette | 0.35 | 0.129 | 0.148 | +0.019 (+0.003 to +0.036) |
| Gulf (LA-MS) | 0.24 | 0.068 | 0.075 | +0.007 (-0.011 to +0.025) |
| Colorado Front Range | 0.16 | 0.018 | 0.022 | +0.003 (-0.028 to +0.033) |

Rain adds beyond temperature and dew with a CI above 0 in **14 of 17** regions; it does not in Colorado Front Range, Gulf (LA-MS) and Illinois-Indiana. Where it adds, the gain is 0.02 to 0.11 of R2.

## What this supports, and what it does not
- Across 17 US regions, fungi make up a larger share of iNaturalist records after wetter and more humid spells, in every held-out year in every region, beyond rain that fell afterwards in 14 of 17 regions (not Colorado Front Range, Illinois-Indiana or Ozarks), among birders and botanists (16 of 17 regions with the interval above 1), and more for fleshy mushrooms than woody ones (17 of 17). A model fitted on other regions predicts a region it has never seen.
- Temperature carries much of this, so the rain-only part is smaller than the headline r. Rain still adds beyond temperature and dew in 14 of 17 regions.
- Not shown: that fungi fruit more after rain (iNaturalist share also reflects who goes out and what they notice); anything about a particular day or spot; that regions are independent (neighbouring regions share weather systems, so 17 is not 17 independent tests); anything outside the US; observer-level effects beyond the birder group.
- NE Ohio re-estimated with the climatology removal: r = 0.36 (0.31 to 0.42), close to the review's 0.38, so seasonal drift did not inflate that number much.
- The group of birders and botanists is chosen by a low fungi share over the period, which is a property of the same data.
- Observer counts and the group are fixed on 2018-2025; the group and all counts will drift with late uploads.

