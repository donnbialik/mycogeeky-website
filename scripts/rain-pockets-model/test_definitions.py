import unittest, numpy as np, pandas as pd
from definitions import better_than_usual, eligible_collectors, dew_flag

def visits(rows):
    return pd.DataFrame(rows, columns=['u', 'date', 'n_f']).assign(date=lambda d: pd.to_datetime(d.date))

class T(unittest.TestCase):
    def test_strictly_above_p75(self):
        # a collector who mostly logs one fungus: p75 = 1, so only 2+ counts as better than usual
        V = visits([('a', f'2024-06-{i:02d}', n) for i, n in enumerate([1, 1, 1, 1, 1, 1, 1, 2, 3, 1], 1)])
        y = better_than_usual(V)
        self.assertEqual(list(V.n_f[y == 1]), [2, 3])
        self.assertLess(y.mean(), 0.3)            # "at or above p75" would have labelled ~100% positive here

    def test_threshold_ignores_held_out_year(self):
        fit = [('a', f'2024-06-{i:02d}', 1) for i in range(1, 9)]
        late = [('a', f'2026-06-{i:02d}', 50) for i in range(1, 9)]       # 2026 records must not move the threshold
        V = visits(fit + late); y = better_than_usual(V)
        self.assertTrue((y[V.date.dt.year == 2026] == 1).all()); self.assertEqual(y[V.date.dt.year == 2024].sum(), 0)

    def test_eligibility_counts_fit_years_only(self):
        V = visits([('a', f'2025-06-{i:02d}', 1) for i in range(1, 6)] + [('b', f'2025-06-{i:02d}', 1) for i in range(1, 3)] + [('b', f'2026-06-{i:02d}', 1) for i in range(1, 20)])
        self.assertEqual(eligible_collectors(V, 5), {'a'})                # b has 21 visits in total but only 2 before 2026

    def test_dew_edge(self):
        dep = np.array([0.6 - 0.1, 0.5000000000000001, 0.51, 1.1 + 4e-16, 1.0999999999999996])
        self.assertEqual(list(dew_flag(dep, 0.5)), [True, True, False, False, False])
        self.assertTrue(dew_flag(1.1 + 4e-16, 1.0999999999999996))
        self.assertFalse((np.array([0.5000000000000001]) <= 0.5).all())   # the old comparison

if __name__ == '__main__': unittest.main()
