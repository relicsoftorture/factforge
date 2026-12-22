/** YouTube Partner Program rules and progress. Thresholds checked against YouTube Help on 22 Dec 2026. */

export interface ChannelStats {
  subs: number;
  shortsViews90d: number;
  watchHours365d: number;
  uploads90d: number;
  monetized: boolean;
}
interface Tier { subs: number; shortsViews: number; watchHours: number; uploads: number }
export interface Rules { fan: Tier; ads: Tier; shortsAdsUpkeep: number | null }
export type Stage = 'building' | 'fan-ready' | 'ads-ready' | 'earning';

const NEW_RULES_FROM = '2027-02-01';

export function rulesOn(date: string): Rules {
  const after = date.slice(0, 10) >= NEW_RULES_FROM;
  return {
    fan: { subs: 500, shortsViews: 3_000_000, watchHours: 3_000, uploads: 3 },
    ads: after
      ? { subs: 1_000, shortsViews: 20_000_000, watchHours: 8_000, uploads: 0 }
      : { subs: 1_000, shortsViews: 10_000_000, watchHours: 4_000, uploads: 0 },
    shortsAdsUpkeep: after ? 10_000_000 : null,
  };
}

function tierProgress(s: ChannelStats, t: Tier) {
  const subs = Math.min(1, s.subs / t.subs);
  const views = Math.min(1, s.shortsViews90d / t.shortsViews);
  const hours = Math.min(1, s.watchHours365d / t.watchHours);
  const uploads = t.uploads ? Math.min(1, s.uploads90d / t.uploads) : 1;
  const reach = Math.max(views, hours);
  const pct = Math.min(subs, reach, uploads);
  const limiting = pct >= 1 ? null
    : pct === uploads ? 'uploads' as const
    : pct === subs ? 'subs' as const
    : 'views' as const;
  return { pct, limiting, need: t };
}

export function progress(s: ChannelStats, date: string) {
  const rules = rulesOn(date);
  const fan = tierProgress(s, rules.fan);
  const ads = tierProgress(s, rules.ads);
  const stage: Stage = s.monetized ? 'earning' : ads.pct >= 1 ? 'ads-ready' : fan.pct >= 1 ? 'fan-ready' : 'building';
  const need = rules.shortsAdsUpkeep;
  const upkeep = s.monetized && need
    ? { have: s.shortsViews90d, need, pct: Math.min(1, s.shortsViews90d / need) } : null;
  return { stage, fan, ads, upkeep };
}

/** Days until the ads tier at the pace of the last two weeks, or null if that pace never reaches it. */
export function forecast(s: ChannelStats, daily: { views: number; subs: number }[], date: string) {
  if (!daily.length) return null;
  const recent = daily.slice(-14);
  const rate = (k: 'views' | 'subs') => recent.reduce((n, d) => n + d[k], 0) / recent.length;
  const viewRate = rate('views'), subRate = rate('subs');

  const window = daily.slice(-90).map((d) => d.views);
  const missing = 90 - window.length;
  const unexplained = Math.max(0, s.shortsViews90d - window.reduce((a, b) => a + b, 0));
  if (missing > 0) window.unshift(...Array<number>(missing).fill(unexplained / missing));

  let views = window.reduce((a, b) => a + b, 0), subs = s.subs;
  const start = Date.parse(date.slice(0, 10));
  for (let day = 0; day <= 365; day++) {
    const on = new Date(start + day * 864e5).toISOString().slice(0, 10);
    const need = rulesOn(on).ads;
    const reach = views >= need.shortsViews || s.watchHours365d >= need.watchHours;
    if (subs >= need.subs && reach) return { days: day, date: on };
    views += viewRate - window.shift()!;
    window.push(viewRate);
    subs += subRate;
  }
  return null;
}
