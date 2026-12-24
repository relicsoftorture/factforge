import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { createMedia } from '../server/media.ts';
import { ffmpeg, probe } from '../server/render.ts';

const real = globalThis.fetch; afterEach(() => { globalThis.fetch = real; });
const H = { host: 'localhost:4600' }, J = { ...H, 'content-type': 'application/json' };
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });

test('stock footage and voice are fetched, and each line lasts as long as its voice', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-')), clip = join(dir, 'stock.mp4'), say = join(dir, 'say.mp3'), out = join(dir, 'o.mp4');
  await Promise.all([ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=30:duration=1', '-pix_fmt', 'yuv420p', clip]), ffmpeg(['-f', 'lavfi', '-i', 'sine=duration=2.5', say])]);
  const asked: string[] = [];
  globalThis.fetch = (async (u: string) => {
    asked.push(String(u));
    if (u.includes('/videos/search')) return json({ videos: [{ id: 1, video_files: [{ link: 'https://cdn.example/a.mp4', width: 1080, height: 1920, file_type: 'video/mp4' }] }] });
    return new Response(readFileSync(u.includes('elevenlabs') ? say : clip));
  }) as typeof fetch;
  const media = createMedia(() => ({ zeroCost: false, pexelsKey: 'p', elevenLabsKey: 'e', voiceId: 'v' }) as never, dir);
  await media.short({ id: 1, beats: [{ line: 'One.', footage: 'snow' }, { line: 'Two.', footage: 'ice' }], style: 0, voice: 'a', out });
  const p = await probe(out);
  assert.ok(p.duration > 5 && p.duration < 5.8, String(p.duration)); assert.ok(p.hasAudio);
  assert.ok(asked.some((u) => u.includes('query=snow'))); assert.equal(asked.filter((u) => u.includes('text-to-speech/v')).length, 2);
});

async function linking(channelId: string) {
  const a = await createApp({ dataDir: mkdtempSync(join(tmpdir(), 'mc-')), port: 4600, demo: false });
  a.settings.save({ googleClientId: 'id', googleClientSecret: 's' });
  globalThis.fetch = (async (u: string) => u.includes('oauth2.googleapis.com') ? json({ access_token: 'AT', refresh_token: 'fake-refresh-token', expires_in: 3600 })
    : u.includes('/channels') ? json({ items: [{ id: channelId, snippet: { title: 'My Lab' }, statistics: { subscriberCount: '7' }, contentDetails: { relatedPlaylists: { uploads: 'UU' } } }] }) : json({})) as typeof fetch;
  const start = async (id: number) => new URL((await a.app.inject({ url: `/oauth/start/${id}`, headers: H })).headers.location as string).searchParams.get('state');
  return { ...a, start, back: (state: string | null) => a.app.inject({ url: `/oauth/callback?code=c&state=${state}`, headers: H }) };
}
test('linking a channel saves its name and encrypted access, and the link works once', async () => {
  const t = await linking('UC1');
  await t.app.inject({ method: 'POST', url: '/api/channels', headers: J, payload: { role: 'lab', niche: 'science' } });
  const state = await t.start(1);
  assert.equal((await t.back(state)).statusCode, 302);
  const row = t.db.get<{ name: string; tokens: string }>('SELECT name, tokens FROM channels')!;
  assert.equal(row.name, 'My Lab'); assert.ok(!row.tokens.includes('fake-refresh-token')); assert.equal(JSON.parse(t.settings.decrypt(row.tokens)).refresh, 'fake-refresh-token');
  assert.equal((await t.back(state)).statusCode, 400);
});
test('the same YouTube channel cannot fill two places', async () => {
  const t = await linking('UC1');
  for (const niche of ['a', 'b']) await t.app.inject({ method: 'POST', url: '/api/channels', headers: J, payload: { niche } });
  await t.back(await t.start(1));
  assert.equal((await t.back(await t.start(2))).statusCode, 409);
});

test('a recording is listened to, transcribed at the right time, and cut with captions', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-')); mkdirSync(join(dir, 'vods'));
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=50', '-f', 'lavfi', '-i', 'sine=duration=50', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(dir, 'vods', 'r.mp4')]);
  let form: FormData, heard = 0;
  globalThis.fetch = (async (_u: string, o: RequestInit) => { form = o.body as FormData; return json({ words: [{ text: 'No', start: 1, end: 1.3, type: 'word' }, { text: ' ', start: 1.3, end: 1.4, type: 'spacing' }, { text: '(laughs)', start: 2, end: 3, type: 'audio_event' }, { text: 'way', start: 1.4, end: 1.8, type: 'word' }] }); }) as typeof fetch;
  const media = createMedia(() => ({ zeroCost: false, elevenLabsKey: 'e' }) as never, dir, (s) => { heard += s; });
  const l = await media.listen('vods/r.mp4'); assert.ok(Math.abs(l.seconds - 50) < 1 && l.levels.length >= 49);
  const words = (await media.transcribe('vods/r.mp4', 20, 15))!;
  assert.deepEqual(words, [{ text: 'No', start: 21, end: 21.3 }, { text: 'way', start: 21.4, end: 21.8 }]); assert.equal(form!.get('model_id'), 'scribe_v2'); assert.equal(heard, 15);
  assert.ok((form!.get('file') as File).size > 1000);
  await media.moment({ file: 'vods/r.mp4', start: 20, length: 16, headline: 'H', framing: 'Zoomed in', words, style: 1, out: join(dir, 'o.mp4') });
  const p = await probe(join(dir, 'o.mp4')); assert.equal(p.height, 1920); assert.ok(Math.abs(p.duration - 16) < 0.4);
  await assert.rejects(media.listen('../../etc/passwd'), /inside the data folder/);
  assert.equal(await createMedia(() => ({ zeroCost: true }) as never, dir, undefined, { ...tone(1), installed: () => false }).transcribe('vods/r.mp4', 0, 5), null);
});

