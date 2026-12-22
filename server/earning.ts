import type { Stage } from './monetization.ts';

/** Where money can come from outside YouTube's ad reports and campaigns. These are typed in by hand. */
export const INCOME = { affiliate: 'Affiliate links', shopping: 'YouTube Shopping', fans: 'Fan funding', sponsor: 'Sponsors', product: 'Your own products', elsewhere: 'Other platforms', other: 'Anything else' } as const;
export type IncomeSource = keyof typeof INCOME;
export const INCOME_KEYS = Object.keys(INCOME) as [IncomeSource, ...IncomeSource[]];

const ENOUGH_VIEWS = 10_000, RULE_CHANGE = '2027-02-01';
/** Pay per 1,000 views: your own figure once enough views have been paid for, the assumption from Settings until then. */
export function rate(money: number, views: number, assumed: number): { value: number; measured: boolean } {
  return views >= ENOUGH_VIEWS && money > 0 ? { value: (money / views) * 1000, measured: true } : { value: assumed, measured: false };
}

export interface Picture {
  date: string;
  channels: { name: string; linked: boolean; role: 'lab' | 'growth'; stage: Stage; categories: string[]; subs: number }[];
  runningCampaigns: number; waitingCampaigns: number; offers: number; longBlocked: string | null; longViews: number; unlinkedLong: number;
  /** Moves you ticked off, for things the app can't see for itself. */
  done: string[];
}
export interface Move { key: string; title: string; why: string; go: string | null; link: string | null; tick: boolean }

const list = (x: string[]) => (x.length > 2 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : x.join(' and '));

/** What to do next, most valuable first: money that is already open, then what pays without a following, then multipliers. */
export function moves(p: Picture): Move[] {
  const out: Move[] = [], add = (key: string, title: string, why: string, o: Partial<Move> = {}) => { if (!p.done.includes(key)) out.push({ key, title, why, go: null, link: null, tick: false, ...o }); };
  const live = p.channels.filter((c) => c.linked), names = (stage: Stage) => live.filter((c) => c.stage === stage).map((c) => c.name);
  const ads = names('ads-ready'), fans = names('fan-ready'), long = p.channels.some((c) => c.categories.includes('long'));

  if (ads.length) add('apply', `Apply for ads on ${list(ads)}`, `Already qualified, so every view until then earns nothing.${p.date < RULE_CHANGE ? ' From 1 February 2027 new applicants need twice as much.' : ''}`, { link: 'https://studio.youtube.com' });
  if (fans.length) add('fans', `Turn on fan funding and Shopping for ${list(fans)}`, 'Both open at 500 subscribers, long before ads. Shopping pays commission on products you tag, and depends on your country.', { link: 'https://studio.youtube.com', tick: true });
  if (!p.runningCampaigns) add('campaigns', p.waitingCampaigns ? 'Finish joining the campaigns you accepted' : 'Take on a paid campaign', 'Campaigns pay by the view from the first post, with no subscriber minimum.', { go: 'campaigns' });
  if (!long) add('long', 'Connect a channel to Long videos', 'Long videos pay many times more per view than Shorts, and their watch hours are a second way to reach ads.', { go: 'categories' });
  else if (p.longBlocked) add('long', 'Unblock long videos', p.longBlocked, { go: 'settings' });
  if (long && !p.offers) add('offers', 'Add an affiliate offer', 'Links in long video descriptions can be clicked, and pay without a subscriber minimum. Links under Shorts can\'t be clicked.', { go: 'money' });
  if (p.unlinkedLong) add('relate', `Point ${p.unlinkedLong === 1 ? 'a Short' : `${p.unlinkedLong} Shorts`} at ${p.unlinkedLong === 1 ? 'its long video' : 'their long videos'}`, 'A related video is the one link a Short may carry to your own work. It takes a minute in YouTube Studio.', { go: 'money' });
  if (live.length) add('dub', 'Turn on automatic dubbing', 'Free in YouTube Studio, under Settings, Upload defaults. It opens the same videos to viewers in other languages.', { link: 'https://support.google.com/youtube/answer/15569972', tick: true });
  if (live.some((c) => c.subs >= 1_000)) add('sponsor', 'Put a contact address on your channels', 'Sponsors write to you, and one deal can beat months of Shorts ads.', { link: 'https://studio.youtube.com', tick: true });
  return out;
}
