import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Db, VideoRow } from './db.ts';
import type { SettingsStore } from './settings.ts';
import { armsOf, clipArms, CLIP_DIMENSIONS, DIMENSIONS } from './choices.ts';
import { channelPosterior, choose, evidence, gaussian, lifts, mulberry32, type Outcome } from './learner.ts';
import { dueAt } from './campaigns.ts';
import { renderShort } from './render.ts';

/** Invented numbers. A hidden set of effects drives views, and the real learner has to discover them. */
const TRUTH: Record<string, number> = {
  'Explainer': 0.05, 'Myth vs fact': 0.3, 'Countdown': -0.1, 'Mini story': 0.18, 'Comparison': 0, 'How-to': -0.28,
  'Question': 0, 'Bold claim': 0.12, 'Surprising number': 0.42, 'Common mistake': 0.05, 'Mid-action': -0.3,
  '15 seconds': -0.12, '30 seconds': 0.2, '45 seconds': -0.05, 'Morning': -0.15, 'Midday': 0, 'Evening': 0.2, 'Late': 0.02,
  'Whole picture': -0.12, 'Zoomed in': 0.2, 'Straight in': 0.18, 'With build-up': -0.14, 'Quote': 0.22, 'Plain': -0.08, 'Moss Kettering': 0.16, 'Juno Vale': -0.06,
};
const CHANNELS = [
  { name: 'Test Pattern', handle: '@testpattern', role: 'lab', niche: 'curiosities', persona: 'Quick, playful, tries anything once', base: 2_600, subs: 412, day: 3 },
  { name: 'Cold Open Science', handle: '@coldopenscience', role: 'growth', niche: 'everyday science', persona: 'Dry lab tech who loves a clean demo', base: 62_000, subs: 8_940, day: 2 },
  { name: 'Mapped Out', handle: '@mappedout', role: 'growth', niche: 'geography', persona: 'Calm cartographer with odd border stories', base: 27_000, subs: 2_310, day: 2 },
  { name: 'Shop Floor', handle: '@shopfloor', role: 'growth', niche: 'how things are made', persona: 'Factory veteran, short sentences', base: 12_500, subs: 1_180, day: 2 },
  { name: 'Night Kitchen', handle: '@nightkitchen', role: 'growth', niche: 'food history', persona: 'Line cook telling stories after close', base: 5_800, subs: 655, day: 2 },
  { name: 'Side Quest Clips', handle: '@sidequestclips', role: 'growth', niche: '', persona: 'Excited friend showing you the best bit', base: 9_400, subs: 1_720, day: 2 },
] as const;
const TOPICS: Record<string, string[]> = {
  'curiosities': ['Elevator buttons', 'Vending machine colours', 'Why coins have ridges'],
  'everyday science': ['Phones in the cold', 'Static shocks', 'Ice that sinks', 'Why bread goes stale', 'Microwave dead spots'],
  'geography': ['Towns split by borders', 'Rivers that flow backwards', 'Islands that vanished', 'Desert snow', 'Shortest flights'],
  'how things are made': ['Marble factories', 'Zip teeth', 'Pencil leads', 'Glass bottles', 'Chain links'],
  'food history': ['Why pepper won', 'Ketchup as sauce', 'Banned butter', 'First sandwiches', 'Salt taxes'],
};
const CONNECTED = [['trends'], ['trends', 'long'], ['trends', 'long', 'campaigns'], ['trends', 'long', 'campaigns'], ['trends'], ['clips', 'campaigns']];
/** Invented streamers. The third is followed without permission, so nothing is cut from them. */
const STREAMERS = [
  { kind: 'youtube', name: 'Moss Kettering', url: 'https://www.youtube.com/@demo-moss', allowed: 1, note: 'Clipping rules on their Discord, 3 November' },
  { kind: 'twitch', name: 'Juno Vale', url: 'https://www.twitch.tv/demo-juno', allowed: 1, note: 'Email from their manager, 19 November' },
  { kind: 'youtube', name: 'Big Ferret Games', url: 'https://www.youtube.com/@demo-ferret', allowed: 0, note: '' },
] as const;
const STREAMS = ['One more try, all night', 'Building a boat with no plan', 'Chat picks every meal', 'Speedrun practice, then cooking', 'We found the worst arcade in town', 'Finishing the haunted one'];
const MOMENTS = ['The chair gives up mid-sentence', 'Beats the boss with one hit left', 'Reads the note out loud, regrets it', 'The boat actually floats', 'Calls home to settle an argument', 'Chat is right for the first time', 'The soup situation gets worse', 'Finds the secret door by accident', 'Loses to a ten-year-old', 'The cat ends the run', 'Explains the plan, forgets the plan', 'Wins, then falls off the stage'];
const ANGLES = ['Most videos show the effect. Almost nobody explains the reason.', 'Viewers argue in the comments, so settle it with one clear test.', 'Everyone covers the famous case. The odd exception is untouched.', 'People watch for the reveal. Start there and work backwards.', 'Old footage keeps resurfacing with the story left out.'];
const HOUR = 36e5, DAY = 24 * HOUR, DAYS = 100;