/** A stand-in for the speech models, which are large downloads. The real ones are tried by hand; see chatgpt.md. */
const tone = (seconds: number) => ({ installed: () => true, say: async (_text: string, _voice: string, file: string) => { await ffmpeg(['-f', 'lavfi', '-i', `sine=duration=${seconds}`, file]); }, hear: async () => [{ text: 'free', start: 1, end: 1.5 }] });

test('at zero cost, paid services are never called even when their keys are saved', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-')), asked: string[] = [], said: string[] = []; mkdirSync(join(dir, 'vods'));
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=20', '-f', 'lavfi', '-i', 'sine=duration=20', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(dir, 'vods', 'r.mp4')]);
  globalThis.fetch = (async (u: string) => { asked.push(String(u)); return json({}); }) as typeof fetch;
  const speech = tone(2), media = createMedia(() => ({ zeroCost: true, elevenLabsKey: 'e' }) as never, dir, () => assert.fail('nothing was billed'), { ...speech, say: async (t, v, f) => { said.push(v); return speech.say(t, v, f); } });
  assert.deepEqual(await media.transcribe('vods/r.mp4', 5, 10), [{ text: 'free', start: 6, end: 6.5 }]);
  await media.short({ id: 1, beats: [{ line: 'One.', footage: 'snow' }], style: 0, voice: 'af_heart', out: join(dir, 'o.mp4') });
  assert.ok(Math.abs((await probe(join(dir, 'o.mp4'))).duration - 2.15) < 0.3); assert.deepEqual(said, ['af_heart']); assert.deepEqual(asked, []);
});
test('Pixabay fills in when Pexels has no key, nothing suitable, or no requests left, and answers are reused', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-')), clip = join(dir, 'stock.mp4'), asked: string[] = []; let pexels: Response | null = null;
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=1', '-pix_fmt', 'yuv420p', clip]);
  globalThis.fetch = (async (u: string) => {
    asked.push(new URL(u).host + new URL(u).pathname);
    if (u.includes('api.pexels.com')) return pexels!.clone();
    if (u.includes('pixabay.com/api')) return json({ hits: [1, 2].map((id) => ({ id, videos: { medium: { url: `https://cdn.example/${id}.mp4`, width: 1920, height: 1080, size: 9 }, tiny: { url: 'https://cdn.example/tiny.mp4', width: 640, height: 360, size: 1 } } })) });
    return new Response(readFileSync(clip));
  }) as typeof fetch;
  const keys = { zeroCost: true, pexelsKey: '', pixabayKey: 'x' }, media = createMedia(() => keys as never, dir, undefined, tone(1)), make = (id: number, n = 1) => media.short({ id, beats: Array(n).fill({ line: 'One.', footage: 'snow' }), style: 0, voice: 'a', out: join(dir, `${id}.mp4`) });
  await make(1, 2); assert.deepEqual(asked, ['pixabay.com/api/videos/', 'cdn.example/1.mp4', 'cdn.example/2.mp4'], 'one search serves both lines, with different clips');
  keys.pexelsKey = 'p'; pexels = json({}, 429); asked.length = 0; await make(2); assert.deepEqual(asked, ['api.pexels.com/videos/search', 'cdn.example/1.mp4']);
});
test('a long video is wide, has a card and start time for each chapter, and a thumbnail', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-')), media = createMedia(() => ({ zeroCost: true }) as never, dir, undefined, tone(6)), out = join(dir, 'long.mp4');
  const chapter = (heading: string) => ({ heading, beats: [{ line: 'A line to say.', footage: 'x' }, { line: 'Another line.', footage: 'y' }] });
  const made = await media.long({ id: 9, chapters: [chapter('One'), chapter('Two'), chapter('Three')], thumbnail: 'COLD KILLS', style: 1, voice: 'a', out });
  const p = await probe(out); assert.deepEqual([p.width, p.height], [1920, 1080]); assert.ok(Math.abs(p.duration - 36.9) < 1.5, String(p.duration));
  assert.equal(made.starts[0], 0); assert.ok(Math.abs(made.starts[1] - 12.3) < 0.6); assert.ok(Math.abs(made.starts[2] - 24.6) < 0.9);
  const t = await probe(out.replace('.mp4', '.jpg')).catch(() => null); assert.deepEqual([t?.width, t?.height], [1280, 720]);
});

