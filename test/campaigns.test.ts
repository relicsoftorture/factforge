import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCampaigns, evaluate, defaultRules, dueAt } from '../server/campaigns.ts';

const text = `Podcast Clips – The Founder Hour
$2.50 per 1,000 views
Platforms: TikTok, YouTube Shorts, Instagram
Budget left: $4,200
Minimum 5,000 views
Max payout $300 per video
https://whop.com/founder-hour/clipping`;

test('reads rate, platforms, budget, minimum and link from pasted text', () => {
  const [c] = parseCampaigns(text);
  assert.equal(c.name, 'Podcast Clips – The Founder Hour');
  assert.equal(c.ratePer1k, 2.5);
  assert.equal(c.budgetLeft, 4200);
  assert.equal(c.minViews, 5000);
  assert.equal(c.maxPayout, 300);
  assert.ok(c.platforms.includes('youtube'));
  assert.equal(c.url, 'https://whop.com/founder-hour/clipping');
});
test('splits several campaigns separated by a line of dashes', () => {
  assert.equal(parseCampaigns(`${text}\n---\nMusic promo\n$0.80 CPM\nTikTok only`).length, 2);
});
test('understands k and m suffixes and CPM', () => {
  const [c] = parseCampaigns('Gaming clips\n$1.2 CPM\nBudget remaining $10k\nmin 10k views\nYouTube');
  assert.equal(c.ratePer1k, 1.2); assert.equal(c.budgetLeft, 10_000); assert.equal(c.minViews, 10_000);
});
test('accepts a campaign that meets every rule', () => {
  assert.equal(evaluate(parseCampaigns(text)[0], defaultRules, 0).accept, true);
});
test('says exactly why it rejects', () => {
  const [c] = parseCampaigns('Casino slots clips\n$0.40 per 1k views\nTikTok only');
  const v = evaluate(c, defaultRules, 0);
  assert.equal(v.accept, false);
  assert.equal(v.reasons.length, 3);
});
test('blocked words match whole words only', () => {
  const [c] = parseCampaigns('Alphabet learning clips\n$2 per 1k views\nYouTube Shorts');
  assert.equal(evaluate(c, { ...defaultRules, blockedWords: ['bet'] }, 0).accept, true);
});
test('a missing pay rate goes to a person, never auto-accepted', () => {
  const [c] = parseCampaigns('Mystery campaign\nYouTube Shorts');
  assert.deepEqual(evaluate(c, defaultRules, 0), { accept: false, needsYou: true, reasons: ['No pay rate found'] });
});
test('stops accepting when enough campaigns are already open', () => {
  assert.equal(evaluate(parseCampaigns(text)[0], defaultRules, defaultRules.maxOpen).accept, false);
});
test('submission falls due 30 minutes after posting', () => {
  assert.equal(dueAt('2026-12-22T10:00:00.000Z', 30), '2026-12-22T10:30:00.000Z');
});
