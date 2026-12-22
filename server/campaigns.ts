/** Clipping and affiliate campaigns. Text comes from you or a feed you are allowed to use; nothing here visits Whop. */

export interface Campaign {
  name: string;
  url: string | null;
  ratePer1k: number | null;
  minViews: number;
  maxPayout: number | null;
  budgetLeft: number | null;
  platforms: string[];
  requirements: string;
}
export interface CampaignRules {
  autoAccept: boolean;
  minRate: number;
  minBudgetLeft: number;
  maxMinViews: number;
  maxOpen: number;
  blockedWords: string[];
}
export const defaultRules: CampaignRules = {
  autoAccept: true,
  minRate: 1,
  minBudgetLeft: 250,
  maxMinViews: 25_000,
  maxOpen: 6,
  blockedWords: ['casino', 'gambling', 'betting', 'sportsbook', 'slots', 'forex', 'adult', 'onlyfans', 'vape', 'nicotine'],
};

const NUM = String.raw`\$?\s*([\d,]+(?:\.\d+)?)\s*([km])?\b`;
function amount(text: string, pattern: string): number | null {
  const m = text.match(new RegExp(pattern.replace('NUM', NUM), 'i'));
  if (!m) return null;
  const scale = { k: 1e3, m: 1e6 }[m[2]?.toLowerCase() as 'k' | 'm'] ?? 1;
  return Number(m[1].replaceAll(',', '')) * scale;
}

export function parseCampaigns(text: string): Campaign[] {
  return text.split(/^\s*[-=_*]{3,}\s*$/m).map((s) => s.trim()).filter(Boolean).map((block) => {
    const platforms = Object.entries({ youtube: /you\s?tube|\byt\b/i, tiktok: /tik\s?tok/i, instagram: /instagram|\breels?\b|\big\b/i, x: /\btwitter\b|\bx\.com\b/i })
      .filter(([, re]) => re.test(block)).map(([name]) => name);
    return {
      name: block.split('\n')[0].trim().slice(0, 120),
      url: block.match(/https?:\/\/[^\s)>\]]+/)?.[0] ?? null,
      ratePer1k: amount(block, String.raw`NUM\s*(?:\/|per|for(?: every)?)\s*(?:1k|1,?000|thousand)`) ?? amount(block, String.raw`NUM\s*(?:cpm|rpm)`) ?? amount(block, String.raw`(?:cpm|rpm)\s*:?\s*NUM`),
      minViews: amount(block, String.raw`min(?:imum)?(?: of)?(?: views)?\s*:?\s*NUM\s*(?:views)?`) ?? 0,
      maxPayout: amount(block, String.raw`max(?:imum)?(?: payout)?\s*:?\s*NUM`),
      budgetLeft: amount(block, String.raw`(?:budget(?: left| remaining)?|remaining|left)\s*:?\s*NUM`),
      platforms,
      requirements: block.slice(0, 4000),
    };
  });
}

export function evaluate(c: Campaign, rules: CampaignRules, openCount: number): { accept: boolean; needsYou: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const text = `${c.name} ${c.requirements}`;
  const blocked = rules.blockedWords.find((w) => new RegExp(String.raw`(?<!\w)${w.replace(/[^\w\s]/g, '\\$&')}(?!\w)`, 'i').test(text));
  if (blocked) reasons.push(`Mentions a blocked word: ${blocked}`);
  if (c.ratePer1k !== null && c.ratePer1k < rules.minRate) reasons.push(`Pays $${c.ratePer1k.toFixed(2)} per 1,000 views, below your $${rules.minRate.toFixed(2)} minimum`);
  if (c.platforms.length && !c.platforms.includes('youtube')) reasons.push('Does not accept YouTube Shorts');
  if (c.budgetLeft !== null && c.budgetLeft < rules.minBudgetLeft) reasons.push(`Only $${c.budgetLeft} of budget left`);
  if (c.minViews > rules.maxMinViews) reasons.push(`Pays nothing below ${c.minViews.toLocaleString('en-US')} views`);
  if (openCount >= rules.maxOpen) reasons.push(`Already running ${openCount} campaigns, your limit`);
  if (reasons.length) return { accept: false, needsYou: false, reasons };
  if (c.ratePer1k === null) return { accept: false, needsYou: true, reasons: ['No pay rate found'] };
  if (!c.platforms.length) return { accept: false, needsYou: true, reasons: ['Does not say which platforms count'] };
  return { accept: rules.autoAccept, needsYou: !rules.autoAccept, reasons: ['Meets all your rules'] };
}

export function dueAt(publishedAt: string, minutes: number): string {
  return new Date(Date.parse(publishedAt) + minutes * 60_000).toISOString();
}
