/**
 * The learning loop. Every video is a bundle of choices (format, hook, length, slot, topic) with one outcome.
 * Outcomes are compared with the channel's own normal, turned into a belief about each choice, and the next
 * choice is drawn from those beliefs (Thompson sampling), which balances earning now against finding out more.
 */

export type Role = 'lab' | 'growth';
export interface Outcome { channelId: number; at: number; value: number; choices: Record<string, string> }
export interface Belief { n: number; mean: number; sd: number }
export type Beliefs = Record<string, Belief>;
export type Verdict = 'untested' | 'testing' | 'winner' | 'retired';

const PRIOR_SD = 0.4;     // how far a choice can plausibly move results, in powers of ten
const NOISE_SD = 0.5;     // how much one video varies for reasons we can't see
const CHANNEL_SD = 0.25;  // how much audiences differ from each other
const MIN_EVIDENCE = 6;
const LAB_MIN_TRIES = 3;

/** Everything a video earned, expressed as the number of plain views worth the same money. */
export function videoValue(
  v: { views: number; subsGained: number; revenue: number | null; payout: number },
  cfg: { rpm: number; subValue: number },
): number {
  const ads = v.revenue ?? (v.views / 1000) * cfg.rpm;
  return Math.round(((ads + v.payout + Math.max(0, v.subsGained) * cfg.subValue) / cfg.rpm) * 1000);
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Powers of ten above or below the channel's normal at the time: 0 is typical, 1 is ten times better. */
export function lifts(outcomes: Outcome[]): (Outcome & { lift: number })[] {
  const byChannel = new Map<number, Outcome[]>();
  for (const o of outcomes) byChannel.set(o.channelId, [...(byChannel.get(o.channelId) ?? []), o]);
  const result = new Map<Outcome, number>();
  for (const list of byChannel.values()) {
    list.sort((a, b) => a.at - b.at);
    const logs = list.map((o) => Math.log10(o.value + 1));
    list.forEach((o, i) => {
      const from = Math.max(0, Math.min(i - 10, logs.length - 21));
      result.set(o, logs[i] - median(logs.slice(from, from + 21)));
    });
  }
  return outcomes.map((o) => ({ ...o, lift: result.get(o)! }));
}

export interface Observation { channelId: number; arm: string; lift: number }

/**
 * One dimension's results, measured against the average choice instead of the channel's current habit.
 * Without this, a winner that fills the schedule becomes "normal" and drags every alternative below zero.
 * Fits a channel effect and a choice effect by alternating between them, then removes the channel effect.
 */
export function evidence(rows: (Outcome & { lift: number })[], dimension: string): Observation[] {
  const obs = rows.filter((r) => r.choices[dimension]).map((r) => ({ channelId: r.channelId, arm: r.choices[dimension], lift: r.lift }));
  const arm = new Map<string, number>(), channel = new Map<number, number>();
  const average = <K>(key: (o: Observation) => K, value: (o: Observation) => number, shrink: number, into: Map<K, number>) => {
    const sums = new Map<K, { n: number; total: number }>();
    for (const o of obs) { const s = sums.get(key(o)) ?? { n: 0, total: 0 }; s.n++; s.total += value(o); sums.set(key(o), s); }
    for (const [k, s] of sums) into.set(k, s.total / (s.n + shrink));
  };
  for (let i = 0; i < 12; i++) {
    average((o) => o.arm, (o) => o.lift - (channel.get(o.channelId) ?? 0), NOISE_SD ** 2 / PRIOR_SD ** 2, arm);
    const centre = [...arm.values()].reduce((a, b) => a + b, 0) / Math.max(1, arm.size);
    for (const [k, v] of arm) arm.set(k, v - centre);
    average((o) => o.channelId, (o) => o.lift - arm.get(o.arm)!, 0, channel);
  }
  return obs.map((o) => ({ ...o, lift: o.lift - channel.get(o.channelId)! }));
}

function update(prior: { mean: number; sd: number }, xs: number[]): { mean: number; sd: number } {
  const p0 = 1 / prior.sd ** 2, p1 = xs.length / NOISE_SD ** 2;
  return { mean: (prior.mean * p0 + xs.reduce((a, b) => a + b, 0) / NOISE_SD ** 2) / (p0 + p1), sd: Math.sqrt(1 / (p0 + p1)) };
}

export function posterior(obs: { arm: string; lift: number }[], arms: string[]): Beliefs {
  return Object.fromEntries(arms.map((arm) => {
    const xs = obs.filter((o) => o.arm === arm).map((o) => o.lift);
    return [arm, { n: xs.length, ...update({ mean: 0, sd: PRIOR_SD }, xs) }];
  }));
}

/** What one channel should believe: the other channels' lessons as a starting point, then its own results. */
export function channelPosterior(obs: Observation[], channelId: number, arms: string[]): Beliefs {
  const shared = posterior(obs.filter((o) => o.channelId !== channelId), arms);
  return Object.fromEntries(arms.map((arm) => {
    const own = obs.filter((o) => o.channelId === channelId && o.arm === arm).map((o) => o.lift);
    const s = shared[arm];
    const prior = { mean: s.mean, sd: Math.min(PRIOR_SD, Math.hypot(s.sd, CHANNEL_SD)) };
    return [arm, { n: s.n + own.length, ...update(prior, own) }];
  }));
}

/** Chance that the true effect is above zero. */
export function chanceAboveNormal({ mean, sd }: Belief): number {
  const z = mean / sd, t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = 0.3989423 * Math.exp((-z * z) / 2) *
    t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - tail : tail;
}

export function verdict(b: Belief): Verdict {
  if (b.n === 0) return 'untested';
  if (b.n < MIN_EVIDENCE) return 'testing';
  const p = chanceAboveNormal(b);
  return p >= 0.9 ? 'winner' : p <= 0.1 ? 'retired' : 'testing';
}

export function choose(beliefs: Beliefs, { role, rng }: { role: Role; rng: () => number }): { arm: string; explore: boolean } {
  let arms = Object.entries(beliefs);
  if (role === 'lab') {
    const fewest = Math.min(...arms.map(([, b]) => b.n));
    if (fewest < LAB_MIN_TRIES) {
      const pool = arms.filter(([, b]) => b.n === fewest);
      return { arm: pool[Math.floor(rng() * pool.length)][0], explore: true };
    }
  } else {
    const live = arms.filter(([, b]) => verdict(b) !== 'retired');
    if (live.length) arms = live;
  }
  const width = role === 'lab' ? 2 : 1;
  let best = arms[0][0], bestDraw = -Infinity;
  for (const [arm, b] of arms) {
    const draw = b.mean + b.sd * width * gaussian(rng);
    if (draw > bestDraw) { bestDraw = draw; best = arm; }
  }
  const favourite = arms.reduce((a, b) => (b[1].mean > a[1].mean ? b : a))[0];
  return { arm: best, explore: best !== favourite };
}

export function gaussian(rng: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}

/** Small seeded generator, so tests and the demo are repeatable. */
export function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
