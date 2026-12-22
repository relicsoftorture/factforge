import { test } from 'node:test';
import assert from 'node:assert/strict';
import { videoValue, lifts, posterior, channelPosterior, verdict, choose, mulberry32, evidence, type Outcome } from '../server/learner.ts';

const o = (channelId: number, hook: string, value: number, i = 0): Outcome =>
  ({ channelId, at: i, value, choices: { hook } });

test('value uses real revenue when known and an RPM estimate otherwise', () => {
  const cfg = { rpm: 0.05, subValue: 0.02 };
  assert.equal(videoValue({ views: 1000, subsGained: 0, revenue: null, payout: 0 }, cfg), 1000);
  assert.equal(videoValue({ views: 1000, subsGained: 0, revenue: 0.1, payout: 0 }, cfg), 2000);
  assert.equal(videoValue({ views: 0, subsGained: 5, revenue: null, payout: 0 }, cfg), 2000);
});

test('campaign payouts outweigh views', () => {
  const cfg = { rpm: 0.05, subValue: 0 };
  assert.ok(videoValue({ views: 100, subsGained: 0, revenue: null, payout: 10 }, cfg) > 100_000);
});

test('lift compares a video with its own channel, so channel size does not matter', () => {
  const small = [100, 100, 100, 1000].map((v, i) => o(1, 'a', v, i));
  const big = [100_000, 100_000, 100_000, 1_000_000].map((v, i) => o(2, 'a', v, i));
  const l = lifts([...small, ...big]);
  assert.ok(Math.abs(l[3].lift - 1) < 0.02);
  assert.ok(Math.abs(l[7].lift - 1) < 0.02);
});

test('posterior shrinks small samples toward zero', () => {
  const few = posterior([{ arm: 'a', lift: 1 }], ['a']).a;
  const many = posterior(Array.from({ length: 40 }, () => ({ arm: 'a', lift: 1 })), ['a']).a;
  assert.ok(few.mean > 0 && few.mean < 0.6);
  assert.ok(many.mean > 0.9);
  assert.ok(many.sd < few.sd);
});

test('an untried choice keeps full uncertainty', () => {
  const p = posterior([], ['a']).a;
  assert.equal(p.n, 0);
  assert.equal(p.mean, 0);
  assert.equal(verdict(p), 'untested');
});

test('verdicts need enough evidence', () => {
  const at = (lift: number, n: number) => verdict(posterior(Array.from({ length: n }, () => ({ arm: 'a', lift })), ['a']).a);
  assert.equal(at(1, 2), 'testing');
  assert.equal(at(0.6, 12), 'winner');
  assert.equal(at(-0.6, 12), 'retired');
  assert.equal(at(0, 12), 'testing');
});

test('a channel starts from the shared lesson and drifts to its own audience', () => {
  const shared = Array.from({ length: 30 }, () => ({ channelId: 1, arm: 'a', lift: 0.5 }));
  const fresh = channelPosterior(shared, 2, ['a']).a;
  assert.ok(fresh.mean > 0.35);
  const own = Array.from({ length: 30 }, () => ({ channelId: 2, arm: 'a', lift: -0.5 }));
  assert.ok(channelPosterior([...shared, ...own], 2, ['a']).a.mean < 0);
});

test('growth channels never pick a retired choice while others remain', () => {
  const post = { bad: { n: 20, mean: -0.8, sd: 0.05 }, ok: { n: 20, mean: 0, sd: 0.1 }, good: { n: 20, mean: 0.5, sd: 0.1 } };
  const rng = mulberry32(1);
  const picks = Array.from({ length: 300 }, () => choose(post, { role: 'growth', rng }).arm);
  assert.ok(!picks.includes('bad'));
  assert.ok(picks.filter((p) => p === 'good').length > 250);
});

test('the lab tries every choice before trusting any', () => {
  const post = { a: { n: 9, mean: 0.9, sd: 0.05 }, b: { n: 0, mean: 0, sd: 0.4 } };
  assert.deepEqual(choose(post, { role: 'lab', rng: mulberry32(2) }), { arm: 'b', explore: true });
});

test('the loop finds the best choice and beats random posting', () => {
  const truth: Record<string, number> = { a: -0.3, b: 0, c: 0.1, d: 0.55 };
  const run = (learn: boolean) => {
    const rng = mulberry32(7);
    const noise = () => Math.sqrt(-2 * Math.log(rng() + 1e-12)) * Math.cos(2 * Math.PI * rng()) * 0.45;
    const seen: Outcome[] = []; let total = 0;
    for (let i = 0; i < 240; i++) {
      const channelId = i % 6; const role = channelId === 0 ? 'lab' as const : 'growth' as const;
      const obs = lifts(seen).map((x) => ({ channelId: x.channelId, arm: x.choices.hook, lift: x.lift }));
      const arm = learn ? choose(channelPosterior(obs, channelId, Object.keys(truth)), { role, rng }).arm
        : Object.keys(truth)[Math.floor(rng() * 4)];
      const e = truth[arm] + noise(); total += truth[arm];
      seen.push({ channelId, at: i, value: 1000 * 10 ** e, choices: { hook: arm } });
    }
    return total / 240;
  };
  assert.ok(run(true) > run(false) + 0.2, `${run(true)} vs ${run(false)}`);
});

test('a winner keeps its score, and a decent runner-up is not retired, once the winner fills the schedule', () => {
  const rng = mulberry32(5), truth: Record<string, number> = { best: 0.4, good: 0.1, ok: 0, poor: -0.4 };
  const seen: Outcome[] = [];
  for (const channelId of [1, 2, 3]) for (let i = 0; i < 120; i++) {
    const hook = i % 10 < 7 ? 'best' : ['good', 'ok', 'poor'][i % 3];
    const noise = Math.sqrt(-2 * Math.log(rng() + 1e-12)) * Math.cos(2 * Math.PI * rng()) * 0.3;
    seen.push(o(channelId, hook, 1000 * channelId * 10 ** (truth[hook] + noise), i));
  }
  const p = posterior(evidence(lifts(seen), 'hook'), Object.keys(truth));
  assert.ok(p.best.mean > 0.25, `best ${p.best.mean}`);
  assert.notEqual(verdict(p.good), 'retired', `good ${p.good.mean}`);
  assert.equal(verdict(p.best), 'winner'); assert.equal(verdict(p.poor), 'retired');
});
test('evidence skips videos that carry no choice for that dimension', () => {
  assert.equal(evidence([{ ...o(1, 'a', 5), lift: 0 }, { channelId: 1, at: 0, value: 1, choices: {}, lift: 0 }], 'hook').length, 1);
});