export function seedDemo(db: Db, settings: SettingsStore, now: number): void {
  if (db.get('SELECT id FROM offers LIMIT 1')) return;
  // A demo from an earlier version has no offers. Its data was invented too, so start again.
  for (const t of ['income', 'offers', 'submissions', 'videos', 'moments', 'marks', 'vods', 'sources', 'campaigns', 'trends', 'channel_daily', 'events', 'usage', 'channels']) db.run(`DELETE FROM ${t}`);
  const rng = mulberry32(2026), iso = (t: number) => new Date(t).toISOString(), midnight = new Date(now).setUTCHours(0, 0, 0, 0);
  db.transaction(() => {
    const topicIds = new Map<string, number[]>();
    CHANNELS.forEach((c, i) => {
      db.insert('channels', { name: c.name, handle: c.handle, yt_id: `demo${i}`, role: c.role, niche: c.niche, persona: c.persona, categories: JSON.stringify(CONNECTED[i]), color: i, per_day: c.day, tokens: 'demo', mode: i === 4 ? 'review' : 'autopilot', last_sync: iso(now - 40 * 60_000), created_at: iso(now - DAYS * DAY) });
      topicIds.set(c.niche, (TOPICS[c.niche] ?? []).map((topic, k) => db.insert('trends', {
        topic, angle: ANGLES[k], niche: c.niche, views_per_hour: Math.round(300 + rng() * 9000), samples: 3 + Math.floor(rng() * 9),
        examples: JSON.stringify([`${topic} explained`, `Nobody talks about this: ${topic.toLowerCase()}`]), status: k === 0 ? 'proven' : k === 4 ? 'flopped' : 'new', first_seen: iso(now - (2 + k) * DAY), last_seen: iso(now - (k > 3 ? 6 : 0) * DAY - 2 * HOUR),
      })));
    });

    // Streams from the last 14 weeks, each with moments spread along it. The newest ones are still waiting for something.
    const free: { id: number; streamer: string; at: number; title: string }[] = [];
    STREAMERS.forEach((x, k) => {
      const src = db.insert('sources', { ...x, ext_id: `demo-${k}`, playlist: 'demo', active: 1, created_at: iso(now - DAYS * DAY) });
      for (let w = 0; w < (x.allowed ? 26 : 2); w++) {
        const at = now - (0.4 + w * 3.9 + k * 1.3) * DAY, seconds = Math.round((3.5 + rng() * 6) * 3600), waiting = !x.allowed || (w === 0 && k === 0), title = `${STREAMS[(w * 2 + k) % 6]}${w > 2 ? `, part ${w}` : ''}`;
        const vod = db.insert('vods', { source_id: src, ext_id: `demo${k}x${w}`, title, url: x.url, seconds, published_at: iso(at), file: waiting ? null : `vods/demo-${k}-${w}.mkv`, scouted_at: iso(at + HOUR), dug_at: waiting ? null : iso(at + 3 * HOUR), asked: 1, created_at: iso(at) });
        for (let i = 0; i < 9; i++) {
          const start = Math.round(((i + 0.2 + rng() * 0.6) / 9) * (seconds - 120)), length = 18 + Math.round(rng() * 30), skipped = !waiting && i % 3 === 2, seen = x.kind === 'twitch' ? 'clips' : 'comments', signals = waiting ? [seen] : [[seen, 'loud'], [seen], ['loud']][Math.floor(rng() * 3)]; // sound needs the recording
          const name = MOMENTS[(i + w * 5 + k * 3) % 12];
          const id = db.insert('moments', { vod_id: vod, start, peak: start + length * 0.6, end: start + length, score: 2 + rng() * 8, signals: JSON.stringify(signals), title: waiting ? '' : name, note: waiting ? name : skipped ? 'Needs too much background to work alone' : 'Clear setup and an instant payoff', status: waiting ? 'found' : skipped ? 'skipped' : 'picked', created_at: iso(at + 3 * HOUR) });
          if (!waiting && !skipped) free.push({ id, streamer: x.name, at: at + 4 * HOUR, title: name });
        }
      }
    });
    const campaign = db.insert('campaigns', { source: 'Pasted', name: 'The Founder Hour podcast clips', url: 'https://whop.com/', rate_per_1k: 2.5, min_views: 5000, max_payout: 300, budget_left: 4200, platforms: '["youtube","tiktok"]', requirements: 'Clip any episode. Tag the show in the description.', status: 'accepted', joined: 1, asset: 'episode-41.mp4', reasons: '["Meets all your rules"]', created_at: iso(now - DAYS * DAY) });
    let episode = 1;
    const takeMoment = (at: number) => { const near = free.filter((m) => m.at < at && at - m.at < 9 * DAY), pick = near[Math.floor(rng() * near.length)]; if (pick) free.splice(free.indexOf(pick), 1); return pick ?? null; };

    const subRate = [0.00011, 0.0001, 0.00006, 0.00006, 0.00007, 0.00009];
    const seen: Outcome[] = [], perDay = new Map<string, { views: number; subs: number; revenue: number }>();
    for (let d = DAYS; d >= 0; d--) {
      const known = lifts(seen.filter((o) => o.at < midnight - (d + 3) * DAY).slice(-420)), obs = Object.fromEntries(DIMENSIONS.map((dim) => [dim, evidence(known, dim)]));
      CHANNELS.forEach((c, i) => {
        const id = i + 1;
        for (let k = 0; k < c.day; k++) {
          const at = midnight - d * DAY + (8 + k * 5) * HOUR + rng() * HOUR;
          if (at > now) continue;
          const paid = (i === 5 && k === 1 && d % 2 === 0) || ((i === 2 || i === 3) && k === 1 && d % 5 === 0);
          const moment = i === 5 && !paid ? takeMoment(at) : null;
          if (i === 5 && !paid && !moment) continue;
          if (paid || moment) {
            const clip: Record<string, string> = Object.fromEntries(CLIP_DIMENSIONS.map((dim) => { const arms = clipArms(dim); return [dim, arms[Math.floor(rng() * arms.length)]]; }));
            if (moment) clip.source = moment.streamer; else delete clip.lead;
            const lift = Object.values(clip).reduce((n, a) => n + (TRUTH[a] ?? 0), 0), age = (now - at) / DAY, total = Math.round(c.base * (0.35 + 0.65 * ((DAYS - d) / DAYS)) * 10 ** (lift + gaussian(rng) * 0.32)), views = Math.round(total * (1 - Math.exp(-age / 1.2)));
            const video = db.insert('videos', { channel_id: id, yt_video_id: `demo-${id}-${d}-${k}`, status: 'published', category: paid ? 'campaigns' : 'clips', campaign_id: paid ? campaign : null, moment_id: moment?.id ?? null, choices: JSON.stringify(clip), title: paid ? `Founder Hour: clip ${episode++}` : moment!.title, description: paid ? '#ad' : '', published_at: iso(at), views, likes: Math.round(views * 0.05), comments: Math.round(views * 0.003), subs_gained: Math.round(views * subRate[i]), avg_pct: 66 + lift * 18 + gaussian(rng) * 6, outcome: age >= 3 ? views : null, created_at: iso(at) });
            if (paid) db.insert('submissions', { campaign_id: campaign, video_id: video, status: d < 1 ? 'due' : d < 9 ? 'submitted' : views < 5000 ? 'rejected' : 'paid', due_at: d < 1 ? iso(now + 0.35 * HOUR) : dueAt(iso(at), 30), payout: d < 9 || views < 5000 ? 0 : Math.min(300, Math.round((views / 1000) * 250) / 100) });
            for (let x = 0; x < 6 && x <= d; x++) {
              const share = Math.exp(-x / 1.2) - Math.exp(-(x + 1) / 1.2), key = `${id}|${iso(midnight - (d - x) * DAY).slice(0, 10)}`, t = perDay.get(key) ?? { views: 0, subs: 0, revenue: 0 };
              t.views += total * share; t.subs += total * share * subRate[i]; perDay.set(key, t);
            }
            continue;
          }
          let explore = false;
          const choices = Object.fromEntries(DIMENSIONS.map((dim) => {
            const pick = choose(channelPosterior(obs[dim], id, armsOf(dim)), { role: c.role, rng });
            explore ||= pick.explore; return [dim, pick.arm];
          }));
          const effect = Object.values(choices).reduce((n, a) => n + TRUTH[a], 0), growth = 0.35 + 0.65 * ((DAYS - d) / DAYS);
          const total = Math.round(c.base * growth * 10 ** (effect + gaussian(rng) * 0.32)), age = (now - at) / DAY;
          const views = Math.round(total * (1 - Math.exp(-age / 1.2))), pool = topicIds.get(c.role === 'lab' ? CHANNELS[Math.floor(rng() * 5)].niche : c.niche)!, trend = pool[Math.floor(rng() * Math.min(4, pool.length))];
          const topic = db.get<{ topic: string }>('SELECT topic FROM trends WHERE id = ?', trend)!.topic, revenue = i === 1 && d < 55 ? (views / 1000) * 0.058 : null;
          const mature = age >= 3;
          db.insert('videos', {
            channel_id: id, yt_video_id: `demo-${id}-${d}-${k}`, status: 'published', choices: JSON.stringify(choices), explore: explore ? 1 : 0, trend_id: d <= 9 ? trend : null,
            title: `${topic}: ${choices.format === 'Myth vs fact' ? 'what everyone gets wrong' : choices.hook === 'Surprising number' ? 'the number that explains it' : choices.format === 'Mini story' ? 'how it started' : 'the short version'}`,
            published_at: iso(at), views, likes: Math.round(views * 0.04), comments: Math.round(views * 0.002), subs_gained: Math.round(views * subRate[i]), avg_pct: 62 + effect * 18 + gaussian(rng) * 6, revenue, outcome: mature ? views : null, created_at: iso(at),
          });
          if (mature) seen.push({ channelId: id, at, value: views, choices });
          for (let x = 0; x < 6 && x <= d; x++) {
            const share = Math.exp(-x / 1.2) - Math.exp(-(x + 1) / 1.2), key = `${id}|${iso(midnight - (d - x) * DAY).slice(0, 10)}`, t = perDay.get(key) ?? { views: 0, subs: 0, revenue: 0 };
            t.views += total * share; t.subs += total * share * subRate[i]; if (i === 1 && d - x < 55) t.revenue += (total * share / 1000) * 0.058; perDay.set(key, t);
          }
        }
      });
    }
    // One long video a week, each following a Short on the same topic.
    const offers = [
      db.insert('offers', { name: 'Pocket thermometer', url: 'https://example.com/thermometer?tag=demo', pitch: 'See it for yourself with a pocket thermometer', niche: CHANNELS[1].niche, created_at: iso(now - 60 * DAY) }),
      db.insert('offers', { name: 'Wall map of odd borders', url: 'https://example.com/map?tag=demo', pitch: 'A map of the borders in this video', niche: CHANNELS[2].niche, created_at: iso(now - 40 * DAY) }),
      db.insert('offers', { name: 'Free month of audiobooks', url: 'https://example.com/listen?tag=demo', pitch: '', niche: '', created_at: iso(now - 50 * DAY) }),
    ], longViews = new Map<number, number>();
    [2, 3, 4].forEach((id, k) => topicIds.get(CHANNELS[id - 1].niche)!.forEach((trend, w) => {
      const at = midnight - (4 + k + w * 7) * DAY + 18 * HOUR, age = (now - at) / DAY, views = Math.round(CHANNELS[id - 1].base * (0.1 + rng() * 0.25) * (1 - Math.exp(-age / 6))), topic = TOPICS[CHANNELS[id - 1].niche][w];
      const parent = db.get<{ id: number }>("SELECT id FROM videos WHERE channel_id = ? AND category = 'trends' AND published_at < ? AND title LIKE ? ORDER BY views DESC LIMIT 1", id, iso(at - 3 * DAY), `${topic}%`);
      if (!parent) return;
      const revenue = id === 2 ? Math.round(views * 0.31) / 100 : null, key = `${id}|${iso(at).slice(0, 10)}`, t = perDay.get(key) ?? { views: 0, subs: 0, revenue: 0 };
      db.insert('videos', { channel_id: id, yt_video_id: `demo-long-${id}-${w}`, status: 'published', category: 'long', trend_id: trend, parent_id: parent.id, offer_id: id === 4 ? offers[2] : offers[k], related_at: w || id === 4 ? iso(at + DAY) : null, title: `${topic}: the full story`, publish_at: iso(at), published_at: iso(at), views, likes: Math.round(views * 0.04), subs_gained: Math.round(views * 0.004), avg_pct: 38 + rng() * 14, revenue, outcome: views, created_at: iso(at) });
      t.views += views; t.revenue += revenue ?? 0; perDay.set(key, t); longViews.set(id, (longViews.get(id) ?? 0) + views);
    }));
    for (const [d, source, amount, offer, channel, note] of [[3, 'affiliate', 41.8, 0, 2, ''], [12, 'affiliate', 18.25, 2, null, ''], [16, 'fans', 9, null, 2, 'Super Thanks'], [33, 'affiliate', 27.4, 0, 2, '']] as const)
      db.insert('income', { day: iso(now - d * DAY).slice(0, 10), source, amount, offer_id: offer === null ? null : offers[offer], channel_id: channel, note, created_at: iso(now - d * DAY) });

    for (const [key, t] of perDay) { const [id, day] = key.split('|'); db.insert('channel_daily', { channel_id: Number(id), day, views: Math.round(t.views), subs: Math.round(t.subs), revenue: Math.round(t.revenue * 100) / 100 }); }
    CHANNELS.forEach((c, i) => {
      const id = i + 1, sum = db.get<{ v: number; r: number; s: number }>('SELECT SUM(views) v, SUM(revenue) r, SUM(subs) s FROM channel_daily WHERE channel_id = ? AND day > ?', id, iso(now - 90 * DAY).slice(0, 10))!;
      db.update('channels', id, { subs: c.subs, total_views: Math.round(sum.v * 1.1), shorts_views_90d: sum.v - (longViews.get(id) ?? 0), watch_hours_365d: Math.round((longViews.get(id) ?? 0) * 0.065), uploads_90d: c.day * 90, revenue_total: sum.r, monetized: i === 1 ? 1 : 0, monetized_at: i === 1 ? iso(now - 55 * DAY) : null });
    });

    const later = (h: number) => iso(now + h * HOUR);
    const queue: [number, string, number, string, string][] = [
      [5, 'review', 3, 'Ketchup as sauce: it started without tomatoes', 'Ketchup had no tomatoes for most of its life. It began as a salty fish sauce. Sailors carried it home, and cooks kept changing the recipe.'],
      [5, 'review', 9, 'Why pepper won: the number that explains it', 'One spice outsold nearly all the others combined. It dried hard, travelled well, and never spoiled on a long voyage.'],
      [2, 'ready', 1.4, 'Static shocks: what everyone gets wrong', 'The shock is not from the door handle. You carried it there. Dry air lets charge build up on you with every step.'],
      [3, 'ready', 4, 'Shortest flights: the number that explains it', ''], [4, 'working', 6, 'Zip teeth', ''], [1, 'planned', 8, 'Vending machine colours', ''], [6, 'planned', 11, 'The cat ends the run', ''], [2, 'planned', 14, 'Ice that sinks', ''],
    ];
    for (const [ch, status, h, title, script] of queue) {
      const clip = ch === 6 ? free.pop()! : null, choices = clip ? { framing: 'Zoomed in', lead: 'Straight in', headline: 'Quote', slot: 'Evening', source: clip.streamer } : Object.fromEntries(DIMENSIONS.map((dim) => [dim, armsOf(dim)[Math.floor(rng() * armsOf(dim).length)]]));
      db.insert('videos', { channel_id: ch, status, title: clip?.title ?? title, category: clip ? 'clips' : 'trends', moment_id: clip?.id ?? null, script, description: script ? 'The short version of a long story. #history #shorts' : '', choices: JSON.stringify(choices), explore: ch === 1 ? 1 : 0, publish_at: later(h), trend_id: clip ? null : topicIds.get(CHANNELS[ch - 1].niche)![1], created_at: iso(now - HOUR) });
    }
    db.insert('videos', { channel_id: 4, status: 'failed', title: 'Pencil leads', note: 'Script stayed too close to video 812 (41% shared), so it was blocked.', choices: '{}', publish_at: later(-5), created_at: iso(now - 9 * HOUR) });

    const camp = (name: string, rate: number | null, status: string, joined: number, reasons: string[], extra: Record<string, string | number | null> = {}) => db.insert('campaigns', { source: 'Pasted', name, url: 'https://whop.com/', rate_per_1k: rate, min_views: 5000, max_payout: 300, budget_left: 4200, platforms: '["youtube","tiktok"]', requirements: 'Clip any episode. Tag the show in the description.', status, joined, reasons: JSON.stringify(reasons), created_at: iso(now - 2 * DAY), ...extra });
    const ok = ['Meets all your rules'];
    camp('Deep Focus app launch', 3, 'accepted', 0, ok); camp('Trail Runners documentary', 1.8, 'accepted', 1, ok);
    camp('Studio sessions, season 2', null, 'needs_you', 0, ['No pay rate found']); camp('Lucky Reels casino', 4, 'rejected', 0, ['Mentions a blocked word: casino']);
    const say = (h: number, level: 'info' | 'good' | 'warn' | 'bad', ch: number | null, m: string) => db.log(level, m, ch, iso(now - h * HOUR));
    say(0.2, 'warn', 6, 'Submit your clip to The Founder Hour podcast clips.'); say(0.7, 'good', 6, 'Posted: a Founder Hour clip'); say(0.9, 'info', null, 'New stream from Moss Kettering: 9 key moments found. Add the recording to start clipping.'); say(4, 'good', null, 'Listened to "We found the worst arcade in town" and kept 6 moments.'); say(1.1, 'info', 5, 'Ready for your review: Ketchup as sauce: it started without tomatoes');
    say(2.4, 'good', 1, 'The lab proved "Phones in the cold": 2.3x its normal views.'); say(3, 'info', null, 'Learned from 13 finished videos.'); say(5, 'good', 2, 'Posted: Phones in the cold: the number that explains it');
    say(9, 'warn', 4, 'Could not make a video: Script stayed too close to video 812 (41% shared), so it was blocked.'); say(20, 'info', 1, '"Salt taxes" flopped in the lab. Growth channels will skip it.'); say(26, 'good', null, 'Rewrote the playbook from the latest results.');
    settings.save({ autopilot: true, doneMoves: ['dub'], playbook: ['Put the number in the first three words, then say what it counts.', 'Name the wrong belief before correcting it. Corrections without the myth lose viewers early.', 'Close on the reason, never on a recap.', 'Keep one object on screen per idea.'] });
    db.run('INSERT OR REPLACE INTO usage VALUES (?,?,?), (?,?,?), (?,?,?)', iso(now).slice(0, 10), 'claude', 0.84, iso(now).slice(0, 10), 'uploads', 9, iso(now).slice(0, 10), 'searches', 12);
  });
}

/** Real previews for the videos waiting for review. */
export async function renderSamples(db: Db, dataDir: string): Promise<void> {
  const dir = join(dataDir, 'videos'); mkdirSync(dir, { recursive: true });
  for (const v of db.all<VideoRow>("SELECT * FROM videos WHERE status IN ('review','ready') AND script != '' AND category != 'long' AND file IS NULL")) {
    const file = join(dir, `${v.id}.mp4`), beats = v.script.split(/(?<=\.)\s+/).map((line) => ({ line, footage: null, audio: null }));
    try { await renderShort({ beats, style: v.channel_id - 1, out: file, workDir: join(dataDir, 'work') }); db.update('videos', v.id, { file }); }
    catch (e) { console.warn(`Demo preview skipped: ${(e as Error).message}`); return; }
  }
}
