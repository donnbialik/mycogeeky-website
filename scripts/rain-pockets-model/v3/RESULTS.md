# Rain Pockets v3: development results (fit once, 2026-12-04)

Fitted exactly as written in PREREG.md plus Amendment 1 (operational form, 11 features, pooled ridge alpha 10, 17 regions, 2018-2025). Nothing was tuned or rerun. Code: `fit_v3.py`. Outputs: `results/v3_results.json`, `results/v3-model.json` (coefficients, scaling, tercile thresholds). Model file sha256: `db1e26905909ba157aa58fadb82a0fb593f96e7de50efdbee0e6af4ecfe13aa0`.

## Gate (pre-specified), all three passed
| Check | Needed | Result |
|---|---|---|
| Leave-one-region-out r, CI above 0 | 12 of 17 regions | 17 of 17 (r range 0.39-0.75, median 0.57) |
| Leave-one-year-out within region, r>0 in 6+ of 8 years | 12 of 17 regions | 17 of 17 (every region 8 of 8 years; r 0.37-0.76) |
| Temperature features worse than rain+dew only | at most 4 regions | 1 region (rain+dew only: median r 0.52) |

Top vs bottom predicted fifth within a month (leave-one-region-out): fleshy-mushroom share odds ratio 1.5 to 5.4 across regions, typically about 2.
Fitted weights (standardised): rain and dew windows positive, with the 8-14 day rain window and the dew points largest; recent daily highs negative (hot spells lower the index).

## 2026, scored once for the record (not a clean test)
r 0.45-0.89 (median 0.62), CI above 0 in 17 of 17 regions; odds ratio top vs bottom fifth median 2.7 (range 1.2-3.9). The earlier regional replication had already looked at 2026 with a similar model, so this is not independent evidence.

## How to read these numbers
- They are much higher than the year x month-centred replication (r 0.2-0.6) because the operational form does not remove month-level swings. A large part of what is predicted is therefore the seasonal shift: a warm, humid, wet stretch of weeks goes with a larger fleshy share. That is the thing a live outlook has to predict, but it is not day-to-day skill.
- Still a share of iNaturalist records. It mixes mushrooms fruiting with people noticing and posting them. Only the 2027 fixed-route test (B) can separate the two.
- The seasonal climatology was computed from all development years, including the held-out year, in the leave-one-year-out and leave-one-region-out checks. This slightly flatters development numbers. 2027 uses frozen climatologies.
- The 17 regions are not independent, and the thresholds (terciles of the predicted index) are fixed from 2018-2025.
- Forecast-day (lead 1-3) skill is untested.

## Decision
The gate passed, so the outlook may be built into the app as "Experimental, being tested in 2027". Wording stays at "more mushroom reports expected" until test B reports. The model is frozen at the hash above.
