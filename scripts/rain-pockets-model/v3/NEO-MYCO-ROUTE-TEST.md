# 2027 fixed-route test (test B): do "Above usual" days have more mushrooms on the ground?

Part of PREREG.md. Draft for NEO Myco to adjust. Anything about routes, checklist or counting that changes after the first visit is recorded in the log below, not edited in place. Wording about the outlook that this test can change is in PREREG.md.

## Question
On days the frozen outlook labelled Above usual, do NEO Myco volunteers find fleshy mushrooms on a larger share of their scheduled visits than on days labelled Below usual?

## Design
- **Routes.** Each route is a fixed loop of about 1 km (30 to 45 minutes) in public woods or park land, chosen and written down (start point, GPS track, photo of the start) before 2027-04-15. Pick routes in different habitats (hardwood, conifer mix, wetland edge) and in at least two outlook regions' areas if members live there; NE Ohio is the main one. Aim for 20+ routes; fewer routes with more visits is acceptable but widens the interval.
- **Schedule.** Every route is visited on a fixed schedule set in advance, **weather and the outlook ignored**: weekly, same weekday window, 2027-05-01 to 2027-11-15 (about 28 weeks). The schedule is set before the season and the outlook for each date is not shown to anyone who does the walking until the visit is recorded.
- **A missed or rained-out visit is recorded as missed**, with the reason, and never swapped for a different day. If a volunteer cannot walk it, the route's backup person walks it that week, same weekday window.
- **Zero days count.** A visit with no mushrooms is recorded as 0. This is the point of the test: a visit log that only holds finds cannot test anything.
- **Effort.** One person, fixed time (30 minutes, timer on), one pass, same direction. Visit duration, walker initials, time of day, and whether it rained in the last 24 hours are recorded.

## What is recorded at each visit (form fields)
Route ID; date; start time; walker; minutes walked; **fleshy mushrooms present: yes/no** (any fruiting body of the fixed checklist below, counted if still identifiable); count of fruiting bodies in bins 0, 1-5, 6-25, 26+; woody polypores present yes/no (secondary); photo of the best find (optional); notes. Outlook label is attached afterward from the server log, never typed by the walker.

**Fixed checklist (decided before the season, agreed by two club members):** fleshy = gilled mushrooms, boletes and similar soft-fleshed caps (Agaricales and Boletales in the iNaturalist sense). Excluded: slime moulds, brackets and crusts (these are the secondary "woody" group), puffballs unless the club decides otherwise now, dried or collapsed old caps with no identifiable shape. Names are not needed; a photo or specimen showing a cap and stem is enough.

## Predictions logged before outcomes
`predict_v3.py` writes, each morning, one line per region to `log/predictions.jsonl`, chained by hash: label, index, inputs, model hash. It runs unattended (a scheduled GitHub Action, once merged to main). Walkers and analysts can check any visit's label against the commit time of that log line. Leads 1 to 3 (forecast weather) are not built yet; test B uses lead 0 (labels made the same morning from weather through the previous day).

## Outcome and analysis (frozen now)
- Primary outcome: share of completed visits with fleshy mushrooms present.
- Comparison: Above usual vs Below usual visits (the Usual days are reported too). Effect: difference in share, in percentage points, with a 95% interval from a cluster bootstrap over routes (resampling routes, keeping each route's visits together) and a model with route fixed effects as the check.
- Also reported: share by label per route (is the pattern in most routes?), the bins of counts, and whether the label is better than just day-of-year (season) alone.
- Supported / refuted / inconclusive rules: PREREG.md, test B.

## Sample size
At a base rate of about 15% of visits finding fleshy mushrooms, a 5-point difference between Above and Below days needs about 1,800 visits that fall on those labels at 80% power, about 2,700 allowing for visits from the same route being alike. Only visits on Above or Below days count, and about two thirds of days will carry one of those two labels, so plan for about 4,000 scheduled visits, for example **60 routes x 28 weekly visits (about 1,700 per 28 weeks per 60 routes is too few: the plan needs 60 routes x 70 visits or ~140 routes x 28)**. That number is too big for a new club, so the realistic versions are:
1. **Full:** about 140 routes, one visit a week, 28 weeks.
2. **Club-sized:** 20 routes, 28 weekly visits (about 560 visits, 370 on Above or Below days). This can only detect a difference of about 12 points or more. It will usually come out inconclusive unless the effect is large, and the write-up will say so. Decide which version to run before the season; both are valid, only the claim differs.
3. **Add-on:** members who forage anyway log a visit form for every outing, including blank ones. These are not scheduled, so they are reported separately and never used for the primary comparison.

## Known weaknesses
- Volunteers see weather. Hiding the outlook until after the visit does not hide that a day is wet. That is acceptable (the outlook is based on weather), but it means this test cannot say the outlook beats a person's own judgement; it says the labels track mushrooms on the ground.
- Routes in different regions respond to different weather. The outlook is area-wide, a route is one spot.
- One walker's eyes vary; walker is recorded and included as a random effect in the check.
- Public iNaturalist counts are not used in this test.

## Change log
(blank; add dated lines for any change after 2027-04-15)