test('linking ignores stale callbacks after replacement or another sign-in',async()=>{
 const t=await linking('UC1');
 const add=()=>t.app.inject({method:'POST',url:'/api/channels',headers:J,payload:{name:'First'}});
 await add();
 const old=await t.start(1),next=await t.start(1);
 assert.equal((await t.back(old)).statusCode,400);
 await t.app.inject({method:'POST',url:'/api/channels/1/remove',headers:J,payload:{}});
 await add();
 assert.equal((await t.back(next)).statusCode,400);
 assert.equal(t.db.get<{tokens:string|null}>('select tokens from channels')?.tokens,null);
 await t.app.close();t.db.close();
});

test('connection check reads identity and analytics, rejects mismatches and unlink holds queued uploads',async()=>{
 const t=await linking('UC1');
 const post=(path:string)=>t.app.inject({method:'POST',url:'/api/channels/1/'+path,headers:J,payload:{}});
 const id=t.db.insert('channels',{name:'My lab',yt_id:'UC1',tokens:t.settings.encrypt(JSON.stringify({access:'test',expires:Date.now()+3600000,refresh:'x'})),created_at:'x'});
 const urls:string[]=[];const mock=globalThis.fetch;
 globalThis.fetch=async (url,options)=>{urls.push(String(url));assert.equal(options?.method??'GET','GET');return mock(url,options)};
 const ok=await post('check');assert.equal(ok.statusCode,200);assert.equal(ok.json().id,'UC1');assert.equal(urls.length,3);
 assert.ok(!ok.body.includes('test'));assert.ok(urls.every(u=>!u.includes('/upload')));
 t.db.update('channels',id,{yt_id:'UC2'});assert.equal((await post('check')).statusCode,409);
 const v=t.db.insert('videos',{channel_id:id,status:'ready',visibility:'public',created_at:'x'});
 t.db.insert('video_observations',{video:v,owner:'UC1',hours:72,engaged:50,observed:'x'});
 const pending=await t.start(id);
 assert.equal((await post('unlink')).statusCode,200);assert.equal((await t.back(pending)).statusCode,400);
 assert.equal((await post('check')).statusCode,409);
 assert.equal(t.db.get<{status:string}>('select status from videos')?.status,'review');
 assert.equal(t.db.get<{visibility:string}>('select visibility from videos')?.visibility,'private');
 assert.equal(t.db.all('select * from video_observations').length,0);
 await t.app.close();t.db.close();
});
