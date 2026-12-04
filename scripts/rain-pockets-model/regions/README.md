# Multi-region data for Rain Pockets model v3

Daily iNaturalist counts and daily weather for 17 US regions, 2018-01-01 to 2026-12-03. No model is fitted here.

- `regions.json`: the 17 boxes (about 100-200 km each) with the iNaturalist record counts that were used to choose them.
- `pull_inat.py`: daily counts from the observations histogram endpoint (all records, fungi, Agaricales, Boletales, Polyporales, Hymenochaetales). One request per region, year and series, about 1.1 s apart; resumable.
- `pull_iem.py`: IEMRE daily rain, climate-normal rain, dew point, temperatures, 4-inch soil temperature at 3x3 points per box; the region value is the mean of the nine.
- `build_tables.py`: merges them into one table and prints data-quality checks.
- `data/region_day_2026-12-04.csv.gz`: the frozen snapshot (55,403 rows). sha256 `f9056c722dcc91b2b429f959a91c0af3ec088fa89aa0b5a8c6c290940faf07c2`.

Columns: region, date, all, fungi, agaricales, boletales, polyporales, hymenochaetales, rain_in, norm_in, dew_f, tmax_f, tmin_f, soil4t_high_f, soil4t_low_f, n_points.

Caveats: counts are by observed date, all quality grades, and iNaturalist keeps adding late uploads, so re-pulling later gives larger counts (that is why the snapshot is frozen and hashed). Days the histogram omits are treated as zero records. There is no observer-level data here, so the birders-and-botanists control from the review cannot be built from this table. NASA soil is not included.
