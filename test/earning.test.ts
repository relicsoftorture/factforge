import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { moves, rate, type Picture } from '../server/earning.ts';
import { createApp } from '../server/app.ts';

const base: Picture = { date: '2026-12-22', channels: [], runningCampaigns: 0, waitingCampaigns: 0, offers: 0, longBlocked: null, longViews: 0, unlinkedLong: 0, done: [] };
const ch = (x: Partial<Picture['channels'][number]> = {}) => ({ name: 'A', linked: true, role: 'growth' as const, stage: 'building' as const, categories: ['trends'], subs: 100, ...x });
const keys = (p: Partial<Picture>) => moves({ ...base, ...p }).map((m) => m.key);

test('a channel that qualifies for ads comes first, and before February that is urgent', () => {
  const m = moves({ ...base, channels: [ch({ stage: 'ads-ready' })] }); assert.equal(m[0].key, 'apply'); assert.match(m[0].why, /1 February 2027/);
  assert.ok(!/February/.test(moves({ ...base, date: '2027-03-01', channels: [ch({ stage: 'ads-ready' })] })[0].why));
});
test('campaigns and affiliate links are suggested early because neither needs a subscriber', () => {
  assert.deepEqual(keys({ channels: [ch()] }).slice(0, 2), ['campaigns', 'long']);
  assert.ok(!keys({ channels: [ch()], runningCampaigns: 1 }).includes('campaigns'));
  assert.ok(keys({ channels: [ch({ categories: ['long'] })] }).includes('offers')); assert.ok(!keys({ channels: [ch({ categories: ['long'] })], offers: 2 }).includes('offers'));
});
test('long videos say what is missing instead of asking for a connection that exists', () => {
  const m = moves({ ...base, channels: [ch({ categories: ['long'] })], longBlocked: 'Needs footage.' }); assert.equal(m.find((x) => x.key === 'long')!.why, 'Needs footage.');
});
test('500 subscribers opens fan funding and Shopping, and finished moves stay away', () => {
  assert.ok(keys({ channels: [ch({ stage: 'fan-ready' })] }).includes('fans')); assert.ok(!keys({ channels: [ch({ stage: 'fan-ready' })], done: ['fans'] }).includes('fans'));
});
test('what 1,000 views pay is measured once there is enough to measure, and says so', () => {
  assert.deepEqual(rate(0, 0, 0.05), { value: 0.05, measured: false }); assert.deepEqual(rate(3, 900, 0.05), { value: 0.05, measured: false }); assert.deepEqual(rate(50, 20_000, 2.5), { value: 2.5, measured: true });
});

const J = { host: 'localhost:4600', 'content-type': 'application/json' };
test('offers and other income are saved, checked and counted', async () => {
  const { app, db } = await createApp({ dataDir: mkdtempSync(join(tmpdir(), 'mc-')), port: 4600, demo: false });
  const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url: `/api/${url}`, headers: J, payload }), state = async () => (await app.inject({ url: '/api/state', headers: J })).json();
  assert.equal((await post('offers', { name: 'Kit', url: 'javascript:alert(1)', pitch: '', niche: '' })).statusCode, 400);
  const offer = (await post('offers', { name: 'Kit', url: 'https://a.example/x?tag=me', pitch: 'Mine', niche: 'science' })).json().id;
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await post('income', { day: today, source: 'affiliate', amount: 12.5, offer_id: offer })).statusCode, 200);
  assert.equal((await post('income', { day: '2020-01-01', source: 'fans', amount: 4 })).statusCode, 200);
  assert.equal((await post('income', { day: today, source: 'theft', amount: 4 })).statusCode, 400); assert.equal((await post('income', { day: 'soon', source: 'fans', amount: 4 })).statusCode, 400); assert.equal((await post('income', { day: today, source: 'fans', amount: 0 })).statusCode, 400);
  let s = await state(); assert.equal(s.totals.other, 16.5); assert.equal(s.totals.other30, 12.5); assert.equal(s.money.offers[0].earned, 12.5);
  await post(`offers/${offer}/remove`); s = await state(); assert.equal(s.money.offers.length, 0); assert.equal(s.totals.other, 16.5, 'money already earned stays counted');
  await post(`income/${s.money.income[0].id}/remove`); assert.equal((await state()).money.income.length, 1);
  const c = db.insert('channels', { name: 'A', categories: '["long"]', created_at: 'x' }), short = db.insert('videos', { channel_id: c, status: 'published', title: 'S', yt_video_id: 's1', created_at: 'x', published_at: today });
  const long = db.insert('videos', { channel_id: c, status: 'published', category: 'long', title: 'L', yt_video_id: 'l1', parent_id: short, created_at: 'x', published_at: today });
  assert.ok((await state()).todos.some((t: { kind: string; id: number }) => t.kind === 'relate' && t.id === long)); assert.equal((await post(`videos/${long}/related`)).statusCode, 200); assert.ok(!(await state()).todos.some((t: { kind: string }) => t.kind === 'relate'));
  assert.deepEqual((await state()).local, { running: false, ready: false, model: (await state()).local.model, pulling: null, problem: null, voice: true, size: (await state()).local.size });
  await app.close();
});
