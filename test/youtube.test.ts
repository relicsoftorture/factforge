import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createYouTube, YouTubeError } from '../server/youtube.ts';

const seen: { method: string; url: URL; body: string; headers: IncomingMessage['headers'] }[] = [];
let handler: (r: (typeof seen)[number]) => { status?: number; json?: unknown; headers?: Record<string, string> };
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
  const r = { method: req.method!, url: new URL(req.url!, 'http://x'), body: Buffer.concat(chunks).toString(), headers: req.headers };
  seen.push(r); const out = handler(r);
  res.writeHead(out.status ?? 200, { 'content-type': 'application/json', ...out.headers }).end(JSON.stringify(out.json ?? {}));
});
await new Promise<void>((r) => server.listen(0, r));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const yt = createYouTube({ clientId: () => 'cid', clientSecret: () => 'sec', bases: { api: base, upload: base, analytics: base, token: `${base}/token`, auth: 'https://accounts.example/auth' }, now: () => Date.parse('2026-12-22T12:00:00Z') });
const fresh = () => ({ access: 'A', refresh: 'R', expires: Date.parse('2026-12-22T13:00:00Z') });

test('the sign-in link asks for offline access, revenue scope and carries the state', () => {
  const u = new URL(yt.authUrl('http://localhost:4600/oauth/callback', 'st8'));
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.equal(u.searchParams.get('state'), 'st8');
  assert.match(u.searchParams.get('scope')!, /yt-analytics-monetary\.readonly/);
});

