import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createFinder } from '../server/finder.ts';

const seen: { path: string; q: URLSearchParams; headers: Record<string, unknown> }[] = [];
let handler: (path: string, q: URLSearchParams) => { status?: number; json: unknown };
const server = createServer((req, res) => {
  const u = new URL(req.url!, 'http://x'); seen.push({ path: u.pathname, q: u.searchParams, headers: req.headers });
  const out = handler(u.pathname, u.searchParams); res.writeHead(out.status ?? 200, { 'content-type': 'application/json' }).end(JSON.stringify(out.json));
});
await new Promise<void>((r) => server.listen(0, r)); after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, NOW = Date.parse('2026-12-22T12:00:00Z');
const make = (keys = { google: 'gkey', twitchId: 'tid', twitchSecret: 'tsec' }) => createFinder({ keys: () => keys, bases: { youtube: base, twitch: base, twitchToken: `${base}/token` }, now: () => NOW });
const YT = { kind: 'youtube' as const, ext_id: 'UC1', playlist: 'UU1' }, TW = { kind: 'twitch' as const, ext_id: '77', playlist: null };

test('a YouTube channel is found by handle, and the key stays out of the address', async () => {
  seen.length = 0; handler = () => ({ json: { items: [{ id: 'UC1', snippet: { title: 'VOD Channel', customUrl: '@vods' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] } });
  assert.deepEqual(await make().channel('youtube', '@vods'), { ext_id: 'UC1', name: 'VOD Channel', playlist: 'UU1', url: 'https://www.youtube.com/channel/UC1' });
  assert.equal(seen[0].q.get('forHandle'), '@vods'); assert.equal(seen[0].headers['x-goog-api-key'], 'gkey'); assert.ok(!seen[0].q.has('key'));
});
test('only finished, long, recent streams are listed', async () => {
  const v = (id: string, d: string, at: string, live = 'none') => ({ id, snippet: { title: id, publishedAt: at, description: '', channelId: 'UC1', channelTitle: 'c', liveBroadcastContent: live }, contentDetails: { duration: d } });
  handler = (p) => p.endsWith('playlistItems') ? { json: { items: ['a', 'b', 'c', 'd', 'e'].map((x) => ({ contentDetails: { videoId: x } })) } }
    : { json: { items: [v('a', 'PT8H2M', '2026-12-21T00:00:00Z'), v('b', 'PT45S', '2026-12-21T00:00:00Z'), v('c', 'PT5H', '2026-11-01T00:00:00Z'), v('d', 'P1DT2H', '2026-12-20T00:00:00Z'), v('e', 'PT0S', '2026-12-22T00:00:00Z', 'live')] } };
  assert.deepEqual((await make().latest(YT)).map((x) => [x.ext_id, x.seconds]), [['a', 28920], ['d', 93600]]);
});
test('YouTube signals come from comments and chapters, and survive comments being off', async () => {
  handler = (p) => p.endsWith('commentThreads') ? { json: { items: [{ snippet: { topLevelComment: { snippet: { textDisplay: '1:00:00 INSANE', likeCount: 50 } } } }] } }
    : { json: { items: [{ id: 'a', snippet: { title: 't', publishedAt: '2026-12-21T00:00:00Z', description: '0:00 Start\n30:00 The bet\n1:10:00 End', channelId: 'UC1', channelTitle: 'c' }, contentDetails: { duration: 'PT2H' } }] } };
  const hits = await make().signals('youtube', YT.ext_id, { ext_id: 'a', seconds: 7200, published_at: '2026-12-21T00:00:00Z' });
  assert.ok(hits.some((h) => h.signal === 'comments' && h.start === 3600)); assert.ok(hits.some((h) => h.signal === 'chapters' && h.start === 1800));
  const ok = handler; handler = (p, q) => p.endsWith('commentThreads') ? { status: 403, json: { error: { errors: [{ reason: 'commentsDisabled' }] } } } : ok(p, q);
  assert.ok((await make().signals('youtube', YT.ext_id, { ext_id: 'a', seconds: 7200, published_at: '2026-12-21T00:00:00Z' })).every((h) => h.signal === 'chapters'));
});
test('Twitch signals are the clips viewers cut from that stream', async () => {
  seen.length = 0;
  handler = (p) => p === '/token' ? { json: { access_token: 'AT', expires_in: 5000 } } : p.endsWith('/clips') ? { json: { data: [{ video_id: '9', vod_offset: 120, duration: 28.5, view_count: 4000, title: 'no way' }, { video_id: '8', vod_offset: 5, duration: 20, view_count: 9, title: 'x' }, { video_id: '9', vod_offset: null, duration: 20, view_count: 9, title: 'y' }] } }
    : { json: { data: [{ id: '9', user_id: '77', user_name: 'N', title: 'T', duration: '3h8m33s', created_at: '2026-12-21T00:00:00Z' }] } };
  const f = make(), hits = await f.signals('twitch', TW.ext_id, { ext_id: '9', seconds: 11313, published_at: '2026-12-21T00:00:00Z' });
  assert.equal(hits.length, 1); assert.equal(hits[0].start, 120); assert.equal(hits[0].note, 'no way');
  assert.equal((await f.latest(TW))[0].seconds, 11313);
  assert.equal(seen.filter((s) => s.path === '/token').length, 1); assert.equal(seen.at(-1)!.headers['client-id'], 'tid');
});
test('a missing key or a refusal is explained in plain words', async () => {
  await assert.rejects(make({ google: '', twitchId: '', twitchSecret: '' }).channel('youtube', '@x'), /Google API key.*Settings/);
  await assert.rejects(make({ google: '', twitchId: '', twitchSecret: '' }).channel('twitch', 'x'), /Twitch.*Settings/);
  handler = () => ({ json: { items: [], data: [] } });
  await assert.rejects(make().channel('youtube', '@nobody'), /No YouTube channel/);
});
