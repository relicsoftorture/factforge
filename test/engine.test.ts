import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type VideoRow, type ChannelRow, type SubmissionRow } from '../server/db.ts';
import { createSettings } from '../server/settings.ts';
import { createEngine, type EngineDeps } from '../server/engine.ts';
import { NotReady } from '../server/ollama.ts';
import { voiceFor } from '../server/speech.ts';
import { mulberry32 } from '../server/learner.ts';
import { YouTubeError, type UploadInfo } from '../server/youtube.ts';

const HOUR = 36e5;
function setup(channels = 2) {
  const dir = mkdtempSync(join(tmpdir(), 'mc-')), db = openDb(join(dir, 'a.db')), settings = createSettings(db, dir);
  let clock = Date.parse('2026-12-22T06:00:00Z'), n = 0;
  const world = {
    dir, db, settings, uploads: [] as { channel: string; title: string }[], sent: [] as string[], online: {} as Record<string, UploadInfo[]>,
    daily: { revenueKnown: false, rows: [] as { day: string; views: number; subs: number; revenue: number }[] },
    failUpload: null as null | ((ch: string) => Error | null), scriptFor: null as null | (() => string), scripts: 0,
    cuts: [] as { start: number; length: number; words: unknown[]; framing: string }[], recording: 7200, levels: [] as number[], speech: true as boolean | 'broken', finderDown: false, judged: 0, writerReady: true, noFacts: false, voiced: true, scriptFault: null as Error | null, briefs: [] as any[], longs: [] as any[], thumbs: [] as string[], thumbFault: false, descriptions: [] as string[], paid: [] as boolean[],
    hits: [600, 2400, 5000].map((start, i) => ({ start, end: start + 30, weight: 9 - i, signal: 'comments' as const, note: `note ${i}` })),
    advance: (h: number) => { clock += h * HOUR; }, now: () => clock,
    video: (id: number) => db.get<VideoRow>('SELECT * FROM videos WHERE id = ?', id)!,
    videos: () => db.all<VideoRow>('SELECT * FROM videos ORDER BY id'), channel: (id: number) => db.get<ChannelRow>('SELECT * FROM channels WHERE id = ?', id)!,
  };
  const deps: EngineDeps = {
    db, settings, dataDir: dir, now: () => clock, rng: mulberry32(3), notify: async (m) => { world.sent.push(m); },
    session: (c) => ({
      channel: async () => ({ ytId: `UC${c.id}`, name: c.name, handle: null, subs: 10, totalViews: 5, uploadsPlaylist: `UU${c.id}` }),
      totals: async () => ({ shortsViews90d: 100, watchHours365d: 1 }), daily: async () => world.daily, videoReports: async () => [],
      uploads: async () => world.online[c.name] ?? [], stats: async () => [],
      searchShorts: async () => [{ id: 'x', title: 'cold battery', channel: 'z', views: 9000, viewsPerHour: 900 }],
      upload: async (u) => { const e = world.failUpload?.(c.name); if (e) throw e; world.uploads.push({ channel: c.name, title: u.title }); world.descriptions.push(u.description); world.paid.push(u.paid); return { id: `yt${++n}`, privacy: 'public' }; },
      thumbnail: async (id) => { if (world.thumbFault) throw new Error('Verify your phone first.'); world.thumbs.push(id); },
    }),
    local: { check: async () => {}, status: () => ({ running: world.writerReady, ready: world.writerReady, model: 'm', pulling: null, problem: null }) },
    facts: async (names) => world.noFacts ? [] : [{ title: `About ${names[0]}`, url: 'https://en.wikipedia.org/wiki/X', text: 'It is so.' }],
    writer: {
      topics: async (niche) => [1, 2, 3, 4, 5, 6].map((i) => ({ topic: `${niche} topic ${i}`, angle: 'a', viewsPerHour: 100 * i, samples: 3, examples: [] })),
      script: async (b) => { world.briefs.push(b); if (world.scriptFault) throw world.scriptFault; world.scripts++; const w = world.scriptFor?.() ?? Array.from({ length: 30 }, () => Math.random().toString(36).slice(2, 8)).join(' ');
        return { title: `Title ${world.scripts}`, description: 'd', tags: [], beats: [{ line: w, footage: 'x' }], sources: [0] }; },
      subjects: async ({ topic }) => { if (world.scriptFault) throw world.scriptFault; return [`subject of ${topic}`]; },
      outline: async (b) => { world.briefs.push(b); return { title: 'The long answer', description: 'Why it happens.', tags: ['a'], thumbnail: 'IT COMES BACK', chapters: ['One', 'Two', 'Three'].map((heading) => ({ heading, covers: 'c' })) }; },
      chapter: async () => ({ beats: [{ line: Array.from({ length: 400 }, () => Math.random().toString(36).slice(2, 8)).join(' '), footage: 'x' }], sources: [0] }),
      clip: async () => ({ title: `Clip ${++world.scripts}`, description: 'watch', tags: [], headline: 'H' }),
      judge: async (b) => { world.judged++; return b.moments.map((m, moment) => ({ moment, keep: moment !== 1, start: m.from + 18, end: m.from + 50, title: `Pick ${moment}`, why: 'funny', score: 8 - moment })); },
      reflect: async () => ['lesson'],
    },
    media: {
      voiced: () => world.voiced, long: async (l) => { world.longs.push(l); writeFileSync(l.out, 'v'); writeFileSync(l.out.replace('.mp4', '.jpg'), 't'); return { starts: [0, 65.4, 3671], seconds: 3700 }; },
      short: async () => {}, clip: async () => ({ start: 10 }), moment: async (m) => { world.cuts.push(m); },
      listen: async () => ({ seconds: world.recording, levels: world.levels }),
      transcribe: async (_f, from) => { if (world.speech === 'broken') throw new Error('no service'); return world.speech ? [{ text: 'No', start: from + 21, end: from + 21.4 }, { text: 'way!', start: from + 21.5, end: from + 22 }] : null; },
    },
    finder: {
      channel: async (kind, ref) => ({ ext_id: `ext-${ref}`, name: `Streamer ${ref}`, playlist: 'UU', url: `https://x/${kind}/${ref}` }),
      video: async (_k, id) => ({ ext_id: id, title: `Stream ${id}`, seconds: 7200, published_at: new Date(clock - HOUR).toISOString(), url: `https://youtu.be/${id}`, owner: { ext_id: 'ext-@other', name: 'Other', playlist: null, url: 'u' } }),
      latest: async (x) => { if (world.finderDown) throw new Error('YouTube refused: key'); return [{ ext_id: `vod-${x.ext_id}`, title: 'Eight hours', seconds: 7200, published_at: new Date(clock - 3 * HOUR).toISOString(), url: 'https://youtu.be/v', owner: { ext_id: x.ext_id, name: 'n', playlist: 'UU', url: 'u' } }]; },
      signals: async () => world.hits,
    },
  };
  for (let i = 0; i < channels; i++) db.insert('channels', { name: `ch${i + 1}`, role: i ? 'growth' : 'lab', niche: `n${i}`, color: i, per_day: 2, categories: i ? '["trends","campaigns"]' : '["trends"]', tokens: 'x', created_at: new Date(clock).toISOString() });
  settings.save({ autopilot: true });
  const engine = createEngine(deps);
  return { ...world, world, engine, deps, async runDay() { await engine.findTrends(); await engine.plan(); while (await engine.produceOne()); } };
}

