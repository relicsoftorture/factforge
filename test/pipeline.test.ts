import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { ffmpeg, probe } from '../server/render.ts';

/** The real app, database, files and ffmpeg. Only the four outside services are stand-ins. */
test('from a followed channel to a finished, captioned clip', { timeout: 240_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-')), json = (x: unknown) => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } }), asked: string[] = [];
  const posted = new Date(Date.now() - 36e5).toISOString(), ID = 'dQw4w9WgXcQ', LENGTH = 1300;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input)); asked.push(url.host + url.pathname);
    if (url.pathname.endsWith('/channels')) return json({ items: [{ id: 'UC1', snippet: { title: 'Big Streams', customUrl: '@big' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] });
    if (url.pathname.endsWith('/playlistItems')) return json({ items: [{ contentDetails: { videoId: ID } }] });
    if (url.pathname.endsWith('/videos')) return json({ items: [{ id: ID, snippet: { title: 'Long night', publishedAt: posted, description: '', channelId: 'UC1', channelTitle: 'Big Streams', liveBroadcastContent: 'none' }, contentDetails: { duration: 'PT21M40S' } }] });
    if (url.pathname.endsWith('/commentThreads')) return json({ items: [{ snippet: { topLevelComment: { snippet: { textDisplay: '10:00 he actually did it', likeCount: 90 } } } }] });
    if (url.host === 'api.elevenlabs.io') return json({ words: ['Wait', 'watch', 'this.', 'No', 'way!'].map((text, i) => ({ text, start: 20 + i * 0.5, end: 20.4 + i * 0.5, type: 'word' })) });
    if (url.host === 'api.anthropic.com') {
      const prompt = JSON.stringify(JSON.parse(String(init?.body ?? await (input as Request).text())).messages), judging = prompt.includes('Pick the moments');
      const text = judging ? { cuts: [...prompt.matchAll(/Moment (\d+), (\d+) to/g)].map((m) => ({ moment: Number(m[1]), keep: m[1] === '0', start: Number(m[2]) + 18, end: Number(m[2]) + 36, title: 'He did it', why: 'Clear payoff', score: 8 })) } : { title: 'He actually did it', description: 'The whole room lost it.', tags: ['stream'], headline: '“No way!”' };
      return json({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: JSON.stringify(text) }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } });
    }
    throw new Error(`unexpected request to ${url}`);
  }) as typeof fetch;

  const { app, db, settings, engine, previews } = await createApp({ dataDir: dir, port: 4600, demo: false }), headers = { host: 'localhost:4600', 'content-type': 'application/json' };
  const post = async (url: string, payload: object) => { const r = await app.inject({ method: 'POST', url, headers, payload }); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  settings.save({ zeroCost: false, googleApiKey: 'g', elevenLabsKey: 'e', anthropicKey: 'a' });
  const channel = db.insert('channels', { name: 'Clips', role: 'growth', mode: 'review', categories: '["clips"]', per_day: 1, tokens: 'x', yt_id:'UC1', last_sync: new Date().toISOString(), created_at: posted });
  await post('/api/sources', { url: 'youtube.com/@big', allowed: true, note: 'Discord rules', campaign_id: null });
  await engine.vods.watch();
  mkdirSync(join(dir, 'vods'), { recursive: true }); const file = join(dir, 'vods', `Long night [${ID}].mp4`);
  await ffmpeg(['-f', 'lavfi', '-i', `testsrc=size=160x90:rate=1:duration=${LENGTH}`, '-f', 'lavfi', '-i', `sine=duration=${LENGTH}`, '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-shortest', file]);
  utimesSync(file, Date.now() / 1000 - 300, Date.now() / 1000 - 300);
  await engine.runJob('folder'); await engine.runJob('dig');
  settings.save({ autopilot: true }); await engine.runJob('plan'); await engine.runJob('clip_preview');
  const preview=db.get<{id:number;status:string;note:string}>('SELECT * FROM previews')!;
  assert.equal(preview?.status,'review',JSON.stringify(db.all('SELECT level, message FROM events'))+preview?.note);
  assert.equal(db.all('SELECT * FROM videos').length,0);
  const made=previews.file(preview.id);assert.ok(existsSync(made));
  const p=await probe(made);assert.equal(p.height,1920);assert.ok(p.duration>=17&&p.duration<=25);
  await post('/api/format/'+preview.id+'/decision',{action:'approve'});
  await post('/api/format/'+preview.id+'/assign',{channel});
  const v=(await app.inject({url:'/api/state',headers})).json().videos[0];
  assert.equal(v.status,'ready');assert.equal(v.channel_id,channel);assert.equal(v.category,'clips');
  assert.match(v.description,/From Big Streams: https:\/\/www\.youtube\.com\/watch\?v=/);
  assert.equal((await app.inject({ url: '/recording/1', headers: { ...headers, range: 'bytes=0-99' } })).statusCode, 206);
  assert.ok(!asked.some((x) => /watch|download|googlevideo/.test(x)), 'the app never fetches the stream itself');
  await app.close();
});
