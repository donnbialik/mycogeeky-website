# Rain Pockets fruiting-outlook model (v2, retired)

Not shipped. The app replaced the day-by-day outlook with a dry / about normal / wet conditions card on 2026-12-04 after the
independent review (project doc `rain-pockets-review-consolidated-report-2026-12-04`). This folder keeps the v2 engine and the analysis
code so the 2027 prediction log and model v3 can start from tested code instead of the lost originals.

| File | What it is |
|---|---|
| `outlook-v2.js`, `outlook-model-v2.json` | The browser engine and its coefficients (trained with the old, wrong outcome definition: do not trust its percentages) |
| `definitions.py`, `test_definitions.py` | Shared outcome / eligibility / dew definitions and their tests |
| `analysis/` | `observers.py`, `build_visits.py`, `model.py`, `replay.py`, `export_model_shared.py`: the original pipeline, patched. Inputs (visits.pkl, MRMS, NASA, forecasts) are not in the repo |

Run the tests with `npm run test:rain-model`.

## Review section 3 fixes

| Problem | Fix | Where |
|---|---|---|
| "Better than usual" was at-or-above the 75th percentile (about 75% of forays positive) | Strictly above the collector's own 75th percentile | `definitions.better_than_usual`; used by model, replay, export |
| Collector eligibility counted 2026 records | Eligibility and each collector's percentile use fit years only (`FIT_END_YEAR = 2025`) | `definitions.py`, `build_visits.py`, `observers.py` |
| Replay rescaled forecast rain, the app used it raw | Replay takes `raw` (default, matches the app) or `rescaled`; results are written to separate files | `analysis/replay.py good raw\|rescaled` |
| Soil held fixed for all 7 days | Now explicit: each day carries `soilHeld`, and `soilByDay` accepts real per-day soil. NASA has no soil forecast, so persistence remains the only option for forecast days | `outlook-v2.js`, comment in `replay.py` |
| Missing soil silently became the median | JS returns `{ incomplete: 'soil' }` and never scores the day; the replay drops rows with any missing input instead of `nan_to_num` | `outlook-v2.js`, `replay.py` |
| Dew threshold on a floating-point edge (2.6% of dawns) | Comparison uses a 1e-6 tolerance in both languages | `dew_flag`, `isDew` |

## Not fixed (flagged, not requested)

- The shipped coefficients and `export_model_shared.py` still fit on 2018-2025, so no 2025 holdout exists for that export. v3 will fit with held-out years.
- In leave-one-year-out runs a collector's 75th percentile still comes from all fit years, including the held-out one (small leak).
- No outlook for May 1-3 is produced on Apr 28-30; the soil curve rises steadily with no sweet spot (a finding, not a bug).
- Retraining on the corrected definitions was not done; the JSON here predates the fixes.

## Effect of the fixes on the lead-time replay (rerun 2026-12-04)

Same data as the Dec 1 run (fit 2018-2023, test 2024-2025, fungal forays, within-collector AUC gain over season only). The positive rate
fell to 11.2% with the corrected outcome. Gain by lead, forecast version, old run vs fixed run: day 0 +0.021 → +0.015; day 1 +0.023 → +0.017;
day 2 +0.019 → +0.015; day 3 +0.020 → +0.015; day 5 +0.022 → +0.016; day 7 +0.022 → +0.018. The fixed run's 95% intervals include 0 at
day 0, 3, 5 and 7 (lower ends -0.001 to +0.001 on days 1-2). Raw and rescaled forecast rain differ by at most 0.0005 AUC, so that problem did not change
the ranking. These are not new evidence of skill: the percentile threshold still comes from all fit years, and the earlier review's 2026 holdout was
not re-run. Per-lead rain scale factors the replay found were 1.4, 1.0, 1.2, 1.2, 1.2, 2.5, 4.3, 4.0 for leads 0-7.
