# Rain Pockets mushroom outlook, v3: specification and pre-registration

Written 2026-12-04, before v3 was fitted. The model, its labels and the 2027 tests below are frozen when `v3-model.json` is committed with its hash (target date: before 2027-05-01). Anything changed after that is a new version with its own record.

## What the product says
An experimental, area-level **mushroom outlook** for the user's area (the surrounding ~100-200 km region, not the exact spot): for today and the next three days, one of three words, **Below usual / Usual / Above usual**, meaning how many mushrooms are likely to be found and reported compared with a typical day at that time of year. No percentages, no spot or day picking, labelled "Experimental, being tested in 2027". Shown only inside the 17 tested regions; elsewhere the app says "not available here yet". Today's label uses mostly observed weather; days 1-3 use the forecast as issued and are shown more lightly.

## What it is actually predicting (stated so nobody over-reads it)
The fungi share of iNaturalist records in a region, for fleshy mushrooms (Agaricales + Boletales): the share of that day's records that are fleshy-mushroom records, after removing the usual seasonal level. That mixes mushrooms fruiting with people noticing and posting them. The 2027 fixed-route test (below) is what separates the two. Until it reports, the app may not say mushrooms fruit more on "Above usual" days; it says more mushroom reports, and mushrooms are likely to be easier to find.

## Model (one form, no search over alternatives)
- Unit and target: region-day; y = log((fleshy + 0.5) / (all - fleshy + 0.5)) with weight 1 / (1/(fleshy+0.5) + 1/(all-fleshy+0.5)); only days with 50+ records. Day-of-year climatology, year x month mean and day-of-week mean removed exactly as in `analyze.py` (PROTOCOL.md, Amendment 1).
- Features (all before the day): rain windows D-1, D-2..3, D-4..7, D-8..14, D-15..30 as log((rain+0.1)/(normal+0.1)); dew point mean D-3..D-1 and D-7..D-1; highs mean D-3..D-1 and D-7..D-4; lows mean D-3..D-1 and D-7..D-4. Climatology and month centring as for the target. 11 features.
- Fit: pooled ridge, alpha = 10 (fixed), all 17 regions, 2018-2025, region weights scaled to equal totals. No other hyperparameter is chosen.
- Output index: the predicted anomaly. Labels: bottom third / middle third / top third of that region's predicted index over 2018-2025. Thresholds are stored in `v3-model.json` and never refreshed.
- Forecast days: weather as issued by the forecast service, with no rescaling (the review found rescaling inconsistencies). Lead skill is unvalidated before 2027.

## Gate before the outlook is shown to anyone
Run once on development data and recorded as is:
1. Leave-one-region-out r (fleshy target) with 95% CI above 0 in at least 12 of 17 regions.
2. Leave-one-year-out within region: r above 0 in at least 6 of 8 years in at least 12 of 17 regions.
3. Temperature features must not make leave-one-region-out r worse than the rain + dew model in more than 4 regions (otherwise drop them and say so).
If the gate fails, the outlook is not shown, and the failure is written up instead.
2026 is scored once afterwards, for the record. It is not clean: the earlier regional replication scored 2026 with a similar model. It is never used to change anything.

## 2027 test A: out of time, regional (cheap, runs after the season)
Using the frozen model and frozen climatologies, score every region for 2027-05-01 to 2027-11-30 against the same fleshy-share target. Counts are pulled by the same method after 2027-12-15, with the snapshot hashed.
- Supported if r has a 95% CI above 0 in at least 12 of 17 regions and the pooled odds ratio of fleshy share, Above usual vs Below usual days, has a CI above 1.
- Not supported if fewer than 8 regions are above 0. In between: mixed, reported per region.
- If not supported, the outlook is withdrawn.

## 2027 test B: fixed routes, mushrooms on the ground
NEO Myco volunteers walk fixed routes on a fixed schedule regardless of weather (see `NEO-MYCO-ROUTE-TEST.md`). Each morning before any visit the server logs the label (lead 0, plus the lead 1-3 labels) with inputs and a dated hash, so a label can never be made after an outcome is known.
- Primary outcome: share of visits with at least 1 fleshy-mushroom fruiting body from the route's fixed checklist (defined in the route protocol before the season).
- Primary comparison: Above usual vs Below usual visits, absolute difference in that share. Smallest difference of interest: 5 percentage points on a base of about 15%.
- Needed: about 1,800 visits on Above or Below days (about 2,700 with clustering by route), i.e. about 4,000 scheduled visits. Fewer than 1,000 usable visits on Above or Below days by Nov 30: reported as inconclusive and no claim is made either way. A club-sized version (about 20 routes) can only detect differences of about 12 points; see NEO-MYCO-ROUTE-TEST.md.
- Supported if the CI of the difference is above 0 and at least 3 points; refuted if the CI is within +/-3 points around 0 with adequate visits; otherwise inconclusive.
- Only if B is supported may the app drop "reports" wording and say mushrooms are more likely. If B is refuted, the outlook stays labelled as describing iNaturalist reports, or is removed. Either way the label rules above are the only wording used.

## What is not claimed, whatever happens
Which spot, which day within the label, how many mushrooms, species, morels or any single taxon, anywhere outside the 17 regions, or anything about forecast days beyond 0 until 2027 data says so.

## Known weaknesses recorded now
- The 17 regions are not independent (neighbours share weather).
- Temperature carries much of the signal (exploratory result in RESULTS.md), so the outlook is a weather-conditions index, not a rain index.
- Late iNaturalist uploads change counts; 2027 counts are frozen on a date.
- The model is area-level; at a single point the same weather can differ. Point-scale accuracy is untested.

## Amendment 1 (2026-12-04, before v3 was fitted)
The replication removed each region's year x month mean from target and features. That uses the whole month, including days not yet seen, so a live outlook cannot do it, and it measured only the day-to-day swing inside a month. A live outlook must work from anomalies against the climatology alone, so month-level wetness and humidity (a wet October) matter too.
Change: the primary v3 model ("operational form") removes only the day-of-year climatology (31-day smoothed, development years) and the day-of-week mean from target and features. No year x month centring. Everything else in this document is unchanged, and the gate and tests A and B use the operational form. The year x month-centred form is kept as a secondary check of day-to-day swing. Added to the known weaknesses: without month centring, drifts in iNaturalist use from year to year (more observers, event days) add noise to the target; labels depend only on predictions, and tests use correlations, so level shifts do not by themselves change the results, but they are not removed either.

## Amendment 2 (2026-12-04, after fit, before any 2027 data)
The sample-size line in test B counted scheduled visits and visits on Above or Below days as one number. Corrected to: about 1,800 on-label visits (about 2,700 with clustering), about 4,000 scheduled. No model, label, gate or decision rule changed.
