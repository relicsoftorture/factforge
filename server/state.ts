import { existsSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import type { CampaignRow, ChannelRow, Db, IncomeRow, MomentRow, OfferRow, SourceRow, SubmissionRow, TrendRow, VideoRow, VodRow } from './db.ts';
import type { SettingsStore } from './settings.ts';
import type { Engine } from './engine.ts';
import { armsOf, CATEGORIES, categoriesOf, clipArms, CLIP_DIMENSIONS, DIMENSIONS } from './choices.ts';
import { evidence, posterior, verdict } from './learner.ts';
import {previewRows,previewAssets} from './preview.ts';
import {preferences} from './feedback.ts';
import {radar} from './formats.ts';
import {games} from './games.ts';
import { INCOME, moves, rate } from './earning.ts';
import { MODEL_SIZE, type Ollama } from './ollama.ts';
import { VOICES, voiceFor } from './speech.ts';
import { forecast, progress } from './monetization.ts';

const DAY = 864e5;
const VIDEO_COLUMNS = 'engaged_views, avg_seconds, shares, synthetic, local_only, id, channel_id, yt_video_id, status, choices, explore, trend_id, campaign_id, category, moment_id, parent_id, offer_id, related_at, title, description, script, file IS NOT NULL has_file, publish_at, published_at, views, likes, comments, subs_gained, avg_pct, revenue, outcome, note';
type VideoView = Omit<VideoRow, 'choices' | 'file' | 'tags' | 'created_at'> & { choices: Record<string, string>; has_file: number };
export type State = ReturnType<typeof buildState>;

/** Everything the screen shows, in one answer. */
export function buildState({ db, settings, engine, local, demo, redirect, dataDir }: { db: Db; settings: SettingsStore; engine: Engine; local: Pick<Ollama, 'status'>; demo: boolean; redirect: string; dataDir: string }) {
  const now = Date.now(), date = new Date(now).toISOString().slice(0, 10), back = (n: number) => new Date(now - n * DAY).toISOString().slice(0, 10);
  const s = settings.visible();
  const rows = db.all<ChannelRow>("SELECT * FROM channels ORDER BY role = 'lab' DESC, id");
  const dailyRows = db.all<{ channel_id: number; day: string; views: number; subs: number; revenue: number }>('SELECT * FROM channel_daily WHERE day > ? ORDER BY day', back(90));

  const channels = rows.map(({ tokens, uploads_playlist: _u, categories, ...c }) => {
    const stats = { subs: c.subs, shortsViews90d: c.shorts_views_90d, watchHours365d: c.watch_hours_365d, uploads90d: c.uploads_90d, monetized: Boolean(c.monetized) };
    const daily = dailyRows.filter((d) => d.channel_id === c.id), last30 = daily.filter((d) => d.day > back(30));
    return {
      ...c, speaks: VOICES[voiceFor(c)], categories: categoriesOf({ categories }), linked: Boolean(tokens), progress: progress(stats, date), forecast: c.monetized ? null : forecast(stats, daily, date),
      views30: last30.reduce((n, d) => n + d.views, 0), revenue30: last30.reduce((n, d) => n + d.revenue, 0), subs30: last30.reduce((n, d) => n + d.subs, 0),
      spark: daily.slice(-30).map((d) => d.views),
      best: db.get<{ title: string; views: number; yt_video_id: string }>("SELECT title, views, yt_video_id FROM videos WHERE channel_id = ? AND status = 'published' ORDER BY views DESC LIMIT 1", c.id) ?? null,
    };
  });
  const daily = Array.from({ length: 90 }, (_, i) => {
    const day = back(89 - i), on = dailyRows.filter((d) => d.day === day);
    return { day, views: on.reduce((n, d) => n + d.views, 0), revenue: on.reduce((n, d) => n + d.revenue, 0) };
  });

  const videos = [
    ...db.all<VideoView>(`SELECT ${VIDEO_COLUMNS} FROM videos WHERE status IN ('planned','working','review','ready','uploading','needs_check') ORDER BY publish_at`),
    ...db.all<VideoView>(`SELECT ${VIDEO_COLUMNS} FROM videos WHERE status IN ('uploaded','exported') ORDER BY id DESC LIMIT 100`),
    ...db.all<VideoView>(`SELECT ${VIDEO_COLUMNS} FROM videos WHERE status = 'failed' ORDER BY id DESC LIMIT 20`),
    ...db.all<VideoView>(`SELECT ${VIDEO_COLUMNS} FROM videos WHERE status = 'published' ORDER BY published_at DESC LIMIT 80`),
  ].map((v) => ({ ...v, choices: JSON.parse(v.choices as unknown as string) as Record<string, string> }));

  const outcomes = engine.outcomes(), clipOutcomes = engine.outcomes('clips');
  const ranked = (from: typeof outcomes, dim: string, arms: string[]) => Object.entries(posterior(evidence(from, dim), arms)).map(([arm, b]) => ({ arm, ...b, verdict: verdict(b) })).sort((a, b) => b.mean - a.mean);
  const dimensions = Object.fromEntries(DIMENSIONS.map((dim) => [dim, ranked(outcomes, dim, armsOf(dim))]));
  const streamers = [...new Set(clipOutcomes.map((o) => o.choices.source).filter(Boolean))];
  const clipDimensions = Object.fromEntries([...(streamers.length > 1 ? [['source', streamers] as [string, string[]]] : []), ...CLIP_DIMENSIONS.map((dim) => [dim, clipArms(dim)] as [string, string[]])].map(([dim, arms]) => [dim, ranked(clipOutcomes, dim, arms)]));

  const month = new Date(now - 30 * DAY).toISOString();
  const categories = CATEGORIES.map((key) => {
    const x = db.get<{ posts: number; views: number; ads: number }>("SELECT COUNT(*) posts, COALESCE(SUM(views), 0) views, COALESCE(SUM(revenue), 0) ads FROM videos WHERE category = ? AND status = 'published' AND published_at > ?", key, month)!;
    const paid = db.get<{ p: number }>("SELECT COALESCE(SUM(s.payout), 0) p FROM submissions s JOIN videos v ON v.id = s.video_id WHERE v.category = ? AND s.status = 'paid' AND v.published_at > ?", key, month)!.p;
    return { key, ...x, paid, perThousand: x.views ? ((x.ads + paid) / x.views) * 1000 : 0 };
  });

  /* Streamers and their streams. Campaign footage appears under its campaign instead of among the streamers. */
  const sources = db.all<SourceRow & { clips: number; views: number; ads: number; paid: number }>(`SELECT s.*, COUNT(x.id) clips, COALESCE(SUM(x.views), 0) views, COALESCE(SUM(x.revenue), 0) ads, COALESCE(SUM((SELECT payout FROM submissions b WHERE b.video_id = x.id AND b.status = 'paid')), 0) paid
    FROM sources s LEFT JOIN vods v ON v.source_id = s.id LEFT JOIN moments m ON m.vod_id = v.id LEFT JOIN videos x ON x.moment_id = m.id AND x.status = 'published' WHERE s.kind != 'campaign' GROUP BY s.id ORDER BY s.active DESC, s.id`);
  const momentRows = db.all<Omit<MomentRow, 'words'> & { video: string | null; heard: number }>(`SELECT m.id, m.vod_id, m.start, m.peak, m."end", m.score, m.signals, m.note, m.title, m.status, m.created_at, m.words IS NOT NULL heard,
    COALESCE((SELECT status FROM videos x WHERE x.moment_id = m.id ORDER BY x.id DESC LIMIT 1),(SELECT 'preview: '||p.status FROM previews p WHERE p.moment_id=m.id AND p.status!='rejected' ORDER BY p.id DESC LIMIT 1)) video FROM moments m WHERE m.vod_id IN (SELECT id FROM vods ORDER BY published_at DESC LIMIT 40) ORDER BY m.start`);
  const vods = db.all<VodRow & { source: string; kind: SourceRow['kind']; allowed: number }>('SELECT v.*, s.name source, s.kind, s.allowed FROM vods v JOIN sources s ON s.id = v.source_id ORDER BY v.published_at DESC LIMIT 40')
    .map(({ file, ...v }) => ({ ...v, has_file: Boolean(file), playable: /\.(mp4|webm|m4v|mov)$/i.test(file ?? '') && existsSync(join(dataDir, file!)), moments: momentRows.filter((m) => m.vod_id === v.id).map((m) => ({ ...m, signals: JSON.parse(m.signals) as string[] })) }));
  const freeDisk = (() => { try { const f = statfsSync(dataDir); return f.bavail * f.bsize; } catch { return null; } })();

  const trends = db.all<TrendRow & { source:string|null; score:number|null; traffic:number|null; regions:number|null; videos: number; views: number; revenue: number | null; best: number | null }>(`SELECT t.*, (SELECT source FROM research WHERE trend=t.id) source, (SELECT score FROM research WHERE trend=t.id) score, (SELECT traffic FROM research WHERE trend=t.id) traffic, (SELECT regions FROM research WHERE trend=t.id) regions, COUNT(v.id) videos, COALESCE(SUM(v.views), 0) views, SUM(v.revenue) revenue, MAX(v.views) best
    FROM trends t LEFT JOIN videos v ON v.trend_id = t.id AND v.status = 'published' GROUP BY t.id ORDER BY t.last_seen DESC, t.views_per_hour DESC LIMIT 120`)
    .map((t) => ({ ...t, examples: JSON.parse(t.examples) as string[], live: now - Date.parse(t.last_seen) < 4 * DAY }));

  const submissions = db.all<SubmissionRow & { campaign: string; url: string | null; title: string; yt_video_id: string; views: number; rate: number | null; min_views: number; max_payout: number | null; channel_id: number }>(`SELECT s.*, c.name campaign, c.url, c.rate_per_1k rate, c.min_views, c.max_payout, v.title, v.yt_video_id, v.views, v.channel_id
    FROM submissions s JOIN campaigns c ON c.id = s.campaign_id JOIN videos v ON v.id = s.video_id ORDER BY s.id DESC LIMIT 100`)
    .map((x) => ({ ...x, expected: x.views >= x.min_views ? Math.min(x.max_payout ?? Infinity, (x.views / 1000) * (x.rate ?? 0)) : 0 }));
  const campaigns = db.all<CampaignRow & { clips: number; paid: number }>(`SELECT c.*, (SELECT COUNT(*) FROM videos v WHERE v.campaign_id = c.id AND v.status = 'published') clips,
    (SELECT COALESCE(SUM(payout), 0) FROM submissions s WHERE s.campaign_id = c.id AND s.status = 'paid') paid FROM campaigns c ORDER BY c.id DESC LIMIT 200`)
    .map((c) => ({ ...c, reasons: JSON.parse(c.reasons) as string[], platforms: JSON.parse(c.platforms) as string[] }));

  /* Money */
  const paidFor = (where: string) => db.get<{ views: number; money: number }>(`SELECT COALESCE(SUM(views), 0) views, COALESCE(SUM(revenue), 0) money FROM videos WHERE status = 'published' AND revenue > 0 AND ${where}`)!;
  const shorts = paidFor("category NOT IN ('long','other')"), long = paidFor("category = 'long'");
  const camp = db.get<{ views: number; money: number }>("SELECT COALESCE(SUM(v.views), 0) views, COALESCE(SUM(s.payout), 0) money FROM submissions s JOIN videos v ON v.id = s.video_id WHERE s.status = 'paid'")!;
  const offers = db.all<OfferRow & { videos: number; views: number; earned: number }>(`SELECT o.*, (SELECT COUNT(*) FROM videos v WHERE v.offer_id = o.id AND v.status = 'published') videos, (SELECT COALESCE(SUM(views), 0) FROM videos v WHERE v.offer_id = o.id AND v.status = 'published') views,
    (SELECT COALESCE(SUM(amount), 0) FROM income i WHERE i.offer_id = o.id) earned FROM offers o ORDER BY o.active DESC, o.id DESC`);
  const income = db.all<IncomeRow>('SELECT * FROM income ORDER BY day DESC, id DESC LIMIT 100');
  const bySource = db.all<{ source: keyof typeof INCOME; total: number; last30: number }>('SELECT source, SUM(amount) total, SUM(CASE WHEN day > ? THEN amount ELSE 0 END) last30 FROM income GROUP BY source', back(30));
  const links = offers.reduce((n, o) => ({ views: n.views + o.views, money: n.money + o.earned }), { views: 0, money: 0 }), bestRate = Math.max(0, ...campaigns.filter((c) => c.status === 'accepted').map((c) => c.rate_per_1k ?? 0));
  const longShorts = db.all<{ id: number; channel_id: number; title: string; yt_video_id: string; short: string; short_id: string; related_at: string | null }>(`SELECT v.id, v.channel_id, v.title, v.yt_video_id, p.title short, p.yt_video_id short_id, v.related_at FROM videos v JOIN videos p ON p.id = v.parent_id
    WHERE v.category = 'long' AND v.status = 'published' AND p.yt_video_id IS NOT NULL ORDER BY v.published_at DESC LIMIT 20`);
  const unlinkedLong = longShorts.filter((x) => !x.related_at);
  const money = {
    pay: [
      { key: 'shorts', name: 'Shorts ads', ...rate(shorts.money, shorts.views, s.rpm) }, { key: 'long', name: 'Long video ads', ...rate(long.money, long.views, s.longRpm) },
      ...(camp.money || bestRate ? [{ key: 'campaigns', name: 'Campaigns', ...rate(camp.money, camp.views, bestRate) }] : []), ...(links.money ? [{ key: 'links', name: 'Affiliate links', ...rate(links.money, links.views, 0) }] : []),
    ].filter((x) => x.value > 0),
    moves: moves({
      date, channels: channels.map((c) => ({ name: c.name, linked: c.linked, role: c.role, stage: c.progress.stage, categories: c.categories, subs: c.subs })), runningCampaigns: campaigns.filter((c) => c.status === 'accepted' && c.joined).length,
      waitingCampaigns: campaigns.filter((c) => c.status === 'accepted' && !c.joined).length, offers: offers.filter((o) => o.active).length, longBlocked: demo ? null : engine.longBlocked(), longViews: long.views, unlinkedLong: unlinkedLong.length, done: s.doneMoves,
    }),
    offers, income, bySource, longShorts,
  };

  const todos: { kind: string; id: number; text: string; due: string | null; go: string }[] = [
    ...channels.filter((c) => c.problem).map((c) => ({ kind: 'problem', id: c.id, text: `${c.name}: ${c.problem}`, due: null, go: 'channels' })),
    ...submissions.filter((x) => x.status === 'due').map((x) => ({ kind: 'submit', id: x.id, text: `Submit "${x.title}" to ${x.campaign}`, due: x.due_at, go: 'campaigns' })),
    ...campaigns.filter((c) => c.status === 'needs_you').map((c) => ({ kind: 'decide', id: c.id, text: `Decide on ${c.name}`, due: null, go: 'campaigns' })),
    ...campaigns.filter((c) => c.status === 'accepted' && !c.joined).map((c) => ({ kind: 'join', id: c.id, text: `Join ${c.name}`, due: null, go: 'campaigns' })),
    ...campaigns.filter((c) => c.status === 'accepted' && c.joined && !c.asset).map((c) => ({ kind: 'footage', id: c.id, text: `Add footage for ${c.name}`, due: null, go: 'campaigns' })),
    ...sources.filter((x) => x.problem).map((x) => ({ kind: 'problem', id: x.id, text: `${x.name}: ${x.problem}`, due: null, go: 'clips' })),
    ...sources.filter((x) => x.allowed && x.active).flatMap((x) => vods.filter((v) => v.source_id === x.id && !v.has_file && !v.dug_at && v.moments.length && now - Date.parse(v.published_at) < 7 * DAY).slice(0, 1)).map((v) => ({ kind: 'recording', id: v.id, text: `Add the recording of ${v.source}'s "${v.title}"`, due: null, go: 'clips' })),
    ...unlinkedLong.map((x) => ({ kind: 'relate', id: x.id, text: `Point the Short "${x.short}" at "${x.title}"`, due: null, go: 'money' })),
    ...(freeDisk !== null && freeDisk < 5e9 && !demo ? [{ kind: 'disk', id: 0, text: 'Less than 5 GB of disk space is left. Delete recordings you have finished with', due: null, go: 'clips' }] : []),
    ...videos.filter((v) => v.status === 'review').map((v) => ({ kind: 'review', id: v.id, text: `Review "${v.title}"`, due: v.publish_at, go: 'queue' })),
  ];

  const sum = (from: number, to: number) => daily.slice(from, to).reduce((n, d) => ({ views: n.views + d.views, revenue: n.revenue + d.revenue }), { views: 0, revenue: 0 });
  return {
    now: new Date(now).toISOString(), demo, redirect, settings: s, channels, daily, videos, trends, previews:previewRows(db), previewAssets:previewAssets(db), radar:radar(db,now), games:games(db,now), campaigns, submissions, todos, categories, sources, vods, looseFiles: engine.vods.looseFiles(), recordingsFolder: engine.vods.folderPath, freeDisk,
    learning: { editorial:preferences(db), dimensions, samples: outcomes.length, playbook: s.playbook, clips: { dimensions: clipDimensions, samples: clipOutcomes.length } },
    totals: {
      ads: rows.reduce((n, c) => n + c.revenue_total, 0), last30: sum(60, 90), prior30: sum(30, 60),
      other: bySource.reduce((n, x) => n + x.total, 0), other30: bySource.reduce((n, x) => n + x.last30, 0),
      paid: submissions.filter((x) => x.status === 'paid').reduce((n, x) => n + x.payout, 0),
      pending: submissions.filter((x) => x.status === 'submitted' || x.status === 'due').reduce((n, x) => n + x.expected, 0),
    },
    money, local: { ...local.status(), voice: engine.voiced(), size: MODEL_SIZE[local.status().model] ?? null },
    today: { claude: engine.used('claude'), uploads: engine.used('uploads'), searches: engine.used('searches'), heard: engine.used('heard') },
    automations: engine.schedule(), running: [...engine.running],
    events: db.all<{ id: number; at: string; level: string; channel_id: number | null; message: string }>('SELECT * FROM events ORDER BY at DESC, id DESC LIMIT 60'),
  };
}