test('plans, writes, renders and posts within the daily limit', async () => {
  const t = setup();
  await t.runDay();
  assert.ok(t.videos().every((v) => v.status === 'ready' && v.publish_at));
  for (let i = 0; i < 24; i++) { t.world.advance(1); await t.engine.publishDue(); }
  for (const c of [1, 2]) assert.ok(t.world.uploads.filter((u) => u.channel === `ch${c}`).length <= 3);
  assert.ok(t.world.uploads.length >= 2);
});

test('does nothing while autopilot is off', async () => {
  const t = setup(); t.settings.save({ autopilot: false });
  await t.runDay(); assert.equal(t.videos().length, 0);
  t.db.insert('videos', { channel_id: 1, status: 'ready', file: 'f', publish_at: '2026-12-22T00:00:00.000Z', created_at: 'x' });
  await t.engine.publishDue(); assert.equal(t.world.uploads.length, 0);
});

test('review mode holds every video for approval', async () => {
  const t = setup(1); t.db.update('channels', 1, { mode: 'review' });
  await t.runDay();
  assert.ok(t.videos().length > 0 && t.videos().every((v) => v.status === 'review'));
  t.world.advance(48); await t.engine.publishDue(); assert.equal(t.world.uploads.length, 0);
});

test('a crash during upload is never posted a second time', async () => {
  const t = setup(1);
  const id = t.db.insert('videos', { channel_id: 1, status: 'uploading', title: 'Boom', file: 'f', publish_at: '2026-12-22T05:00:00.000Z', created_at: 'x' });
  t.engine.recover();
  assert.equal(t.video(id).status, 'needs_check');
  await t.engine.publishDue(); assert.equal(t.world.uploads.length, 0);
  t.world.online.ch1 = [{ id: 'real', title: 'Boom', publishedAt: '2026-12-22T05:01:00.000Z', views: 5, likes: 0, comments: 0, seconds: 30 }];
  await t.engine.sync();
  assert.equal(t.video(id).status, 'needs_check'); assert.equal(t.video(id).yt_video_id, null);
});

