import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rulesOn, progress, forecast } from '../server/monetization.ts';

const base = { subs: 0, shortsViews90d: 0, watchHours365d: 0, uploads90d: 5, monetized: false };
const flat = (views: number, subs: number, days = 90) =>
  Array.from({ length: days }, () => ({ views, subs }));

test('ads threshold doubles for applicants from 1 February 2027', () => {
  assert.equal(rulesOn('2027-01-31').ads.shortsViews, 10_000_000);
  assert.equal(rulesOn('2027-02-01').ads.shortsViews, 20_000_000);
  assert.equal(rulesOn('2027-02-01').ads.watchHours, 8_000);
  assert.equal(rulesOn('2027-02-01').fan.shortsViews, 3_000_000);
});

test('progress is held back by the weakest requirement', () => {
  const p = progress({ ...base, subs: 900, shortsViews90d: 1_000_000 }, '2026-12-22');
  assert.equal(p.ads.pct, 0.1);
  assert.equal(p.ads.limiting, 'views');
  assert.equal(p.stage, 'building');
});

test('watch hours count as an alternative to Shorts views', () => {
  const p = progress({ ...base, subs: 1000, watchHours365d: 4000 }, '2026-12-22');
  assert.equal(p.ads.pct, 1);
  assert.equal(p.stage, 'ads-ready');
});

test('fan funding needs three uploads in 90 days', () => {
  const s = { ...base, subs: 600, shortsViews90d: 3_500_000 };
  assert.equal(progress({ ...s, uploads90d: 3 }, '2026-12-22').stage, 'fan-ready');
  assert.equal(progress({ ...s, uploads90d: 1 }, '2026-12-22').stage, 'building');
});

test('a monetized channel shows upkeep only once the rule applies', () => {
  const s = { ...base, subs: 5000, shortsViews90d: 5_000_000, monetized: true };
  assert.equal(progress(s, '2026-12-22').upkeep, null);
  assert.deepEqual(progress(s, '2027-02-01').upkeep, { have: 5_000_000, need: 10_000_000, pct: 0.5 });
});

test('forecast returns null when the current pace never gets there', () => {
  assert.equal(forecast({ ...base, subs: 100 }, flat(1000, 1), '2026-12-22'), null);
});

test('forecast returns null for a channel with no history', () => {
  assert.equal(forecast(base, [], '2026-12-22'), null);
});

test('forecast switches to the higher bar when the date passes 1 February', () => {
  // 150k/day tops out at 13.5M per 90 days: enough for 10M, never enough for 20M.
  const young = flat(150_000, 50, 10);
  assert.equal(forecast({ ...base, subs: 500, shortsViews90d: 1_500_000 }, young, '2026-12-22'), null);
  const early = forecast({ ...base, subs: 500, shortsViews90d: 1_500_000 }, young, '2026-10-01');
  assert.ok(early && early.days > 50 && early.days < 60, JSON.stringify(early));
});
