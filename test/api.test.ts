import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { seedDemo } from '../server/demo.ts';

const make = async (password?: string) => createApp({ dataDir: mkdtempSync(join(tmpdir(), 'mc-')), port: 4600, demo: false, password });
const H = { host: 'localhost:4600' };
const J = { ...H, 'content-type': 'application/json', origin: 'http://localhost:4600' };

test('other websites cannot call the app', async () => {
  const { app } = await make();
  const post = (headers: Record<string, string>) => app.inject({ method: 'POST', url: '/api/settings', headers: { 'content-type': 'application/json', ...headers }, payload: { autopilot: true } });
  assert.equal((await post({ host: 'localhost:4600', origin: 'https://evil.example' })).statusCode, 403);
  assert.equal((await post({ host: 'evil.example' })).statusCode, 403);
  assert.equal((await app.inject({ url: '/api/state', headers: { host: 'evil.example' } })).statusCode, 403);
  assert.equal((await post(J)).statusCode, 200);
});
test('saved keys and channel tokens never reach the browser', async () => {
  const { app, db, settings } = await make();
  await app.inject({ method: 'POST', url: '/api/settings', headers: J, payload: { anthropicKey: 'sk-very-secret' } });
  db.insert('channels', { name: 'A', tokens: settings.encrypt('{"access":"tok-secret"}'), created_at: 'x' });
  const r = await app.inject({ url: '/api/state', headers: H });
  assert.equal(r.statusCode, 200); assert.ok(!r.body.includes('secret')); assert.ok(!('tokens' in r.json().channels[0]));
});
test('bad input gets a plain explanation', async () => {
  const { app } = await make();
  const r = await app.inject({ method: 'POST', url: '/api/settings', headers: J, payload: { rpm: -5 } });
  assert.equal(r.statusCode, 400); assert.match(r.json().error, /rpm/);
});
test('review: approve sends to the queue, reject removes, and neither works twice', async () => {
  const { app, db } = await make();
  db.insert('channels', { name: 'A', created_at: 'x' });
  for (let i = 0; i < 2; i++) db.insert('videos', { channel_id: 1, status: 'review', created_at: 'x' });
  const act = (id: number, action: string) => app.inject({ method: 'POST', url: `/api/videos/${id}/${action}`, headers: J, payload: {} });
  assert.equal((await act(1, 'approve')).statusCode, 200); assert.equal((await act(2, 'reject')).statusCode, 200);
  assert.deepEqual(db.all<{ status: string }>('SELECT status FROM videos').map((v) => v.status), ['ready', 'rejected']);
  assert.equal((await act(2, 'approve')).statusCode, 409);
});
test('the campaign feed needs its token', async () => {
  const { app, db } = await make();
  const send = (t?: string) => app.inject({ method: 'POST', url: '/api/intake', headers: { host: 'localhost:4600', 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, payload: { text: 'Clips\n$2 per 1k views\nYouTube' } });
  assert.equal((await send('')).statusCode, 401);
  await app.inject({ method: 'POST', url: '/api/settings', headers: J, payload: { intakeToken: 'abc123' } });
  assert.equal((await send('nope')).statusCode, 401); assert.equal((await send('abc123')).statusCode, 200);
  assert.equal(db.all('SELECT * FROM campaigns').length, 1);
});
test('a sign-in callback with an unknown state is refused', async () => {
  const { app } = await make();
  assert.equal((await app.inject({ url: '/oauth/callback?code=x&state=forged', headers: H })).statusCode, 400);
});
test('a password protects everything when set', async () => {
  const { app } = await make('hunter2');
  assert.equal((await app.inject({ url: '/api/state', headers: H })).statusCode, 401);
  assert.equal((await app.inject({ url: '/api/state', headers: { ...H, authorization: `Basic ${Buffer.from('me:hunter2').toString('base64')}` } })).statusCode, 200);
});
test('footage upload keeps to the assets folder', async () => {
  const { app, db } = await make();
  db.insert('campaigns', { source: 'paste', name: 'C', status: 'accepted', created_at: 'x' });
  const r = await app.inject({ method: 'POST', url: '/api/campaigns/1/footage?name=..%2F..%2Fevil.mp4', headers: { ...H, origin: J.origin, 'content-type': 'application/octet-stream' }, payload: Buffer.from('not a video') });
  assert.equal(r.statusCode, 400); assert.equal(db.get<{ asset: string | null }>('SELECT asset FROM campaigns')!.asset, null);
});
test('demo data fills every part of the app and the learner finds the planted winner', async () => {
  const { app, db, settings } = await createApp({ dataDir: mkdtempSync(join(tmpdir(), 'mc-')), port: 4600, demo: true });
  seedDemo(db, settings, Date.now());
  const s = (await app.inject({ url: '/api/state', headers: H })).json();
  assert.equal(s.channels.length, 6); assert.equal(s.channels.filter((c: any) => c.role === 'lab').length, 1);
  assert.ok(s.trends.length && s.campaigns.length && s.todos.length && s.events.length && s.daily.length === 90);
  const hook = s.learning.dimensions.hook;
  assert.equal(hook[0].arm, 'Surprising number'); assert.equal(hook[0].verdict, 'winner');
  assert.equal((await app.inject({ method: 'POST', url: '/api/run/sync', headers: J, payload: {} })).statusCode, 409);
});

test('asking for work while autopilot is off says so instead of doing nothing', async () => {
  const { app } = await createApp({ dataDir: mkdtempSync(join(tmpdir(), 'mc-')), port: 4600, demo: false });
  const run = async (job: string) => app.inject({ method: 'POST', url: `/api/run/${job}`, headers: { host: 'localhost:4600', 'content-type': 'application/json' }, payload: {} });
  for (const job of ['plan', 'trends', 'reflect']) { const r = await run(job); assert.equal(r.statusCode, 409); assert.match(r.json().error, /autopilot/i); }
  assert.equal((await run('sync')).statusCode, 200);
});

/* ---------- Categories and streamer clips ---------- */
const EXT = { host: 'localhost:4600', 'content-type': 'application/json', origin: 'chrome-extension://abcdefghijklmnop' };
async function withStream() {
  const a = await make(), src = a.db.insert('sources', { kind: 'youtube', ext_id: 'UC1', name: 'Big', created_at: 'x' });
  const vod = a.db.insert('vods', { source_id: src, ext_id: 'dQw4w9WgXcQ', title: 'Long one', url: 'https://youtu.be/dQw4w9WgXcQ', seconds: 7200, published_at: new Date().toISOString(), created_at: new Date().toISOString() });
  a.settings.save({ intakeToken: 'tok' });
  const post = (url: string, payload: object, headers: Record<string, string> = J) => a.app.inject({ method: 'POST', url, headers, payload });
  return { ...a, src, vod, post };
}
test('channels are connected to categories, and labs start on trends only', async () => {
  const t = await withStream();
  await t.post('/api/channels', { niche: 'a', role: 'lab' }); await t.post('/api/channels', { niche: 'b' }); await t.post('/api/channels', { niche: '', categories: ['clips'] });
  const cats = () => t.app.inject({ url: '/api/state', headers: H }).then((r) => (r.json().channels as { id: number; categories: string[] }[]).sort((a, b) => a.id - b.id).map((c) => c.categories));
  assert.deepEqual(await cats(), [['trends'], ['trends'], ['clips']]);
  await t.post('/api/channels/2', { categories: ['clips', 'campaigns', 'clips'] }); assert.deepEqual((await cats())[1], ['clips', 'campaigns']);
  assert.equal((await t.post('/api/channels/2', { categories: ['nonsense'] })).statusCode, 400);
});
test('the extension can mark moments and send lists with its token, and nothing else', async () => {
  const t = await withStream(), auth = { ...EXT, authorization: 'Bearer tok' }, url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const r = await t.post('/api/moments', { url, at: 600, note: 'ha' }, auth);
  assert.equal(r.statusCode, 200); assert.deepEqual(r.json(), { stream: 'Long one', added: 1 });
  assert.equal((await t.post('/api/moments', { url, text: '20:00 one\n40:00 two' }, auth)).json().added, 2);
  assert.equal((await t.post('/api/moments', { url, at: 600 }, { ...EXT, authorization: 'Bearer no' })).statusCode, 401);
  assert.equal((await t.post('/api/settings', { autopilot: true }, auth)).statusCode, 403);
  assert.equal((await t.post('/api/moments', { url: 'https://evil.example/', at: 5 }, auth)).statusCode, 400);
  assert.equal((await t.post('/api/intake', { text: 'Clips\n$2 per 1k views\nYouTube' }, auth)).statusCode, 200);
});
test('the extension token works even when the app has a password', async () => {
  const { app, settings, db } = await make('hunter2'); settings.save({ intakeToken: 'tok' });
  const s = db.insert('sources', { kind: 'twitch', ext_id: '1', name: 'n', created_at: 'x' }); db.insert('vods', { source_id: s, ext_id: '2345678901', title: 'T', seconds: 900, published_at: 'x', created_at: 'x' });
  assert.equal((await app.inject({ method: 'POST', url: '/api/moments', headers: { ...EXT, authorization: 'Bearer tok' }, payload: { url: 'https://www.twitch.tv/videos/2345678901', at: 60 } })).statusCode, 200);
});
test('the stream, its moments and every category reach the screen without transcripts or keys', async () => {
  const t = await withStream(); t.settings.save({ googleApiKey: 'AIza-hidden' });
  t.db.insert('moments', { vod_id: t.vod, start: 5, peak: 9, end: 30, score: 3, signals: '["comments"]', words: '[{"text":"hiddenword"}]', created_at: 'x' });
  const r = await t.app.inject({ url: '/api/state', headers: H }), s = r.json();
  assert.equal(s.vods[0].moments.length, 1); assert.equal(s.vods[0].source, 'Big'); assert.ok(!/hidden/.test(r.body)); assert.equal(s.settings.googleApiKey, true);
  assert.deepEqual(s.categories.map((c: { key: string }) => c.key), ['trends', 'memes', 'clips', 'screen', 'campaigns', 'long']);
});
test('a person can keep, skip and retime a moment, and permission is off until given', async () => {
  const t = await withStream(), m = t.db.insert('moments', { vod_id: t.vod, start: 5, peak: 9, end: 30, score: 3, created_at: 'x' });
  const row = () => t.db.get<{ status: string; start: number; end: number }>('SELECT status, start, "end" FROM moments')!;
  await t.post(`/api/moments/${m}`, { status: 'picked', start: 10, end: 40 }); assert.deepEqual({ ...row() }, { status: 'picked', start: 10, end: 40 });
  assert.equal((await t.post(`/api/moments/${m}`, { start: 10, end: 400 })).statusCode, 400);
  assert.equal(t.db.get<{ allowed: number }>('SELECT allowed FROM sources')!.allowed, 0);
  assert.equal((await t.post(`/api/sources/${t.src}`, { allowed: true, note: 'emailed' })).statusCode, 200); assert.equal(t.db.get<{ allowed: number }>('SELECT allowed FROM sources')!.allowed, 1);
});
test('recordings cannot be attached from outside their folder', async () => {
  const t = await withStream();
  for (const name of ['../master-control.db', '/etc/passwd', 'missing.mp4']) assert.equal((await t.post(`/api/vods/${t.vod}/attach`, { name })).statusCode, 400);
});