test('an unclear upload remains held even after two empty syncs', async () => {
  const t = setup(1);
  const id = t.db.insert('videos', { channel_id: 1, status: 'ready', title: 'Net', file: 'f', publish_at: '2026-12-22T05:00:00.000Z', created_at: 'x' });
  t.world.failUpload = () => new YouTubeError('temporary', 'cut off');
  await t.engine.publishDue(); assert.equal(t.video(id).status, 'needs_check');
  await t.engine.sync(); assert.equal(t.video(id).status, 'needs_check');
  t.world.advance(1); await t.engine.sync(); assert.equal(t.video(id).status, 'needs_check');
});

test('a script too close to another channel is blocked', async () => {
  const t = setup(2); t.world.scriptFor = () => 'cold slows the chemistry inside your battery so keep the phone warm in a pocket';
  await t.runDay();
  assert.equal(t.videos().filter((v) => v.status === 'ready').length, 1);
  assert.match(t.videos().find((v) => v.status === 'failed')!.note!, /too close/i);
});

test('two growth channels never take the same trend in one week', async () => {
  const t = setup(4); t.db.run("UPDATE channels SET niche = 'same'");
  await t.runDay();
  const used = t.videos().filter((v) => v.channel_id !== 1).map((v) => v.trend_id);
  assert.ok(used.length > 2); assert.equal(new Set(used).size, used.length);
});

test('revoked access stops one channel and leaves the rest running', async () => {
  const t = setup(2);
  for (const c of [1, 2]) t.db.insert('videos', { channel_id: c, status: 'ready', title: `v${c}`, file: 'f', publish_at: '2026-12-22T05:00:00.000Z', created_at: 'x' });
  t.world.failUpload = (ch) => (ch === 'ch1' ? new YouTubeError('reconnect', 'gone') : null);
  await t.engine.publishDue();
  assert.match(t.channel(1).problem!, /reconnect/i); assert.equal(t.video(1).status, 'ready');
  assert.deepEqual(t.world.uploads.map((u) => u.channel), ['ch2']); assert.equal(t.world.sent.length, 1);
});

test('three refusals in a row pause the channel', async () => {
  const t = setup(1); t.world.failUpload = () => new YouTubeError('forbidden', 'no');
  for (let i = 0; i < 3; i++) { t.db.insert('videos', { channel_id: 1, status: 'ready', title: `v${i}`, file: 'f', publish_at: '2026-12-22T05:00:00.000Z', created_at: 'x' }); await t.engine.publishDue(); }
  assert.equal(t.channel(1).mode, 'paused');
});

test('posts on one channel stay at least two hours apart', async () => {
  const t = setup(1);
  for (let i = 0; i < 3; i++) t.db.insert('videos', { channel_id: 1, status: 'ready', title: `v${i}`, file: 'f', publish_at: '2026-12-22T05:00:00.000Z', created_at: 'x' });
  await t.engine.publishDue(); await t.engine.publishDue(); assert.equal(t.world.uploads.length, 1);
  t.world.advance(2.1); await t.engine.publishDue(); assert.equal(t.world.uploads.length, 2);
});

test('blocked topics never reach the queue', async () => {
  const t = setup(1); t.settings.save({ blockedTopics: ['n0'] });
  await t.runDay(); assert.equal(t.videos().length, 0);
});

test('writing stops at the daily Claude budget', async () => {
  const t = setup(1); t.settings.save({ zeroCost: false, anthropicKey: 'k', claudeDailyBudget: 1 }); t.engine.spend(1);
  await t.engine.findTrends(); await t.engine.plan(); assert.equal(await t.engine.produceOne(), false); assert.equal(t.world.scripts, 0);
});

test('a late revenue report does not erase earnings already recorded', async () => {
  const t = setup(1);
  t.world.daily = { revenueKnown: true, rows: [{ day: '2026-12-20', views: 10, subs: 1, revenue: 3 }] }; await t.engine.sync();
  assert.equal(t.channel(1).monetized, 0); assert.equal(t.channel(1).revenue_total, 3);
  Object.assign(t.world.daily, { revenueKnown: true, rows: [{ day: '2026-12-20', views: 10, subs: 1, revenue: 0 }] }); await t.engine.sync();
  assert.equal(t.channel(1).revenue_total, 3);
});