test('an expired token is refreshed once and handed back for saving', async () => {
  seen.length = 0; let saved = '';
  handler = (r) => r.url.pathname === '/token' ? { json: { access_token: 'B', expires_in: 3600 } } : { json: { items: [{ id: 'UC1', snippet: { title: 'Lab', customUrl: '@lab' }, statistics: { subscriberCount: '12', viewCount: '34' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] } };
  const c = await yt.session({ ...fresh(), expires: 0 }, (t) => { saved = t.access; }).channel();
  assert.deepEqual(c, { ytId: 'UC1', name: 'Lab', handle: '@lab', subs: 12, totalViews: 34, uploadsPlaylist: 'UU1' });
  assert.equal(saved, 'B');
  assert.equal(seen.at(-1)!.headers.authorization, 'Bearer B');
});

test('revoked access is reported as needing a reconnect', async () => {
  handler = () => ({ status: 400, json: { error: 'invalid_grant' } });
  await assert.rejects(yt.session({ ...fresh(), expires: 0 }, () => {}).channel(), (e: YouTubeError) => e.kind === 'reconnect');
});

test('quota errors are told apart from other refusals', async () => {
  handler = () => ({ status: 403, json: { error: { message: 'Quota', errors: [{ reason: 'quotaExceeded' }] } } });
  await assert.rejects(yt.session(fresh(), () => {}).channel(), (e: YouTubeError) => e.kind === 'quota');
});

test('totals read Shorts engaged views over 90 days and watch hours over 365, without Shorts time', async () => {
  handler = (r) => r.url.searchParams.get('startDate') === '2026-09-23'
    ? { json: { rows: [['SHORTS', 5000], ['VIDEO_ON_DEMAND', 70]] } }
    : { json: { rows: [['SHORTS', 9999], ['VIDEO_ON_DEMAND', 600], ['LIVE_STREAM', 60]] } };
  assert.deepEqual(await yt.session(fresh(), () => {}).totals(), { shortsViews90d: 5000, watchHours365d: 11 });
});

test('a channel without monetization still returns daily views, with revenue unknown', async () => {
  handler = (r) => r.url.searchParams.get('metrics')!.includes('estimatedRevenue') ? { status: 403, json: { error: { message: 'Forbidden', errors: [{ reason: 'forbidden' }] } } } : { json: { rows: [['2026-12-20', 100, 3]] } };
  assert.deepEqual(await yt.session(fresh(), () => {}).daily(90), { revenueKnown: false, rows: [{ day: '2026-12-20', views: 100, subs: 3, revenue: 0 }] });
});

test('a monetized channel returns daily revenue', async () => {
  handler = () => ({ json: { rows: [['2026-12-20', 100, 3, 0.42]] } });
  assert.deepEqual(await yt.session(fresh(), () => {}).daily(90), { revenueKnown: true, rows: [{ day: '2026-12-20', views: 100, subs: 3, revenue: 0.42 }] });
});

test('upload declares AI and paid content and returns what YouTube actually set', async () => {
  seen.length = 0;
  const file = join(mkdtempSync(join(tmpdir(), 'mc-')), 'v.mp4'); writeFileSync(file, 'MOVIE');
  handler = (r) => r.method === 'POST' ? { headers: { location: `${base}/put-here` } } : { json: { id: 'vid1', status: { privacyStatus: 'private' } } };
  const r = await yt.session(fresh(), () => {}).upload({ file, title: 'T'.repeat(140), description: 'd <b>', tags: ['x'], synthetic: true, paid: true });
  assert.deepEqual(r, { id: 'vid1', privacy: 'private' });
  const meta = JSON.parse(seen[0].body);
  assert.equal(meta.snippet.title.length, 100);
  assert.ok(!/[<>]/.test(meta.snippet.description));
  assert.equal(meta.status.privacyStatus, 'public');
  assert.equal(meta.status.selfDeclaredMadeForKids, false);
  assert.equal(meta.status.containsSyntheticMedia, true);
  assert.equal(meta.paidProductPlacementDetails.hasPaidProductPlacement, true);
  assert.equal(seen[1].body, 'MOVIE');
});

test('trend search returns fresh Shorts with speed in views per hour', async () => {
  handler = (r) => r.url.pathname.endsWith('/search')
    ? { json: { items: [{ id: { videoId: 'a' } }, { id: { videoId: 'b' } }] } }
    : { json: { items: [
      { id: 'a', snippet: { title: 'Fast', publishedAt: '2026-12-22T02:00:00Z', channelTitle: 'C' }, statistics: { viewCount: '10000' }, contentDetails: { duration: 'PT45S' } },
      { id: 'b', snippet: { title: 'Long video', publishedAt: '2026-12-22T02:00:00Z', channelTitle: 'C' }, statistics: { viewCount: '99999' }, contentDetails: { duration: 'PT12M' } }] } };
  const t = await yt.session(fresh(), () => {}).searchShorts('space');
  assert.deepEqual(t, [{ id: 'a', title: 'Fast', channel: 'C', views: 10000, viewsPerHour: 1000 }]);
});

test('a thumbnail is sent as a picture to the right video', async () => {
  handler = (r) => r.url.pathname === '/token' ? { json: { access_token: 'B', expires_in: 3600 } } : { json: {} };
  const file = join(mkdtempSync(join(tmpdir(), 'mc-')), 't.jpg'); writeFileSync(file, 'JPG');
  await yt.session(fresh(), () => {}).thumbnail('vid1', file);
  const r = seen.at(-1)!; assert.equal(r.url.pathname, '/upload/youtube/v3/thumbnails/set'); assert.equal(r.url.searchParams.get('videoId'), 'vid1'); assert.equal(String(r.body), 'JPG');
});

test('video analytics merge by video ID and preserve missing results',async()=>{
 handler=({url})=>url.searchParams.get('metrics')?.includes('averageViewDuration')
  ?{json:{rows:[['second',80,12,3,200]]}}
  :{json:{rows:[['first',100,1,65,0],['second',200,2,70,0]]}};
 const rows=await yt.session(fresh(),()=>{}).videoReports();
 assert.equal(rows[0].engaged,undefined);
 assert.equal(rows[1].engaged,80);assert.equal(rows[1].shares,3);assert.equal(rows[1].seconds,12);
});
