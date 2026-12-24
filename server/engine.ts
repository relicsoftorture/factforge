import { readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { CampaignRow, ChannelRow, Db, OfferRow, SubmissionRow, TrendRow, VideoRow } from './db.ts';
import { usesClaude, type SettingsStore } from './settings.ts';
import { NotReady, type Ollama } from './ollama.ts';
import type { Fact } from './facts.ts';
import { voiceFor } from './speech.ts';
import type { Writer } from './writer.ts';
import type { Media } from './media.ts';
import { YouTubeError, type Session } from './youtube.ts';
import { armsOf, categoriesOf, CHOICES, clipArms, CLIP_DIMENSIONS, DIMENSIONS, type Category } from './choices.ts';
import { createVods, type PickedMoment } from './vods.ts';
import type { Finder } from './finder.ts';
import type { Word } from './moments.ts';
import { channelPosterior, choose, evidence, lifts, videoValue, type Outcome } from './learner.ts';
import { tooSimilar } from './similarity.ts';
import { dueAt, evaluate, parseCampaigns } from './campaigns.ts';

import {observe} from './feedback.ts';
import {scanFormats,nextRadarQuery} from './formats.ts';
import {refreshGames,gamingNiche} from './games.ts';
import {quality,editor,discover,digest,fitsNiche} from './studio.ts';
export interface EngineDeps {
  studio?:ReturnType<typeof editor>;
  previewClip?:()=>Promise<void>;
  db: Db; settings: SettingsStore; dataDir: string; now: () => number; rng: () => number;
  session: (c: ChannelRow) => Pick<Session, 'channel' | 'totals' | 'daily' | 'videoReports' | 'uploads' | 'stats' | 'searchShorts' | 'upload' | 'thumbnail'>;
  writer: Writer; local: Pick<Ollama, 'check' | 'status'>; facts: (names: string[], deep?: boolean) => Promise<Fact[]>; media: Media; finder: Finder; notify: (message: string) => Promise<void>;
}
export type Engine = ReturnType<typeof createEngine>;

const HOUR = 36e5, DAY = 24 * HOUR;
const MATURE_HOURS = 72, MIN_GAP_HOURS = 2, TREND_LIFE_DAYS = 4, CLIP_SECONDS = 28;
const WINNER = Math.log10(1.5), LONG_MIN_WORDS = 700; // 1.5x a channel's normal views earns a long video
const UPLOADS_PER_DAY = 95, SEARCHES_PER_DAY = 90; // Google allows 100 of each per project
const PENDING = "('planned','working','review','ready','uploading','needs_check')";

export function createEngine(d: EngineDeps) {
  const { db, settings } = d;
  const iso = (t = d.now()) => new Date(t).toISOString();
  const today = () => iso().slice(0, 10);
  const log = (level: 'info' | 'good' | 'warn' | 'bad', message: string, channel: number | null = null) => db.log(level, message, channel, iso());
  const alert = async (message: string, channel: number | null = null) => { log('warn', message, channel); await d.notify(message).catch(() => log('warn', 'Could not send a notification. Check the address in Settings.')); };

  const used = (kind: string) => db.get<{ amount: number }>('SELECT amount FROM usage WHERE day = ? AND kind = ?', today(), kind)?.amount ?? 0;
  const count = (kind: string, n: number) => { db.run('INSERT INTO usage VALUES (?,?,?) ON CONFLICT(day, kind) DO UPDATE SET amount = amount + excluded.amount', today(), kind, n); };
  const spend = (usd: number) => count('claude', usd);
  const heard = (seconds: number) => count('heard', seconds);
  const canWrite = () => { const s = settings.get(); return usesClaude(s) ? used('claude') < s.claudeDailyBudget : d.local.status().ready; };
  /** Something on this computer is not running. Say so once, not every minute. */
  let waitingFor = '';
  const wait = (e: NotReady) => { if (waitingFor !== e.message) log('warn', `Waiting: ${e.message}`); waitingFor = e.message; };

  const vods = createVods({ db, dataDir: d.dataDir, now: d.now, rng: d.rng, finder: d.finder, media: d.media, writer: d.writer, canWrite, log: (level, message) => log(level, message), alert: (m) => alert(m) });

  const linked = () => db.all<ChannelRow>('SELECT * FROM channels WHERE tokens IS NOT NULL ORDER BY id');
  const active = () => db.all<ChannelRow>('SELECT * FROM channels WHERE tokens IS NOT NULL OR export_only=1 ORDER BY id').filter((c) => c.mode !== 'paused' && !c.problem);
  const channel = (id: number) => db.get<ChannelRow>('SELECT * FROM channels WHERE id = ?', id)!;

  function stillLinked(c:ChannelRow){
    const current=channel(c.id);
    return !!current&&!!current.tokens&&current.tokens===c.tokens&&current.yt_id===c.yt_id;
  }
  async function needsReconnect(c: ChannelRow): Promise<void> {
    if (c.problem||!stillLinked(c)) return;
    db.update('channels', c.id, { problem: 'Google access ended. Reconnect this channel.' });
    await alert(`${c.name} lost access to Google and has stopped. Reconnect it in Channels.`, c.id);
  }

  /* ---------- Reading results ---------- */

  async function sync(): Promise<void> {
    for (const c of linked().filter((x) => !x.problem)) {
      try { await syncChannel(c); }
      catch (e) {
        if (e instanceof YouTubeError && e.kind === 'reconnect') await needsReconnect(c);
        else log('warn', `Could not refresh ${c.name}: ${(e as Error).message}`, c.id);
      }
    }
    for (const id of db.all<{ id: number }>("SELECT id FROM trends WHERE status = 'new'")) judgeTrend(id.id);
  }

  async function syncChannel(c: ChannelRow): Promise<void> {
    const yt = d.session(c), info = await yt.channel();
    if(c.yt_id && c.yt_id!==info.ytId) throw new YouTubeError('reconnect','Channel identity mismatch');
    const totals = await yt.totals(), daily = await yt.daily(90);
    const uploads = await yt.uploads(info.uploadsPlaylist), reports = await yt.videoReports();
    const listed = new Set(uploads.map((u) => u.id));
    const older = db.all<{ yt_video_id: string }>("SELECT yt_video_id FROM videos WHERE channel_id = ? AND outcome IS NULL AND status = 'published' AND yt_video_id IS NOT NULL ORDER BY id DESC LIMIT 100", c.id)
      .map((v) => v.yt_video_id).filter((id) => !listed.has(id)).slice(0, 50);
    if (older.length) uploads.push(...await yt.stats(older.join(',')));

    if(!stillLinked(c))return;
    db.transaction(() => {
      for (const r of daily.rows) {
        // Revenue arrives days late and can read zero first, so a zero never replaces an amount we already have.
        db.run(`INSERT INTO channel_daily (channel_id, day, views, subs, revenue) VALUES (?,?,?,?,?) ON CONFLICT(channel_id, day)
          DO UPDATE SET views = excluded.views, subs = excluded.subs, revenue = CASE WHEN excluded.revenue > 0 THEN excluded.revenue ELSE revenue END`, c.id, r.day, r.views, r.subs, r.revenue);
      }
      for (const u of uploads) {
        const facts = { views: u.views, likes: u.likes, comments: u.comments };
        const known = db.get<VideoRow>('SELECT * FROM videos WHERE yt_video_id = ?', u.id);
        if (known) { if(known.channel_id!==c.id) continue;
          if(u.privacy && ['uploaded','published'].includes(known.status)) {
            const pub=u.privacy==='public';
            if(pub!==(known.status==='published'))db.update('videos',known.id,{status:pub?'published':'uploaded',published_at:u.publishedAt,note:pub?null:'YouTube visibility '+u.privacy});
          }
          const age=(d.now()-Date.parse(known.published_at??''))/HOUR;
          for(const hours of [24,72,168,672])if(age>=hours&&age<hours+4)db.run('INSERT OR IGNORE INTO samples VALUES(?,?,?,?)',known.id,hours,u.views,iso());
          db.update('videos', known.id, facts); continue; }
        db.insert('videos', { ...facts, channel_id: c.id, yt_video_id: u.id, status: u.privacy&&u.privacy!=='public'?'uploaded':'published', title: u.title, published_at: u.publishedAt, created_at: u.publishedAt, category: 'other', note: 'Posted outside this app' });
      }
      for (const r of reports) {
        if(r.engaged!==undefined){
          db.run('UPDATE videos SET engaged_views=?,avg_seconds=?,shares=? WHERE yt_video_id=? AND channel_id=?',r.engaged,r.seconds??null,r.shares??null,r.id,c.id);
          observe(db,r.id,c.id,info.ytId,d.now(),r.engaged);
        }
        db.run('UPDATE videos SET subs_gained = ?, avg_pct = ?, revenue = CASE WHEN ? > 0 THEN ? ELSE revenue END WHERE yt_video_id = ? AND channel_id=?', r.subsGained, r.avgPct, r.revenue ?? 0, r.revenue ?? 0, r.id,c.id);
      }
      db.run("UPDATE videos SET note='Check YouTube Studio before closing this attempt. Automatic retry blocked.' WHERE channel_id=? AND status='needs_check'", c.id);
      const revenue = db.get<{ r: number }>('SELECT COALESCE(SUM(revenue), 0) r FROM channel_daily WHERE channel_id = ?', c.id)!.r;
      
      db.update('channels', c.id, {
        name: info.name, handle: info.handle, yt_id: info.ytId, uploads_playlist: info.uploadsPlaylist, subs: info.subs, total_views: info.totalViews,
        shorts_views_90d: totals.shortsViews90d, watch_hours_365d: totals.watchHours365d, uploads_90d: uploads.filter((u) => (!u.privacy || u.privacy==='public') && d.now() - Date.parse(u.publishedAt) < 90 * DAY).length,
        revenue_known:+daily.revenueKnown, revenue_total: revenue, last_sync: iso(),
      });

    });
  }

  /** Freeze each video's result once it is old enough to compare fairly. */
  function learn(): number {
    const cfg = settings.get();
    const due = db.all<VideoRow & { last_sync: string | null }>(`SELECT v.*, c.last_sync
      FROM videos v JOIN channels c ON c.id = v.channel_id WHERE v.status = 'published' AND v.outcome IS NULL AND v.choices != '{}' AND v.published_at <= ?`, iso(d.now() - MATURE_HOURS * HOUR));
    let n = 0;
    for (const v of due) {
      if (!v.last_sync || Date.parse(v.last_sync) < Date.parse(v.published_at!) + MATURE_HOURS * HOUR) continue;
      db.update('videos', v.id, { outcome: videoValue({ views: v.views, subsGained: v.subs_gained, revenue: v.revenue, payout: 0 }, cfg) }); n++;
    }
    if (n) log('info', `Learned from ${n} finished ${n === 1 ? 'video' : 'videos'}.`);
    return n;
  }

  /**
   * Scored videos of one kind, so a clip is only compared with clips. 'all' compares whole categories by money, and
   * adds campaign payouts, which arrive long after a video is scored.
   */
  function outcomes(kind: 'trends' | 'clips' | 'all' = 'trends'): (Outcome & { id: number; lift: number })[] {
    const rows = db.all<VideoRow & { payout: number }>(`SELECT v.*, COALESCE((SELECT payout FROM submissions s WHERE s.video_id = v.id AND s.status = 'paid'), 0) payout FROM videos v
      WHERE outcome IS NOT NULL AND ${{ trends: "category = 'trends'", clips: "category IN ('clips','campaigns') AND json_extract(choices, '$.framing') IS NOT NULL", all: "category NOT IN ('other','long')" }[kind]} ORDER BY published_at`);
    const perDollar = 1000 / settings.get().rpm;
    return lifts(rows.map((v) => ({ id: v.id, channelId: v.channel_id, at: Date.parse(v.published_at!), value: v.outcome! + (kind === 'all' ? v.payout * perDollar : 0), choices: kind === 'all' ? { category: v.category } : JSON.parse(v.choices) }))) as (Outcome & { id: number; lift: number })[];
  }

  /** The lab's first day on a topic decides whether the growth channels should follow. */
  function judgeTrend(id: number): void {
    const v = db.get<VideoRow>("SELECT v.* FROM videos v JOIN channels c ON c.id = v.channel_id WHERE v.trend_id = ? AND c.role = 'lab' AND v.status = 'published' AND v.published_at <= ? LIMIT 1", id, iso(d.now() - DAY));
    if (!v) return;
    const sample=db.get<{hours:number;views:number}>('SELECT * FROM samples WHERE video=? AND hours IN (24,72) ORDER BY hours DESC LIMIT 1',v.id);
    if(!sample)return;
    const past=db.all<{views:number}>("SELECT s.views FROM samples s JOIN videos v ON s.video=v.id WHERE v.channel_id=? AND v.category='trends' AND v.id!=? AND s.hours=? ORDER BY v.published_at DESC LIMIT 30",v.channel_id,v.id,sample.hours).map(x=>x.views).sort((a,b)=>a-b);
    if (past.length < 5) return;
    const normal = past[past.length >> 1] || 1, ratio = sample.views / normal, topic = db.get<TrendRow>('SELECT * FROM trends WHERE id = ?', id)!.topic;
    if (ratio >= 1.5) { db.update('trends', id, { status: 'proven' }); log('good', `The lab proved "${topic}": ${ratio.toFixed(1)}x its normal views.`, v.channel_id); }
    else if (ratio <= 0.5 && d.now() - Date.parse(v.published_at!) > 2 * DAY) { db.update('trends', id, { status: 'flopped' }); log('info', `"${topic}" flopped in the lab. Growth channels will skip it.`, v.channel_id); }
  }

  async function reflect(): Promise<void> {
    const seen = outcomes().sort((a, b) => b.lift - a.lift);
    if (seen.length < 12 || !canWrite()) return;
    const show = (o: (typeof seen)[number]) => { const v = db.get<VideoRow>('SELECT * FROM videos WHERE id = ?', o.id)!; return { title: v.title, choices: o.choices, views: v.views, avgPct: v.avg_pct, lift: o.lift }; };
    const n = Math.min(10, seen.length >> 1);
    settings.save({ playbook: await d.writer.reflect(seen.slice(0, n).map(show), seen.slice(-n).map(show), settings.get().playbook) });
    log('good', 'Rewrote the playbook from the latest results.');
  }

  /* ---------- Finding topics ---------- */

  async function findTrends(): Promise<void> {
    if(d.studio && settings.get().autopilot) {
      const niches=active().filter(c=>categoriesOf(c).includes('trends')).map(c=>c.niche).filter(Boolean);
      if(niches.length) await discover(db,niches,settings.get().blockedTopics,d.now());
    }
    const channels = active().filter((c) => c.tokens && categoriesOf(c).includes('trends'));
    for (const niche of new Set(channels.filter((c) => c.niche).map((c) => c.niche))) {
      if (used('searches') >= SEARCHES_PER_DAY || !canWrite()) return;
      const c = channels.find((x) => x.niche === niche)!;
      try {
        count('searches', 1);
        const videos = await d.session(c).searchShorts(niche), blocked = settings.get().blockedTopics.map((b) => b.toLowerCase());
        for (const t of await d.writer.topics(niche, videos)) {
          const text = `${t.topic} ${t.angle}`.toLowerCase();
          if (blocked.some((b) => text.includes(b))) continue;
          db.run(`INSERT INTO trends (topic, angle, niche, views_per_hour, samples, examples, first_seen, last_seen) VALUES (?,?,?,?,?,?,?,?)
            ON CONFLICT(niche, topic) DO UPDATE SET views_per_hour = excluded.views_per_hour, samples = excluded.samples, examples = excluded.examples, angle = excluded.angle, last_seen = excluded.last_seen`,
          t.topic, t.angle, niche, t.viewsPerHour, t.samples, JSON.stringify(t.examples), iso(), iso());
        }
      } catch (e) {
        if (e instanceof YouTubeError && e.kind === 'reconnect') await needsReconnect(c); else log('warn', `Trend search for ${niche} failed: ${(e as Error).message}`);
      }
    }
  }

  /** The lab tests topics for every niche; growth channels stay in their own and never share a topic within a week. */
  function pickTrend(c: ChannelRow): TrendRow | null {
    const lab = c.role === 'lab';
    const taken = new Set(db.all<{ trend_id: number }>(`SELECT v.trend_id FROM videos v JOIN channels c ON c.id = v.channel_id WHERE v.trend_id IS NOT NULL AND v.status NOT IN ('failed','rejected') AND v.created_at > ? AND ${lab ? "c.role = 'lab'" : "(c.role = 'growth' OR c.id = ?)"}`, ...[iso(d.now() - 7 * DAY), ...(lab ? [] : [c.id])]).map((r) => r.trend_id));
    const pool = db.all<TrendRow>("SELECT * FROM trends WHERE last_seen > ? AND status != 'flopped'", iso(d.now() - TREND_LIFE_DAYS * DAY))
      .filter((t)=>!db.get("SELECT trend FROM research WHERE trend=? AND evidence!=''",t.id))
      .filter(t=>!d.studio || !db.get('SELECT trend FROM research WHERE trend=? AND (score<35 OR EXISTS(SELECT 1 FROM videos WHERE trend_id=? AND status=\'failed\' AND created_at>?))',t.id,t.id,iso(d.now()-DAY)))
      .filter((t) => !taken.has(t.id) && (lab ? t.status === 'new' && (!d.studio || fitsNiche(c.niche,t.topic+' '+t.angle) || t.niche===c.niche) : t.niche === c.niche || !!(d.studio && fitsNiche(c.niche,t.topic+' '+t.angle))));
    const score = (t: TrendRow) => (db.get<{score:number}>('SELECT score FROM research WHERE trend=?',t.id)?.score??0)/25 + Math.log10(1 + t.views_per_hour) + (t.status === 'proven' ? 1 : 0) + d.rng() * (d.studio?0.04:0.4);
    return pool.map((t) => ({ t, s: score(t) })).sort((a, b) => b.s - a.s)[0]?.t ?? null;
  }

  /* ---------- Planning ---------- */

  function decide(c: ChannelRow, clip: boolean, history: ReturnType<typeof outcomes>) {
    let explore = false;
    const dims: [string, string[]][] = clip ? CLIP_DIMENSIONS.map((x) => [x, clipArms(x)]) : DIMENSIONS.map((x) => [x, armsOf(x)]);
    const choices: Record<string, string> = Object.fromEntries(dims.map(([dim, arms]) => {
      const pick = choose(channelPosterior(evidence(history, dim), c.id, arms), { role: c.role, rng: d.rng });
      explore ||= pick.explore;
      return [dim, pick.arm];
    }));
    return { choices, explore };
  }

  function nextTime(c: ChannelRow, slot: string, dayOffset: number): string | null {
    const day = new Date(d.now()); day.setHours(Number((CHOICES.slot as Record<string, string>)[slot]), Math.floor(d.rng() * 50), 0, 0);
    day.setDate(day.getDate() + dayOffset);
    const at = day.getTime();
    if (at < d.now() + HOUR / 2) return null;
    const near = db.get(`SELECT id FROM videos WHERE channel_id = ? AND status IN ${PENDING} AND publish_at BETWEEN ? AND ?`, c.id, iso(at - 3 * HOUR), iso(at + 3 * HOUR));
    return near ? null : iso(at);
  }

  /** A channel with other content takes at most one paid post in three. */
  function hadPaid(c: ChannelRow): boolean {
    return categoriesOf(c).length > 1 && db.all<{ campaign_id: number | null }>("SELECT campaign_id FROM videos WHERE channel_id = ? AND status NOT IN ('failed','rejected') ORDER BY id DESC LIMIT 2", c.id).some((r) => r.campaign_id);
  }
  function pickCampaign(): CampaignRow | null {
    return db.all<CampaignRow>(`SELECT * FROM campaigns c WHERE status = 'accepted' AND joined = 1 AND asset IS NOT NULL
      ORDER BY (SELECT COUNT(*) FROM videos v WHERE v.campaign_id = c.id), rate_per_1k DESC`).find((c) => !vods.digging(c.id)) ?? null;
  }

  interface Idea { category: Category; title: string; trend?: TrendRow; campaign?: number; moment?: PickedMoment }
  /** What this channel should post next, out of the categories it is connected to. */
  function nextIdea(c: ChannelRow, clips: ReturnType<typeof outcomes>, everything: ReturnType<typeof outcomes>): Idea | null {
    const connected = categoriesOf(c), paidRecently = hadPaid(c), ideas: Idea[] = [];
    if (connected.includes('campaigns') && !paidRecently) {
      const camp = pickCampaign();
      if (camp) { const moment = vods.pick(c, clips, { campaign: camp.id }); return { category: 'campaigns', title: moment?.title || camp.name, campaign: camp.id, ...(moment ? { moment } : {}) }; }
    }
    if (connected.includes('trends')) { const trend = pickTrend(c); if (trend) ideas.push({ category: 'trends', title: trend.topic, trend }); }
    if (connected.includes('clips')&&!d.previewClip) {
      const moment = vods.pick(c, clips, { unpaidOnly: paidRecently });
      if (moment) ideas.push({ category: 'clips', title: moment.title || moment.note || `${moment.source_name} clip`, moment, ...(moment.campaign_id ? { campaign: moment.campaign_id } : {}) });
    }
    if (ideas.length < 2) return ideas[0] ?? null;
    const arm = choose(channelPosterior(evidence(everything, 'category'), c.id, ideas.map((x) => x.category)), { role: c.role, rng: d.rng }).arm;
    return ideas.find((x) => x.category === arm)!;
  }

  function draft(c: ChannelRow, trend:number,title:string){
    const {choices,explore}=decide(c,false,outcomes());
    const id=db.insert('videos',{channel_id:c.id,status:'planned',category:'trends',local_only:1,choices:JSON.stringify(choices),explore:+explore,trend_id:trend,title,publish_at:iso(),created_at:iso()});
    return id;
  }
  async function plan(): Promise<void> {
    const cfg = settings.get();
    if (!cfg.autopilot) return;
    const history = outcomes(), clips = outcomes('clips'), everything = outcomes('all');
    for (const dayOffset of [0, 1]) for (const c of active()) {
      const start = new Date(d.now()); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() + dayOffset);
      const end = new Date(start); end.setDate(end.getDate()+1);
      const from = iso(start.getTime()), to = iso(end.getTime());
      const total = (where = '', ...p: number[]) => db.get<{ n: number }>(`SELECT COUNT(*) n FROM videos WHERE status NOT IN ('failed','rejected') AND COALESCE(published_at, publish_at) >= ? AND COALESCE(published_at, publish_at) < ? ${where}`, from, to, ...p)!.n;
      for (let need = c.per_day - total("AND category != 'long' AND channel_id = ?", c.id); need > 0 && total() < cfg.maxPostsPerDay; need--) {
        const idea = nextIdea(c, clips, everything);
        if (!idea) break;
        const isClip = idea.category !== 'trends', { choices, explore } = decide(c, isClip, isClip ? clips : history);
        const slots = [choices.slot, ...armsOf('slot').filter((s) => s !== choices.slot)];
        const free = slots.map((slot) => ({ slot, at: nextTime(c, slot, dayOffset) })).find((s) => s.at);
        if (!free) break;
        choices.slot = free.slot;
        if (idea.moment) choices.source = idea.moment.source_name; else if (isClip) delete choices.lead; // nothing to lead into without a known moment
        db.insert('videos', { channel_id: c.id, local_only:c.export_only??0, status: 'planned', choices: JSON.stringify(choices), explore: explore ? 1 : 0, category: idea.category, trend_id: idea.trend?.id ?? null, campaign_id: idea.campaign ?? null, moment_id: idea.moment?.id ?? null, title: idea.title.slice(0, 100), publish_at: free.at, created_at: iso() });
      }
    }
  }

  /** Why no long video can be made at the moment, or null. */
  function longBlocked(): string | null {
    const s = settings.get();
    return !s.longPerWeek ? 'Long videos are set to none per week in Settings.' : !s.pexelsKey && !s.pixabayKey ? 'Long videos need footage. Add a free Pixabay or Pexels key in Settings.' : !d.media.voiced() ? 'Long videos need a voice. Run npm install again to add the free one.' : null;
  }
  /** The best topic that has already beaten this channel's normal views, or that the lab proved, and has no long video yet. */
  function pickProven(c: ChannelRow, history: ReturnType<typeof outcomes>): { trend: TrendRow; parent: number | null } | null {
    const done = new Set(db.all<{ trend_id: number }>("SELECT trend_id FROM videos WHERE category = 'long' AND trend_id IS NOT NULL").map((r) => r.trend_id));
    const topic = (id: number | null) => (id && !done.has(id) ? db.get<TrendRow>('SELECT * FROM trends WHERE id = ?', id) : undefined);
    for (const o of history.filter((x) => x.channelId === c.id && x.lift >= WINNER).sort((a, b) => b.lift - a.lift)) {
      const trend = topic(db.get<VideoRow>('SELECT * FROM videos WHERE id = ?', o.id)!.trend_id);
      if (trend) return { trend, parent: o.id };
    }
    const lab = db.all<TrendRow>("SELECT * FROM trends WHERE status = 'proven' AND niche = ? ORDER BY views_per_hour DESC", c.niche).find((t) => !done.has(t.id));
    return lab ? { trend: lab, parent: db.get<{ id: number }>("SELECT id FROM videos WHERE trend_id = ? AND channel_id = ? AND status = 'published' ORDER BY views DESC LIMIT 1", lab.id, c.id)?.id ?? null } : null;
  }
  /** Long videos pay far more per view than Shorts, but only for topics people already chose. So each one has to be earned by a Short. */
  async function planLong(): Promise<void> {
    const cfg = settings.get();
    if (!cfg.autopilot || longBlocked()) return;
    const history = outcomes();
    for (const c of active().filter((x) => categoriesOf(x).includes('long'))) {
      // Failed ones count: an attempt costs hours of computing, so another is only made when a person presses Try again.
      const recent = db.get<{ n: number }>("SELECT COUNT(*) n FROM videos WHERE channel_id = ? AND category = 'long' AND created_at > ?", c.id, iso(d.now() - 7 * DAY))!.n;
      const pick = recent < cfg.longPerWeek ? pickProven(c, history) : null;
      if (!pick) continue;
      const at = [1, 2, 3].flatMap((day) => ['Evening', ...armsOf('slot')].map((slot) => nextTime(c, slot, day))).find(Boolean);
      if (at) db.insert('videos', { channel_id: c.id, local_only:c.export_only??0, status: 'planned', category: 'long', trend_id: pick.trend.id, parent_id: pick.parent, title: pick.trend.topic.slice(0, 100), publish_at: at, created_at: iso() });
    }
  }
  /** The offer that fits the channel's niche and has been used least. */
  function pickOffer(c: ChannelRow): OfferRow | null {
    return db.all<OfferRow>("SELECT * FROM offers o WHERE active = 1 AND (niche = '' OR lower(niche) = lower(?)) ORDER BY (SELECT COUNT(*) FROM videos v WHERE v.offer_id = o.id AND v.status NOT IN ('failed','rejected')), niche = '', id LIMIT 1", c.niche)[0] ?? null;
  }

  /* ---------- Making videos ---------- */

  async function produceOne(): Promise<boolean> {
    if (!settings.get().autopilot) return false;
    const v = db.get<VideoRow>(`SELECT v.* FROM videos v JOIN channels c ON c.id = v.channel_id WHERE v.status = 'planned' AND c.mode != 'paused' AND c.problem IS NULL AND (?=1 OR EXISTS(SELECT 1 FROM scripts WHERE video=v.id)) ORDER BY v.publish_at LIMIT 1`,+canWrite());
    if (!v) return false;
    const c = channel(v.channel_id);
    if(!db.run("UPDATE videos SET status='working' WHERE id=? AND status='planned'",v.id).changes)return false;
    try {
      mkdirSync(join(d.dataDir, 'videos'), { recursive: true });
      const file = join(d.dataDir, 'videos', `${v.id}.mp4`);
      const made = v.category === 'long' ? await makeLong(c, v, file) : v.moment_id ? await makeMoment(c, v, file) : v.campaign_id ? await makeClip(c, v, file) : await makeShort(c, v, file);
      if (db.get<VideoRow>('SELECT * FROM videos WHERE id = ?', v.id)?.status !== 'working') { rmSync(file, { force: true }); rmSync(file+".assets.json",{force:true}); return true; } // dropped while it was being made
      const qc=d.studio?await quality(file,v.category==='long'):null;
      if(db.get<VideoRow>('SELECT * FROM videos WHERE id=?',v.id)?.status!=='working')return true;
      if(qc){
        const prior=db.get<{report:string}>('SELECT report FROM audit WHERE video=?',v.id);
        const assets=existsSync(file+'.assets.json')?JSON.parse(readFileSync(file+'.assets.json','utf8')):null;
        const report={assets,...JSON.parse(prior?.report||'{}'),quality:qc};
        if(db.get('SELECT video FROM audit WHERE digest=? AND video!=?',qc.hash,v.id))throw Error('This exact video already exists');
        db.run('INSERT INTO audit(video,digest,report) VALUES(?,?,?) ON CONFLICT(video) DO UPDATE SET digest=excluded.digest,report=excluded.report',v.id,qc.hash,JSON.stringify(report));
      }
      const check = v.category==='clips' || !settings.get().autopilot || channel(c.id).mode!=='autopilot' || !!(d.studio && v.category==='trends' && (!settings.get().autoShorts || usesClaude(settings.get()) || !!db.get('SELECT trend FROM research WHERE trend=?',v.trend_id) || db.get<VideoRow>('SELECT local_only FROM videos WHERE id=?',v.id)?.local_only)) || !!qc?.warnings.length || !!v.local_only || !!c.export_only || c.mode === 'review' || (v.category === 'long' && settings.get().reviewLong);
      db.update('videos', v.id, { ...made, file, status: check ? 'review' : 'ready' });
      waitingFor = '';
      log('info', `${check ? 'Ready for your review' : 'Finished'}: ${made.title}`, c.id);
    } catch (e) {
      if (e instanceof NotReady) { db.run("UPDATE videos SET status = 'planned' WHERE id = ? AND status = 'working'", v.id); wait(e); return false; }
      db.update('videos', v.id, { status: 'failed', note: (e as Error).message });
      log('warn', `Could not make a video: ${(e as Error).message}`, c.id);
    }
    return true;
  }

  /** A lookup that fails costs the video its facts, not its place in the queue. */
  async function lookUp({ topic, angle }: TrendRow, deep = false): Promise<Fact[]> {
    const names = await d.writer.subjects({ topic, angle }).catch((e: Error) => { if (e instanceof NotReady) throw e; return [] as string[]; });
    try { return await d.facts([...names, topic], deep); }
    catch (e) { log('warn', `No facts found for "${topic}": ${(e as Error).message}`); return []; }
  }
  const credit = (facts: Fact[], used: number[]) => { const urls = [...new Set(used.map((i) => facts[i]?.url).filter(Boolean))].slice(0, 5); return urls.length ? `\n\n${urls.length > 1 ? 'Sources' : 'Source'}: ${urls.join(' ')}` : ''; };

  async function makeShort(c: ChannelRow, v: VideoRow, out: string) {
    const trend = db.get<TrendRow>('SELECT * FROM trends WHERE id = ?', v.trend_id)!;
    const others = db.all<{ id: number; text: string }>("SELECT id, script text FROM videos WHERE script != '' AND category = 'trends' AND id != ? AND created_at > ? AND status NOT IN ('failed','rejected')", v.id, iso(d.now() - 90 * DAY));
    const supplied=db.get<{source:string;evidence:string}>('SELECT * FROM research WHERE trend=?',trend.id);
    const facts=supplied?.evidence?[{title:trend.topic,text:supplied.evidence,url:supplied.source}]:await lookUp(trend);
    if(d.studio&&!facts.length)throw Error('No supporting evidence. Supply a sourced brief in Studio.');
    const manual=db.get<{text:string}>('SELECT text FROM scripts WHERE video=?',v.id);
    if(manual && supplied){
      const beats=manual.text.split(/\n+/).map(line=>line.trim()).filter(Boolean).map(line=>({line,footage:line.replace(/[^a-zA-Z ]/g,'').split(' ').filter(x=>x.length>3).slice(0,4).join(' ')||trend.topic}));
      if(!beats.length||beats.length>32||beats.some(b=>b.line.length>300))throw Error('Use 1–32 lines of up to 300 characters each.');
      if(tooSimilar(manual.text,others))throw Error('This script matches an earlier video.');
      db.run('INSERT INTO audit(video,report) VALUES(?,?) ON CONFLICT(video) DO UPDATE SET report=excluded.report',v.id,JSON.stringify({manual:true,facts,storyboard:beats}));
      await d.media.short({id:v.id,beats,style:c.color,voice:voiceFor(c),out});
      return {title:trend.topic.slice(0,100),description:trend.angle+credit(facts,[0]),tags:'[]',script:manual.text};
    }
    const editing=d.studio && !usesClaude(settings.get())?d.studio:null;
    const hooks=editing?await editing.hooks(trend.topic,facts):[];
    const brief = { channel: c.name, niche: c.niche, persona: c.persona, topic: trend.topic, angle: trend.angle+(hooks.length?' Suggested opening: '+hooks[0].line:''), choices: JSON.parse(v.choices), playbook: settings.get().playbook, facts };
    let s = await d.writer.script(brief), text = s.beats.map((b) => b.line).join(' '), clash = tooSimilar(text, others);
    if (clash) {
      s = await d.writer.script({ ...brief, avoid: clash.text }); text = s.beats.map((b) => b.line).join(' '); clash = tooSimilar(text, others);
      if (clash) throw new Error(`Script stayed too close to video ${clash.id} (${Math.round(clash.score * 100)}% shared), so it was blocked.`);
    }
    if (!text.trim()) throw new Error('The script came back empty.');
    if(d.studio){
      const verify=()=>editing!.verify([s.title,...s.beats.map(b=>b.line)],facts);
      let checks=editing?await verify():[];
      if(checks.some(x=>!x.supported)){
        s=await d.writer.script({...brief,avoid:text,angle:brief.angle+' Rewrite using only directly supported facts. Avoid unsupported lines: '+checks.filter(x=>!x.supported).map(x=>x.line).join(' ')});
        text=s.beats.map(b=>b.line).join(' ');
        if(!text.trim()||tooSimilar(text,others))throw Error('Invalid or repeated rewrite');
        checks=await verify();
      }
      db.run('INSERT INTO audit(video,report) VALUES(?,?) ON CONFLICT(video) DO UPDATE SET report=excluded.report',v.id,JSON.stringify({hooks,checks,facts,storyboard:s.beats,discovery:supplied?.source}));
      if(checks.some(x=>!x.supported))throw Error('Unsupported statements after rewrite. Inspect evidence in the report.');
      if(!editing)db.update('videos',v.id,{local_only:1});
      s.sources=[...new Set([...s.sources,...checks.map(x=>x.source).filter((x):x is number=>x!==undefined)])];
    }
    await d.media.short({ id: v.id, beats: s.beats, style: c.color, voice: voiceFor(c), out });
    return { title: s.title, description: s.description + credit(brief.facts, s.sources), tags: JSON.stringify(s.tags), script: text };
  }

  const clock = (s: number) => { const t = Math.floor(s), h = Math.floor(t / 3600), two = (n: number) => String(n).padStart(2, '0'); return `${h ? `${h}:${two(Math.floor(t / 60) % 60)}` : Math.floor(t / 60)}:${two(t % 60)}`; };

  async function makeLong(c: ChannelRow, v: VideoRow, out: string) {
    const trend = db.get<TrendRow>('SELECT * FROM trends WHERE id = ?', v.trend_id)!, facts = await lookUp(trend, true);
    if (!facts.length) throw new Error('No facts were found for this topic, and nine minutes without any would be made up.');
    const short = (v.parent_id && db.get<VideoRow>('SELECT * FROM videos WHERE id = ?', v.parent_id)?.script) || '';
    const brief = { channel: c.name, niche: c.niche, persona: c.persona, topic: trend.topic, angle: trend.angle, playbook: settings.get().playbook, facts, short };
    const outline = await d.writer.outline(brief), chapters: { heading: string; beats: { line: string; footage: string }[] }[] = [], used: number[] = [];
    for (const [index, { heading }] of outline.chapters.entries()) {
      const part = await d.writer.chapter({ ...brief, outline, index, said: chapters.flatMap((x) => x.beats.map((b) => b.line)) });
      chapters.push({ heading, beats: part.beats }); used.push(...part.sources);
    }
    const text = chapters.flatMap((x) => x.beats.map((b) => b.line)).join(' '), words = text.split(/\s+/).length;
    if (words < LONG_MIN_WORDS) throw new Error(`The script came back at ${words} words, too short for a long video.`);
    const others = db.all<{ id: number; text: string }>("SELECT id, script text FROM videos WHERE script != '' AND category IN ('trends','long') AND id NOT IN (?, ?) AND status NOT IN ('failed','rejected')", v.id, v.parent_id ?? 0), clash = tooSimilar(text, others);
    if (clash) throw new Error(`Script stayed too close to video ${clash.id} (${Math.round(clash.score * 100)}% shared), so it was blocked.`);
    const { starts, seconds } = await d.media.long({ id: v.id, chapters, thumbnail: outline.thumbnail, style: c.color, voice: voiceFor(c), out });
    if (seconds < 480) log('info', `"${outline.title}" runs ${clock(seconds)}. YouTube only allows ads in the middle from 8:00.`, c.id);
    const offer = pickOffer(c), link = offer ? `\n\nPaid link: ${offer.pitch || offer.name} ${offer.url}` : ''; // the label has to sit right beside the link
    return { title: outline.title, description: `${outline.description}${link}\n\n${chapters.map((x, i) => `${clock(starts[i])} ${x.heading}`).join('\n')}${credit(facts, used)}`, tags: JSON.stringify(outline.tags), script: text, offer_id: offer?.id ?? null };
  }

  const labelled = (text: string) => (/#ad\b/i.test(text) ? text : `#ad ${text}`);

  async function makeMoment(c: ChannelRow, v: VideoRow, out: string) {
    const m = vods.moment(v.moment_id!), picked = JSON.parse(v.choices) as Record<string, string>;
    if (!m?.file) throw new Error('The recording for this clip has been removed.');
    const start = Math.max(0, m.start - (picked.lead === 'With build-up' ? 6 : 0)), length = Math.min(59, m.end - start);
    const words: Word[] = m.words ? JSON.parse(m.words) : await d.media.transcribe(m.file, start, length).catch(() => null) ?? [];
    const said = words.filter((w) => w.start >= start && w.start < start + length).map((w) => w.text).join(' ');
    // The same stream can sit on two sites. Matching words mean the network already posted this moment.
    const others = db.all<{ id: number; text: string }>("SELECT id, script text FROM videos WHERE script != '' AND category != 'trends' AND id != ? AND status NOT IN ('failed','rejected')", v.id);
    const clash = said.split(' ').length >= 12 ? tooSimilar(said, others) : null;
    if (clash) throw new Error(`This moment matches video ${clash.id}, so it was not posted twice.`);
    const camp = v.campaign_id ? db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', v.campaign_id)! : undefined;
    const copy = await d.writer.clip({ channel: c.name, persona: c.persona, headline: picked.headline, campaign: camp, moment: { streamer: m.source_name, stream: vods.streamTitle(m.vod_id), title: m.title, note: m.note, transcript: said } });
    await d.media.moment({ file: m.file, start, length, headline: copy.headline, framing: picked.framing, words, style: c.color, out });
    const credit = m.kind === 'campaign' || !m.url ? '' : `\n\nFrom ${m.source_name}: ${m.url}`, text = `${copy.description}${credit}`;
    return { title: copy.title, description: camp ? labelled(text) : text, tags: JSON.stringify(copy.tags), script: said, synthetic: 0 };
  }

  async function makeClip(c: ChannelRow, v: VideoRow, out: string) {
    const camp = db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', v.campaign_id)!;
    const picked = JSON.parse(v.choices) as Record<string, string>;
    const copy = await d.writer.clip({ channel: c.name, persona: c.persona, headline: picked.headline, campaign: camp });
    const usedStarts = db.all<{ choices: string }>("SELECT choices FROM videos WHERE campaign_id = ? AND id != ? AND status NOT IN ('failed','rejected')", camp.id, v.id).map((x) => JSON.parse(x.choices).clipStart).filter((n) => typeof n === 'number');
    const { start } = await d.media.clip({ asset: camp.asset!, length: CLIP_SECONDS, used: usedStarts, headline: copy.headline, framing: picked.framing, style: c.color, out });
    return { title: copy.title, description: labelled(copy.description), tags: JSON.stringify(copy.tags), synthetic: 0, choices: JSON.stringify({ ...JSON.parse(v.choices), clipStart: start }) };
  }

  /* ---------- Posting ---------- */

  function posted(videoId: number): void {
    const v = db.get<VideoRow>('SELECT * FROM videos WHERE id = ?', videoId)!;
    if (!v.campaign_id || db.get('SELECT id FROM submissions WHERE video_id = ?', v.id)) return;
    const due = dueAt(v.published_at!, settings.get().submitWithinMinutes), camp = db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', v.campaign_id)!;
    db.insert('submissions', { campaign_id: camp.id, video_id: v.id, due_at: due });
    void alert(`Submit your clip to ${camp.name} by ${new Date(due).toLocaleTimeString()}: https://youtube.com/shorts/${v.yt_video_id}`, v.channel_id);
  }

  async function publishDue(): Promise<void> {
    if (!settings.get().autopilot) return;
    for (const c of active().filter(x=>x.tokens && !x.export_only)) {
      const v = db.get<VideoRow>("SELECT * FROM videos WHERE channel_id = ? AND local_only=0 AND status = 'ready' AND publish_at <= ? ORDER BY publish_at LIMIT 1", c.id, iso());
      if (!v || used('uploads') >= Math.min(UPLOADS_PER_DAY, settings.get().maxPostsPerDay)) continue;
      if (db.get("SELECT id FROM videos WHERE channel_id = ? AND status = 'published' AND published_at > ?", c.id, iso(d.now() - MIN_GAP_HOURS * HOUR))) continue;
      await publish(c, v);
    }
  }

  async function publish(c: ChannelRow, v: VideoRow): Promise<void> {
    if(!settings.get().autopilot || c.export_only || v.local_only || !c.tokens) return;
    if(!db.run("UPDATE videos SET status='uploading' WHERE id=? AND status='ready' AND local_only=0",v.id).changes) return;
    db.run('INSERT INTO audit(video,attempted) VALUES(?,?) ON CONFLICT(video) DO UPDATE SET attempted=excluded.attempted',v.id,iso()); // written first, so a crash can't lead to a second post
    count('uploads', 1);
    try {
      if(d.studio){
        const proof=db.get<{digest:string}>('SELECT digest FROM audit WHERE video=?',v.id);
        if(!proof?.digest || !v.file || !existsSync(v.file) || await digest(v.file)!==proof.digest){
          db.update('videos',v.id,{status:'failed',note:'Render missing, changed or unverified. Regenerate before release.'});return;
        }
      }
      const session=d.session(c), identity=await session.channel(), current=channel(c.id);
      if((d.studio&&!c.yt_id)||(c.yt_id && identity.ytId!==c.yt_id)) throw new YouTubeError('reconnect','Wrong YouTube channel');
      if((d.studio && v.category==='trends' && !v.visibility && (!settings.get().autoShorts||current.mode!=='autopilot')) || !settings.get().autopilot || !enabled('publish') || !current.tokens || current.mode==='paused'||current.export_only||current.yt_id!==c.yt_id||current.problem){
        db.update('videos',v.id,{status:'review',note:'Release stopped before upload'}); return;
      }
      if(v.moment_id&&!vods.moment(v.moment_id)||v.campaign_id&&!db.get("SELECT id FROM campaigns WHERE id=? AND joined=1 AND status='accepted'",v.campaign_id)){
        db.update('videos',v.id,{status:'rejected',note:'Permission expired'});return;
      }
      const r = await session.upload({ visibility:v.visibility??'public',kids:Boolean(v.kids), file: v.file!, title: v.title, description: v.description, tags: JSON.parse(v.tags), synthetic: Boolean(v.synthetic), paid: Boolean(v.campaign_id || v.offer_id) });
      db.run('UPDATE audit SET privacy=? WHERE video=?',r.privacy,v.id);
      db.update('videos', v.id, { status: r.privacy==='public'?'published':'uploaded', yt_video_id: r.id, published_at: iso(), note: r.privacy === 'public' ? null : `YouTube set this video to ${r.privacy}` });
      db.update('channels', c.id, { failures: 0 });
      log('good', `Posted: ${v.title}`, c.id);
      if(r.privacy==='public')posted(v.id);
      const still = v.file!.replace(/\.mp4$/, '.jpg');
      if (v.category === 'long' && existsSync(still)) await d.session(c).thumbnail(r.id, still).catch((e: Error) => log('warn', `"${v.title}" is up, but YouTube refused its thumbnail: ${e.message} Custom thumbnails need a verified phone number at youtube.com/verify.`, c.id));
      if (r.privacy !== (v.visibility??'public')) await alert(`YouTube made "${v.title}" ${r.privacy}. Your Google project may need an API audit before it can post publicly.`, c.id);
    } catch (e) {
      if(db.get('SELECT id FROM videos WHERE id=? AND yt_video_id IS NOT NULL',v.id))return log('warn','Upload saved. Check follow-up tasks in Studio.',c.id);
      const kind = e instanceof YouTubeError ? e.kind : 'temporary', message = (e as Error).message;
      if (kind === 'reconnect') { db.update('videos', v.id, { status: 'ready' }); return needsReconnect(c); }
      if (kind === 'quota') { db.update('videos', v.id, { status: 'ready', publish_at: iso(d.now() + 6 * HOUR) }); return log('warn', `Upload limit reached. "${v.title}" waits six hours.`, c.id); }
      if (kind === 'temporary') { db.update('videos', v.id, { status: 'needs_check', note: null }); return log('warn', `The upload of "${v.title}" was cut off. Check YouTube Studio. Automatic retries are blocked.`, c.id); }
      db.update('videos', v.id, { status: 'failed', note: message });
      db.update('channels', c.id, { failures: c.failures + 1 });
      log('bad', `YouTube refused "${v.title}": ${message}`, c.id);
      if (c.failures + 1 >= 3) { db.update('channels', c.id, { mode: 'paused', failures: 0 }); await alert(`${c.name} is paused after three refusals in a row. Check YouTube Studio for warnings.`, c.id); }
    }
  }

  /* ---------- Campaigns ---------- */

  async function intake(text: string, source: string): Promise<CampaignRow[]> {
    const rules = settings.get().campaignRules, out: CampaignRow[] = [];
    for (const c of parseCampaigns(text).slice(0, 50)) {
      const old = db.get<CampaignRow>('SELECT * FROM campaigns WHERE name = ? AND url IS ?', c.name, c.url);
      if (old) { out.push(old); continue; }
      const open = db.get<{ n: number }>("SELECT COUNT(*) n FROM campaigns WHERE status = 'accepted'")!.n, v = evaluate(c, rules, open);
      const id = db.insert('campaigns', {
        source, name: c.name, url: c.url, rate_per_1k: c.ratePer1k, min_views: c.minViews, max_payout: c.maxPayout, budget_left: c.budgetLeft, platforms: JSON.stringify(c.platforms),
        requirements: c.requirements, status: v.accept ? 'accepted' : v.needsYou ? 'needs_you' : 'rejected', reasons: JSON.stringify(v.reasons), created_at: iso(),
      });
      if (v.accept) await alert(`Accepted ${c.name}. Join it${c.url ? ` at ${c.url}` : ''} and add its footage.`);
      else log('info', `${v.needsYou ? 'Needs your decision' : 'Turned down'}: ${c.name}. ${v.reasons.join('. ')}.`);
      out.push(db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', id)!);
    }
    return out;
  }

  function closeCampaign(id: number, status: 'rejected' | 'finished'): void {
    db.transaction(() => {
      db.update('campaigns', id, { status });
      db.run("UPDATE videos SET status = 'rejected' WHERE campaign_id = ? AND status IN ('planned','working','review','ready','failed')", id);
    });
  }

  function settle(id: number, status: SubmissionRow['status'], payout = 0): void {
    db.update('submissions', id, { status, payout, ...(status === 'submitted' ? { submitted_at: iso() } : {}) });
  }

  /** After a restart: unfinished work is redone, but an upload that may have landed is checked first. */
  function recover(): void {
    db.run("UPDATE videos SET status = 'planned' WHERE status = 'working'");
    db.run("UPDATE videos SET status = 'needs_check', note = NULL WHERE status = 'uploading'");
  }

  /** YouTube has the posted copy, so finished files only need to stay for a week. Your recordings are never deleted. */
  function tidy(): void {
    const old = iso(d.now() - 7 * DAY);
    vods.forget();
    db.run('DELETE FROM video_observations WHERE observed<? OR NOT EXISTS(SELECT 1 FROM videos v JOIN channels c ON v.channel_id=c.id WHERE v.id=video_observations.video AND c.tokens IS NOT NULL AND c.yt_id=video_observations.owner)',iso(d.now()-28*DAY));
    db.run('DELETE FROM format_scans WHERE observed < ?',iso(d.now()-7*DAY));
    db.run("UPDATE trends SET examples = '[]', views_per_hour = 0 WHERE last_seen < ?", iso(d.now() - 30 * DAY));
    for (const v of db.all<VideoRow>("SELECT * FROM videos WHERE file IS NOT NULL AND ((status = 'published' AND published_at < ?) OR (status IN ('rejected','failed') AND created_at < ?))", old, old)) {
      rmSync(v.file!, { force: true }); rmSync(v.file!.replace(/\.mp4$/, '.jpg'), { force: true });
      db.update('videos', v.id, { file: null });
    }
  }

  /* ---------- Clock ---------- */

  const jobs: Record<string, { every: number; run: () => Promise<unknown> }> = {
    sync: { every: 3 * HOUR, run: async () => { await sync(); learn(); } },
    clip_preview: { every:HOUR/2,run:async()=>{if(settings.get().autopilot&&d.previewClip&&active().some(c=>categoriesOf(c).includes('clips')))await d.previewClip();} },
    radar: { every:6*HOUR, run:async()=>{if(settings.get().autopilot&&settings.get().googleApiKey)await scanFormats(db,settings.get().googleApiKey,nextRadarQuery(db),d.now());} },
    games: { every: 6 * HOUR, run: async () => { if(d.studio && settings.get().autopilot && active().some(c=>categoriesOf(c).includes('clips')&&gamingNiche(c.niche))) { await refreshGames(db,d.now()); if(enabled('plan'))await plan(); } } },
    trends: { every: 6 * HOUR, run: async () => { if (settings.get().autopilot) { await findTrends(); if(enabled("plan"))await plan(); } } },
    reflect: { every: DAY, run: async () => { if (settings.get().autopilot) await reflect(); } },
    plan: { every: HOUR / 2, run: async () => { await plan(); await planLong(); } },
    local: { every: 60_000, run: async () => { if (!usesClaude(settings.get())) await d.local.check(); } },
    publish: { every: 60_000, run: publishDue },
    produce: { every: 60_000, run: produceOne },
    tidy: { every: DAY, run: async () => tidy() },
    watch: { every: HOUR / 2, run: vods.watch },
    folder: { every: 60_000, run: vods.folder },
    dig: { every: 60_000, run: vods.dig },
  };
  const running=new Set<string>();
  const heavy=['produce','dig','clip_preview'];
  let draining=false;
  type Run={name:string;started:string|null;ended:string|null;error:string|null;enabled:number;interval_ms:number|null};
  const schedule=()=>Object.entries(jobs).map(([name,j])=>{
    const r=db.get<Run>('SELECT * FROM runs WHERE name=?',name);
    const interval=r?.interval_ms??j.every;
    return {name,minutes:interval/60000,enabled:r?.enabled!==0,started:r?.started,ended:r?.ended,error:r?.error,next:r?.started?Date.parse(r.started)+interval:0};
  });
  const enabled=(name:string)=>db.get<Run>('SELECT enabled FROM runs WHERE name=?',name)?.enabled!==0;
  async function runJob(name:string):Promise<void>{
    if(!Object.hasOwn(jobs,name)||running.has(name)||!enabled(name))return;
    if(heavy.includes(name)&&heavy.some(j=>running.has(j)))return;
    running.add(name);
    db.run('INSERT INTO runs(name,started) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET started=excluded.started, ended=NULL,error=NULL',name,iso());
    let error:string|null=null;
    try{await jobs[name].run()}catch(e){error=(e as Error).message;log('bad',name+' stopped: '+error)}
    finally{running.delete(name);db.run('UPDATE runs SET ended=?,error=? WHERE name=?',iso(),error,name)}
  }
  async function tick(){
    const due=schedule().filter(j=>j.enabled&&d.now()>=j.next);
    for(const job of due)if(!heavy.includes(job.name))void runJob(job.name);
    if(draining||heavy.some(j=>running.has(j)))return;
    draining=true;
    try{
      // Run each CPU-heavy job once per cycle. A busy renderer cannot starve the recording scanner.
      for(const job of due.filter(j=>heavy.includes(j.name)).sort((a,b)=>a.next-b.next)){
        const current=schedule().find(j=>j.name===job.name)!;
        if(current.enabled&&current.next<=d.now())await runJob(job.name);
      }
    }finally{draining=false;}
  }
  return { draft,enabled,schedule,vods, sync, learn, outcomes, findTrends, plan, planLong, longBlocked, voiced: d.media.voiced, produceOne, publishDue, intake, settle, closeCampaign, tidy, recover, reflect, spend, heard, used, tick, runJob, running, jobNames: Object.keys(jobs) };
}
