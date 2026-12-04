# Cross-region replication protocol (written 2026-12-04, before any region was analysed)

Question: does the NE Ohio finding (past rain and humid spells predict the day-to-day swing in the fungi share of iNaturalist records) hold in other regions, and does one model travel between regions? This protocol is committed before `analyze.py` is run. Any change after seeing results is listed under "Deviations" in the results, not made silently.

## Data
- `data/region_day_2026-12-04.csv.gz` (17 regions, sha256 in README) plus the observer-group series from `pull_observers.py` (frozen with its own hash).
- Days enter an analysis only when the region had at least 50 records that day. Each region's regular rain is the IEM mean of nine points.
- 2026 is never used to choose anything. Years 2018-2025 are the development years; 2026 (to Dec 3) is scored once at the end with a model fitted on 2018-2025. NE Ohio 2026 is NOT clean (the earlier review used it); the other 16 regions' 2026 results were not seen before this protocol.

## Target
y = log((fungi + 0.5) / (all - fungi + 0.5)) per region-day, weight w = 1 / (1/(fungi+0.5) + 1/(all-fungi+0.5)). Residualise within each region by year x month mean and by day-of-week mean (weights applied). Variants of the numerator: fleshy (Agaricales + Boletales) and woody (Polyporales + Hymenochaetales). Birders-and-botanists variant: that group's fungi / that group's records (see pull_observers.py).

## Features (all strictly before the observation date D; none from D or later)
For rain windows W in {D-1, D-2..D-3, D-4..D-7, D-8..D-14, D-15..D-30}: log((rain_W + 0.1) / (normal_W + 0.1)), inches, using IEM daily rain and IEM climate-normal rain. Humid-spell terms: mean dew point over D-3..D-1 and over D-7..D-1 (F). Each feature is centred within region x year x month so that only the within-month swing is used. Features standardised using the training years of each fold. Ridge penalty alpha = 10, fixed in advance (not tuned).

## Models
- **M_local:** fitted separately in each region.
- **M_pooled:** one model for all regions (the same standardised features, no region terms).
- Placebo features for the "past vs future" test: the same five rain windows built from days AFTER D (D+1, D+2..D+3, D+4..D+7, D+8..D+14, D+15..D+30). Only used to measure what past weather adds beyond rain that fell afterwards.

## Splits
- **Leave-one-year-out** over 2018-2025 for M_local (weather skill within a region).
- **Leave-one-region-out** for M_pooled, fitted on the other 16 regions' 2018-2025 data, scored on the held-out region's 2018-2025 (transfer).
- **Final:** M_local and M_pooled (fitted on 2018-2025) scored on 2026, once.

## Primary metrics (per region, pooled over held-out folds)
1. Weighted Pearson r between predicted and observed residual y.
2. Odds ratio of the fungi share in the top fifth vs the bottom fifth of predicted days within month.
3. Past over future: increase in held-out weighted R^2 from adding the past features to a model that already has the placebo future-rain features.
Uncertainty: 95% intervals from a week-block bootstrap (resample ISO weeks with replacement, 1,000 draws).

## Negative controls (must come out near zero or the analysis is broken)
- Shuffle the weather rows across days within each region-year-month, then run everything. Expected r near 0.
- Use the future windows only (placebo) as the predictor: reported, interpreted as wet-spell persistence.

## Pre-specified decision rules
- A region **replicates** if M_local pooled r > 0 with 95% CI above 0 AND r > 0 in at least 6 of the 8 held-out years.
- The finding **generalises** if at least 12 of 17 regions replicate; it **does not travel** if fewer than 8 replicate; in between it is **mixed** and is reported region by region.
- **Behaviour check:** in a region with a usable birders-and-botanists group (at least 2,000 fungi records in the group over 2018-2025), the finding survives if the group's top-vs-bottom odds ratio is above 1 with the CI above 1. Count regions.
- **Mechanism check:** fleshy r > woody r in at least 10 of the regions where both replicate (supports a fruiting rather than a pure noticing explanation; it does not prove it).
- **Transfer:** M_pooled leave-one-region-out r > 0 with CI above 0 in at least 12 regions means one model can travel; otherwise the app should say "wetter/drier than usual" per region only.
- No claim about which day or spot to go to is made by any outcome of this analysis.

## Not in scope
NASA soil (not available for the new regions; the earlier review found it adds nothing beyond rain at the regional scale), park-scale indexes, per-collector outcomes, anything about 2027.

## Amendment 1 (2026-12-04, made after a synthetic self-test and BEFORE any real region was analysed)
`python3 analyze.py --selftest` builds regions with a planted rain effect and with none. With the protocol as first written (centring within year x month only), the no-effect region showed r = 0.33 and "replicated", because within-month seasonal drift in dew point and rain anomalies lines up with seasonal drift in fungi share. The shuffle control does not catch this (it shuffles within month, so it removes real timing but keeps nothing of the drift).
Change: before the year x month and day-of-week centring, subtract from the target AND every feature a smooth day-of-year climatology: the weighted mean over development years (2018-2025) for that day of year, smoothed with a 31-day circular moving average. With this, the self-test gives r = 0.006 for the no-effect region (does not replicate) and recovers the planted effect.
The review's NE Ohio regional result used year x month centring only, so its r = 0.38 may be partly inflated by the same drift; the cross-region results here are the cleaner estimate and NE Ohio is re-estimated the same way.

## Choices made while coding, before results
- Birders-and-botanists variant: a day needs at least 10 group records (the region still needs at least 50).
- Pooled model: each region's weights are scaled to sum to 1 so large regions do not dominate.
- Week blocks are ISO weeks. Quintiles are formed within region x year x month by predicted value; months with fewer than 10 eligible days are skipped for the odds ratio.
- Climatology comes from development years only and is applied unchanged to 2026.
