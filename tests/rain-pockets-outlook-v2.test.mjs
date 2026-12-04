// Tests for the retired Rain Pockets v2 outlook engine (scripts/rain-pockets-model/outlook-v2.js), covering the review's code fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = {}; ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync('scripts/rain-pockets-model/outlook-v2.js', 'utf8'), ctx);
const O = ctx.RP.outlook;
const M = JSON.parse(fs.readFileSync('scripts/rain-pockets-model/outlook-model-v2.json', 'utf8'));
const addD = (s, n) => new Date(Date.parse(s + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const t0 = '2025-07-15';
const hist = Array.from({ length: 40 }, (_, k) => ({ date: addD(t0, -40 + k), p: 0.1 }));
const fc = Array.from({ length: 8 }, (_, k) => ({ date: addD(t0, k), p: 0.05 }));
const dep = new Map(Array.from({ length: 16 }, (_, k) => [addD(t0, -8 + k), 3]));

test('missing soil is never silently replaced', () => {
  const r = O.compute(M, { hist, fc, soil: null, dep, t0 });
  assert.equal(r.incomplete, 'soil'); assert.equal(r.days, undefined);
});

test('soil is flagged as held for days after today, and per-day soil removes the flag', () => {
  const held = O.compute(M, { hist, fc, soil: 60, dep, t0 }).days;
  assert.equal(held[0].soilHeld, false); assert.ok(held.slice(1).every(d => d.soilHeld === true));
  const byDay = new Map(Array.from({ length: 7 }, (_, k) => [addD(t0, k), 60 + k * 5]));
  const per = O.compute(M, { hist, fc, soil: 60, soilByDay: byDay, dep, t0 }).days;
  assert.ok(per.every(d => d.soilHeld === false));
  assert.notEqual(per[6].rel, held[6].rel);                      // a different soil value on day 7 changes the score
});

test('a day with no soil value is incomplete, not scored', () => {
  const r = O.compute(M, { hist, fc, soil: null, soilByDay: new Map([[t0, 50]]), dep, t0 });
  assert.equal(r.days[0].incomplete, undefined); assert.ok(r.days.slice(1).every(d => d.incomplete === 'soil'));
});

test('dew threshold edge: a value sitting on the threshold counts as dew despite floating-point noise', () => {
  assert.equal(O.isDew(0.6 - 0.1, 0.5), true);                   // 0.09999999999999998 style error
  assert.equal(O.isDew(0.5000000000000001, 0.5), true);
  assert.equal(O.isDew(0.51, 0.5), false);
  assert.equal(O.isDew(1.1, M.dew_thr_c['0']), true);            // 1.0999999999999996 threshold from the fit
});

test('forecast rain is used as issued (no hidden rescaling)', () => {
  const a = O.compute(M, { hist, fc, soil: 60, dep, t0 }).days[3].rel;
  const fc2 = fc.map(x => ({ ...x, p: x.p * 2 }));
  const b = O.compute(M, { hist, fc: fc2, soil: 60, dep, t0 }).days[3].rel;
  assert.notEqual(a, b);
});