test('results count only once a video is three days old', async () => {
  const t = setup(1);
  const v = (h: number, yt: string) => t.db.insert('videos', { channel_id: 1, yt_video_id: yt, status: 'published', choices: '{"hook":"Question"}', views: 500, published_at: new Date(t.now() - h * HOUR).toISOString(), created_at: 'x' });
  const young = v(20, 'a'), old = v(80, 'b');
  await t.engine.sync(); t.engine.learn();
  assert.equal(t.video(young).outcome, null); assert.equal(t.video(old).outcome, 500);
});

test('campaign clips are labelled, posted and turned into a submission to-do', async () => {
  const t = setup(2);
  const [c] = await t.engine.intake('Founder clips\n$3 per 1k views\nYouTube Shorts\nhttps://whop.com/x', 'paste');
  assert.equal(c.status, 'accepted');
  t.db.update('campaigns', c.id, { joined: 1, asset: 'talk.mp4' });
  await t.runDay();
  const clip = t.videos().find((v) => v.campaign_id === c.id)!;
  assert.equal(clip.channel_id, 2); assert.match(clip.description, /#ad/);
  for (let i = 0; i < 30; i++) { t.world.advance(1); await t.engine.publishDue(); }
  const s = t.db.get<SubmissionRow>('SELECT * FROM submissions')!;
  assert.equal(s.status, 'due');
  assert.equal(Date.parse(s.due_at) - Date.parse(t.video(s.video_id).published_at!), 30 * 60_000);
  assert.ok(t.world.sent.some((m) => /submit/i.test(m)));
});

test('the same campaign pasted twice is stored once', async () => {
  const t = setup(1); const text = 'Founder clips\n$3 per 1k views\nYouTube\nhttps://whop.com/x';
  await t.engine.intake(text, 'paste'); await t.engine.intake(text, 'paste');
  assert.equal(t.db.all('SELECT id FROM campaigns').length, 1);
});

test('closing a campaign drops its waiting clips and leaves posted ones alone', () => {
  const t = setup(1), camp = t.db.insert('campaigns', { source: 'x', name: 'C', status: 'accepted', joined: 1, created_at: 'x' });
  const add = (status: string, campaign: number | null) => t.db.insert('videos', { channel_id: 1, status, campaign_id: campaign, publish_at: '2026-12-22T07:00:00.000Z', created_at: 'x' });
  const waiting = ['planned', 'review', 'ready', 'failed'].map((s) => add(s, camp)), posted = add('published', camp), other = add('ready', null);
  t.engine.closeCampaign(camp, 'finished');
  assert.deepEqual(waiting.map((id) => t.video(id).status), ['rejected', 'rejected', 'rejected', 'rejected']);
  assert.equal(t.video(posted).status, 'published'); assert.equal(t.video(other).status, 'ready');
  assert.equal(t.db.get<{ status: string }>('SELECT status FROM campaigns WHERE id = ?', camp)!.status, 'finished');
});

test('a clip still being made when its campaign closes is not posted', async () => {
  const t = setup(1), camp = t.db.insert('campaigns', { source: 'x', name: 'C', status: 'accepted', joined: 1, asset: 'a.mp4', created_at: 'x' });
  const id = t.db.insert('videos', { channel_id: 1, status: 'planned', campaign_id: camp, choices: '{}', publish_at: '2026-12-22T07:00:00.000Z', created_at: 'x' });
  t.deps.media.clip = async () => { t.engine.closeCampaign(camp, 'finished'); return { start: 1 }; };
  await t.engine.produceOne();
  assert.equal(t.video(id).status, 'rejected');
});

test('old video files are deleted, but never one still waiting to post', () => {
  const t = setup(1), old = '2026-12-01T00:00:00.000Z', recent = '2026-12-21T00:00:00.000Z';
  const add = (status: string, published_at: string | null, created_at: string) => {
    const file = join(t.dir, `${status}-${created_at.slice(0, 10)}.mp4`); writeFileSync(file, 'x');
    return { file, id: t.db.insert('videos', { channel_id: 1, status, file, published_at, created_at }) };
  };
  const gone = [add('published', old, old), add('rejected', null, old)], kept = [add('published', recent, recent), add('ready', null, old), add('review', null, old), add('needs_check', null, old)];
  t.engine.tidy();
  for (const v of gone) { assert.ok(!existsSync(v.file)); assert.equal(t.video(v.id).file, null); }
  for (const v of kept) { assert.ok(existsSync(v.file)); assert.equal(t.video(v.id).file, v.file); }
});

/* ---------- Categories and streamer clips ---------- */

const wire = (t: ReturnType<typeof setup>, id: number, ...cats: string[]) => t.db.update('channels', id, { categories: JSON.stringify(cats) });
async function withStream(t: ReturnType<typeof setup>, allowed = true) {
  const src = await t.engine.vods.follow({ url: '@big', allowed, note: 'said yes', campaign_id: null });
  await t.engine.vods.watch();
  const vod = t.db.get<{ id: number; ext_id: string }>('SELECT * FROM vods')!;
  return { src, vod, give: async () => { mkdirSync(join(t.dir, 'vods'), { recursive: true }); const f = join(t.dir, 'vods', `Eight hours [${vod.ext_id}].mp4`); writeFileSync(f, 'x'); utimesSync(f, t.world.now() / 1000 - 300, t.world.now() / 1000 - 300); await t.engine.vods.folder(); while (await t.engine.vods.dig()); return f; } };
}
const moments = (t: ReturnType<typeof setup>) => t.db.all<{ id: number; status: string; start: number; end: number; signals: string }>('SELECT * FROM moments ORDER BY start');

test('channels only make videos for the categories they are connected to', async () => {
  const t = setup(3); wire(t, 2, 'clips'); wire(t, 3);
  const { give } = await withStream(t); await give(); await t.runDay();
  const made = (id: number) => new Set(t.videos().filter((v) => v.channel_id === id).map((v) => v.category));
  assert.deepEqual([...made(1)], ['trends']); assert.deepEqual([...made(2)], ['clips']); assert.equal(made(3).size, 0);
});

test('a new stream is noticed, its moments found, and the recording asked for once', async () => {
  const t = setup(1); await withStream(t);
  assert.equal(moments(t).length, 3); assert.ok(moments(t).every((m) => m.status === 'found'));
  t.world.advance(7); await t.engine.vods.watch();
  assert.equal(moments(t).length, 3); assert.equal(t.world.sent.filter((m) => /recording/i.test(m)).length, 1);
  assert.equal(t.db.all('SELECT * FROM vods').length, 1);
});

test('once the recording arrives, Claude picks the cuts and clips are made with real captions', async () => {
  const t = setup(2); wire(t, 2, 'clips');
  const { give } = await withStream(t); await give();
  assert.deepEqual(moments(t).map((m) => m.status), ['picked', 'skipped', 'picked']);
  assert.equal(moments(t)[0].end - moments(t)[0].start, 32);
  await t.runDay();
  const clips = t.videos().filter((v) => v.category === 'clips');
  assert.equal(clips.length, 2); assert.equal(new Set(clips.map((v) => v.moment_id)).size, 2);
  assert.match(clips[0].description, /youtu\.be/); assert.equal(clips[0].synthetic, 0); assert.ok(!/#ad/.test(clips[0].description));
  assert.ok(t.world.cuts[0].words.length === 2 && t.world.cuts[0].length <= 59);
  assert.ok(JSON.parse(clips[0].choices).framing && JSON.parse(clips[0].choices).source);
});

test('without permission, moments are shown but nothing is cut', async () => {
  const t = setup(2); wire(t, 2, 'clips');
  const { give } = await withStream(t, false); await give(); await t.runDay();
  assert.ok(moments(t).length > 0); assert.equal(t.videos().filter((v) => v.category === 'clips').length, 0);
  assert.equal(t.world.sent.filter((m) => /recording/i.test(m)).length, 0);
});

test('withdrawing permission drops clips that are waiting', async () => {
  const t = setup(2); wire(t, 2, 'clips');
  const { src, give } = await withStream(t); await give(); await t.runDay();
  t.engine.vods.change(src, { allowed: false });
  assert.ok(t.videos().filter((v) => v.category === 'clips').every((v) => v.status === 'rejected'));
});

test('permission that comes from a campaign makes clips paid and ends with it', async () => {
  const t = setup(2); wire(t, 2, 'clips');
  const camp = t.db.insert('campaigns', { source: 'x', name: 'Streamer deal', status: 'accepted', joined: 1, created_at: 'x' });
  const { src, give } = await withStream(t); t.engine.vods.change(src, { campaign_id: camp }); await give(); await t.runDay();
  const clip = t.videos().find((v) => v.category === 'clips')!;
  assert.equal(clip.campaign_id, camp); assert.match(clip.description, /#ad/);
  t.engine.closeCampaign(camp, 'finished'); t.world.advance(24); await t.engine.plan();
  assert.ok(t.videos().filter((v) => v.category === 'clips').every((v) => v.status === 'rejected'));
});

test('one moment is never posted by two channels', async () => {
  const t = setup(3); wire(t, 2, 'clips'); wire(t, 3, 'clips');
  const { give } = await withStream(t); await give(); await t.runDay(); t.world.advance(24); await t.runDay();
  const used = t.videos().filter((v) => v.moment_id).map((v) => v.moment_id);
  assert.equal(used.length, 2); assert.equal(new Set(used).size, used.length);
});

test('a recording still being copied is left alone', async () => {
  const t = setup(1), { vod } = await withStream(t); mkdirSync(join(t.dir, 'vods'), { recursive: true });
  const f = join(t.dir, 'vods', `x [${vod.ext_id}].mp4`); writeFileSync(f, 'x'); utimesSync(f, t.world.now() / 1000 - 5, t.world.now() / 1000 - 5);
  await t.engine.vods.folder(); assert.equal(t.db.get<{ file: string | null }>('SELECT file FROM vods')!.file, null);
});

test('a recording of a different length is not cut at times that belong to the full stream', async () => {
  const t = setup(1); t.world.recording = 1800; t.world.levels = Array.from({ length: 1800 }, (_, i) => (i === 900 ? -5 : -40));
  const { give } = await withStream(t); await give();
  assert.ok(moments(t).length === 1 && moments(t)[0].start > 850 && moments(t)[0].end < 950);
});

test('no transcripts still leaves usable moments, and noise alone waits for you', async () => {
  for (const speech of [false, 'broken'] as const) {
    const t = setup(1); t.world.speech = speech; t.world.levels = Array.from({ length: 7200 }, (_, i) => (i === 3600 ? -5 : -40));
    const { give } = await withStream(t); await give();
    assert.equal(t.world.judged, 0); assert.deepEqual(moments(t).map((m) => m.status), ['picked', 'picked', 'found', 'picked']);
  }
});

test('moments you mark are always kept, and streams outside your list can be marked too', async () => {
  const t = setup(1); t.world.hits = [];
  await t.engine.vods.mark({ url: 'https://youtu.be/dQw4w9WgXcQ', at: 1000, note: 'this one' });
  const [m] = moments(t); assert.equal(m.status, 'picked'); assert.ok(m.start < 1000 && m.end > 1000);
  await t.engine.vods.stamps({ url: 'https://youtu.be/dQw4w9WgXcQ', text: '1:00:00 big win\n16:30 same moment' });
  assert.equal(moments(t).length, 2);
  const s = t.db.get<{ active: number; allowed: number }>('SELECT * FROM sources')!; assert.equal(s.active, 0); assert.equal(s.allowed, 0);
});

test('a streamer that cannot be read shows why and the others carry on', async () => {
  const t = setup(1); t.world.finderDown = true; await withStream(t).catch(() => {});
  assert.match(t.db.get<{ problem: string }>('SELECT problem FROM sources')!.problem, /refused/);
  t.world.finderDown = false; await t.engine.vods.watch(); assert.equal(t.db.get<{ problem: string | null }>('SELECT problem FROM sources')!.problem, null);
});

test('campaign footage goes through the same moment finder', async () => {
  const t = setup(2); wire(t, 2, 'campaigns');
  const camp = t.db.insert('campaigns', { source: 'x', name: 'Pod', status: 'accepted', joined: 1, asset: 'pod.mp4', created_at: 'x' });
  mkdirSync(join(t.dir, 'assets'), { recursive: true }); writeFileSync(join(t.dir, 'assets', 'pod.mp4'), 'x');
  t.world.levels = Array.from({ length: 7200 }, (_, i) => (i % 1200 === 600 ? -5 : -40));
  t.engine.vods.campaignFootage(camp, 'pod.mp4');
  await t.engine.plan(); assert.equal(t.videos().length, 0, 'waits until the footage has been listened to');
  while (await t.engine.vods.dig()); await t.runDay();
  const clips = t.videos().filter((v) => v.category === 'campaigns');
  assert.ok(clips.length > 0 && clips.every((v) => v.moment_id && v.campaign_id === camp && /#ad/.test(v.description)));
});

test('clips and trend videos are learned separately', async () => {
  const t = setup(1), at = '2026-12-10T00:00:00.000Z';
  t.db.insert('videos', { channel_id: 1, status: 'published', category: 'trends', choices: '{"format":"Explainer"}', outcome: 100, published_at: at, created_at: at });
  t.db.insert('videos', { channel_id: 1, status: 'published', category: 'clips', choices: '{"framing":"Zoomed in"}', outcome: 900, published_at: at, created_at: at });
  assert.deepEqual([t.engine.outcomes('trends').length, t.engine.outcomes('clips').length, t.engine.outcomes('all').length], [1, 1, 2]);
});

test("other people's data is cleared after 30 days, and recordings are never deleted", async () => {
  const t = setup(1), { give } = await withStream(t), file = await give();
  t.db.insert('trends', { topic: 'x', niche: 'n', views_per_hour: 50, examples: '["Someone else title"]', first_seen: '2026-12-22T00:00:00.000Z', last_seen: '2026-12-22T00:00:00.000Z' });
  t.world.advance(31 * 24); t.engine.tidy();
  assert.equal(t.db.get<{ examples: string }>("SELECT examples FROM trends WHERE topic = 'x'")!.examples, '[]');
  assert.ok(t.db.all<{ note: string }>('SELECT note FROM moments').every((m) => m.note === '')); assert.ok(existsSync(file));
});

/* ---------- Free mode ---------- */

test('at zero cost a saved Claude key is ignored: work waits for the free writer', async () => {
  const t = setup(1); t.settings.save({ anthropicKey: 'k' }); t.world.writerReady = false;
  await t.runDay(); assert.equal(t.world.scripts, 0); assert.equal(t.videos().length, 0);
  t.world.writerReady = true; await t.runDay(); assert.ok(t.world.scripts > 0);
});
test('a video waits when the free writer stops halfway, and you are told once', async () => {
  const t = setup(1); await t.engine.findTrends(); await t.engine.plan(); const n = t.videos().length;
  t.world.scriptFault = new NotReady('Start Ollama.'); await t.engine.produceOne(); await t.engine.produceOne();
  assert.ok(t.videos().every((v) => v.status === 'planned')); assert.equal(t.videos().length, n);
  assert.equal(t.db.all("SELECT id FROM events WHERE message LIKE '%Start Ollama%'").length, 1);
});
test('scripts are written from looked-up facts, and the page used is credited', async () => {
  const t = setup(1); await t.runDay();
  assert.match(t.world.briefs[0].facts[0].title, /^About subject of n0 topic/); assert.match(t.videos()[0].description, /Source: https:\/\/en\.wikipedia\.org\/wiki\/X/);
});
test('each channel speaks with its own voice unless you choose one', () => {
  assert.notEqual(voiceFor({ voice: '', color: 0 }), voiceFor({ voice: '', color: 1 })); assert.equal(voiceFor({ voice: 'bm_george', color: 0 }), 'bm_george'); assert.equal(voiceFor({ voice: 'gone', color: 0 }), 'af_heart');
});

/* ---------- Long videos ---------- */

function proven(views = 90_000) {
  const t = setup(2); t.settings.save({ pexelsKey: 'p', reviewLong: false });
  t.db.update('channels', 2, { categories: '["trends","long"]' });
  for (let i = 0; i < 8; i++) {
    const at = new Date(t.world.now() - (10 - i) * 24 * HOUR).toISOString();
    t.db.insert('trends', { topic: `old ${i}`, angle: 'a', niche: 'n1', first_seen: at, last_seen: '2026-01-01T00:00:00.000Z' });
    t.db.insert('videos', { channel_id: 2, status: 'published', yt_video_id: `s${i}`, category: 'trends', trend_id: i + 1, choices: '{"format":"Explainer"}', title: `Short ${i}`, script: 'its words', published_at: at, views: i === 4 ? views : 1000, outcome: i === 4 ? views : 1000, created_at: at });
  }
  return t;
}
const longs = (t: ReturnType<typeof setup>) => t.videos().filter((v) => v.category === 'long');

test('a Short that beats its channel becomes one long video a week, never the same topic twice', async () => {
  const t = proven(); await t.engine.planLong(); await t.engine.planLong();
  assert.equal(longs(t).length, 1); const v = longs(t)[0]; assert.equal(v.trend_id, 5); assert.equal(t.world.video(v.parent_id!).title, 'Short 4'); assert.equal(v.choices, '{}');
  t.db.update('videos', v.id, { status: 'published', published_at: new Date(t.world.now()).toISOString() });
  t.world.advance(8 * 24); await t.engine.planLong(); assert.equal(longs(t).length, 1, 'no other topic has earned one');
});
test('no long video without a clear winner, footage, a voice, or while autopilot is off', async () => {
  for (const spoil of [(t: any) => t.db.run('UPDATE videos SET outcome = 1000'), (t: any) => t.settings.save({ pexelsKey: '' }), (t: any) => { t.world.voiced = false; }, (t: any) => t.settings.save({ autopilot: false }), (t: any) => t.settings.save({ longPerWeek: 0 })]) {
    const t = proven(); spoil(t); await t.engine.planLong(); assert.equal(longs(t).length, 0);
  }
});
test('a long video is written chapter by chapter, with chapter times and a labelled affiliate link', async () => {
  const t = proven();
  t.db.insert('offers', { name: 'Other niche', url: 'https://x.example/no', pitch: 'no', niche: 'cars', created_at: 'x' });
  t.db.insert('offers', { name: 'Kit', url: 'https://x.example/kit?tag=me', pitch: 'The kit I would buy', niche: 'N1', created_at: 'x' });
  await t.engine.planLong(); t.db.run("DELETE FROM videos WHERE status = 'planned' AND category != 'long'"); await t.engine.produceOne();
  const v = longs(t)[0]; assert.equal(v.status, 'ready', v.note ?? ''); assert.equal(v.title, 'The long answer');
  assert.match(v.description, /0:00 One\n1:05 Two\n1:01:11 Three/); assert.match(v.description, /Paid link: The kit I would buy https:\/\/x\.example\/kit\?tag=me/); assert.ok(!v.description.includes('/no'));
  assert.equal(t.world.longs[0].chapters.length, 3); assert.equal(t.world.longs[0].thumbnail, 'IT COMES BACK');
  t.world.advance(48); await t.engine.publishDue(); assert.deepEqual(t.world.thumbs, ['yt1']); assert.deepEqual(t.world.paid, [true]);
});
test('a refused thumbnail never undoes the post', async () => {
  const t = proven(); t.world.thumbFault = true; await t.engine.planLong(); t.db.run("DELETE FROM videos WHERE status = 'planned' AND category != 'long'"); await t.engine.produceOne();
  t.world.advance(48); await t.engine.publishDue(); assert.equal(longs(t)[0].status, 'published'); assert.equal(t.world.channel(2).failures, 0); assert.equal(t.db.all("SELECT id FROM events WHERE message LIKE '%Verify your phone%'").length, 1);
});
test('long videos do not use up the Shorts plan or teach the Shorts learner', async () => {
  const t = proven(); await t.engine.planLong(); const before = t.engine.outcomes().length; t.db.update('videos', longs(t)[0].id, { status: 'published', outcome: 5e6, published_at: new Date(t.world.now()).toISOString() });
  assert.equal(t.engine.outcomes().length, before); assert.ok(t.engine.outcomes('all').every((o) => o.choices.category !== 'long'));
  await t.engine.findTrends(); await t.engine.plan();
  assert.equal(t.videos().filter((v) => v.channel_id === 2 && v.category === 'trends' && v.status === 'planned' && v.publish_at! < '2026-12-23').length, 2);
});

test('a long video is not made without facts, and one that failed is not planned again by itself', async () => {
  const t = proven(); t.world.noFacts = true; await t.engine.planLong(); t.db.run("DELETE FROM videos WHERE status = 'planned' AND category != 'long'"); await t.engine.produceOne();
  const v = t.videos().find((x) => x.category === 'long')!; assert.equal(v.status, 'failed'); assert.match(v.note!, /facts/); assert.equal(t.world.longs.length, 0);
  await t.engine.planLong(); assert.equal(t.videos().filter((x) => x.category === 'long').length, 1);
});

test('a long video waits for a person even on an autopilot channel, unless that is switched off', async () => {
  for (const [reviewLong, status] of [[true, 'review'], [false, 'ready']] as const) {
    const t = proven(); t.settings.save({ reviewLong }); await t.engine.planLong(); t.db.run("DELETE FROM videos WHERE status = 'planned' AND category != 'long'"); await t.engine.produceOne();
    assert.equal(longs(t)[0].status, status);
  }
});

test('simultaneous rendering and VOD jobs drain without starving analysis',async()=>{
 const t=setup(1);
 for(const name of t.engine.jobNames)if(!['produce','dig','clip_preview'].includes(name))t.db.run('INSERT INTO runs(name,enabled) VALUES(?,0)',name);
 await Promise.all([t.engine.tick(),t.engine.tick()]);
 for(const name of ['produce','dig','clip_preview']){
  const r=t.engine.schedule().find(x=>x.name===name)!;
  assert.ok(r.ended,name);assert.equal(r.error,null);
 }
});
