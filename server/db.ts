import { DatabaseSync } from 'node:sqlite';

export type VideoStatus = 'planned' | 'working' | 'review' | 'ready' | 'uploaded' | 'uploading' | 'published' | 'failed' | 'rejected' | 'exported' | 'needs_check';
export interface ChannelRow {
  revenue_known?: number; export_only?: number; id: number; name: string; handle: string | null; yt_id: string | null; uploads_playlist: string | null;
  role: 'lab' | 'growth'; niche: string; persona: string; color: number; mode: 'autopilot' | 'review' | 'paused'; per_day: number; categories: string;
  tokens: string | null; subs: number; total_views: number; shorts_views_90d: number; watch_hours_365d: number; uploads_90d: number;
  voice: string; monetized: number; monetized_at: string | null; revenue_total: number; last_sync: string | null; problem: string | null; failures: number; created_at: string;
}
export interface VideoRow {
  engaged_views?:number|null; avg_seconds?:number|null; shares?:number|null;
  local_only?: number;
  visibility?: 'private'|'unlisted'|'public';
  kids?: number;
  id: number; channel_id: number; yt_video_id: string | null; status: VideoStatus; choices: string; explore: number; trend_id: number | null; campaign_id: number | null;
  category: 'trends' | 'long' | 'clips' | 'campaigns' | 'memes' | 'screen' | 'other'; moment_id: number | null;
  /** For a long video: the Short that earned it, the affiliate offer it carries, and when you linked the two in YouTube Studio. */
  parent_id: number | null; offer_id: number | null; related_at: string | null;
  title: string; description: string; tags: string; script: string; file: string | null; synthetic: number; publish_at: string | null; published_at: string | null;
  views: number; likes: number; comments: number; subs_gained: number; avg_pct: number | null; revenue: number | null; outcome: number | null; note: string | null; created_at: string;
}
export interface TrendRow {
  id: number; topic: string; angle: string; niche: string; views_per_hour: number; samples: number; examples: string; status: 'new' | 'proven' | 'flopped'; first_seen: string; last_seen: string;
}
export interface CampaignRow {
  id: number; source: string; name: string; url: string | null; rate_per_1k: number | null; min_views: number; max_payout: number | null; budget_left: number | null;
  platforms: string; requirements: string; status: 'needs_you' | 'accepted' | 'rejected' | 'finished'; joined: number; reasons: string; asset: string | null; created_at: string;
}
export interface SubmissionRow {
  id: number; campaign_id: number; video_id: number; status: 'due' | 'submitted' | 'paid' | 'rejected'; due_at: string; submitted_at: string | null; payout: number;
}

/** A streamer you follow, or a campaign's own footage. */
export interface SourceRow {
  id: number; kind: 'youtube' | 'twitch' | 'campaign'; ext_id: string; name: string; url: string | null; playlist: string | null; allowed: number; note: string; campaign_id: number | null;
  active: number; problem: string | null; created_at: string;
}
export interface VodRow {
  id: number; source_id: number; ext_id: string; title: string; url: string | null; seconds: number; published_at: string; file: string | null; scouted_at: string | null; dug_at: string | null;
  asked: number; problem: string | null; created_at: string;
}
export interface MomentRow {
  id: number; vod_id: number; start: number; peak: number; end: number; score: number; signals: string; note: string; title: string; words: string | null; status: 'found' | 'picked' | 'skipped'; created_at: string;
}

/** A product you earn a commission on. */
export interface OfferRow { id: number; name: string; url: string; pitch: string; niche: string; active: number; created_at: string }
/** Money YouTube's reports and campaigns don't show, typed in by you. */
export interface IncomeRow { id: number; day: string; source: string; channel_id: number | null; offer_id: number | null; amount: number; note: string; created_at: string }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, handle TEXT, yt_id TEXT UNIQUE, uploads_playlist TEXT,
  role TEXT NOT NULL DEFAULT 'growth', niche TEXT NOT NULL DEFAULT '', persona TEXT NOT NULL DEFAULT '', color INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'autopilot', per_day INTEGER NOT NULL DEFAULT 2, tokens TEXT,
  subs INTEGER NOT NULL DEFAULT 0, total_views INTEGER NOT NULL DEFAULT 0, shorts_views_90d INTEGER NOT NULL DEFAULT 0,
  watch_hours_365d REAL NOT NULL DEFAULT 0, uploads_90d INTEGER NOT NULL DEFAULT 0, monetized INTEGER NOT NULL DEFAULT 0, monetized_at TEXT,
  revenue_total REAL NOT NULL DEFAULT 0, last_sync TEXT, problem TEXT, failures INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS channel_daily (
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE, day TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0, subs INTEGER NOT NULL DEFAULT 0, revenue REAL NOT NULL DEFAULT 0, PRIMARY KEY (channel_id, day));
CREATE TABLE IF NOT EXISTS trends (
  id INTEGER PRIMARY KEY, topic TEXT NOT NULL, angle TEXT NOT NULL DEFAULT '', niche TEXT NOT NULL, views_per_hour REAL NOT NULL DEFAULT 0, samples INTEGER NOT NULL DEFAULT 0,
  examples TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'new', first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, UNIQUE (niche, topic));
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL, name TEXT NOT NULL, url TEXT, rate_per_1k REAL, min_views INTEGER NOT NULL DEFAULT 0, max_payout REAL, budget_left REAL,
  platforms TEXT NOT NULL DEFAULT '[]', requirements TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, joined INTEGER NOT NULL DEFAULT 0, reasons TEXT NOT NULL DEFAULT '[]', asset TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE, yt_video_id TEXT UNIQUE, status TEXT NOT NULL,
  choices TEXT NOT NULL DEFAULT '{}', explore INTEGER NOT NULL DEFAULT 0, trend_id INTEGER REFERENCES trends(id), campaign_id INTEGER REFERENCES campaigns(id),
  title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', script TEXT NOT NULL DEFAULT '', file TEXT, synthetic INTEGER NOT NULL DEFAULT 1,
  publish_at TEXT, published_at TEXT, views INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0,
  subs_gained INTEGER NOT NULL DEFAULT 0, avg_pct REAL, revenue REAL, outcome REAL, note TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS videos_by_channel ON videos(channel_id, status);
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, video_id INTEGER NOT NULL UNIQUE REFERENCES videos(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'due', due_at TEXT NOT NULL, submitted_at TEXT, payout REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ext_id TEXT NOT NULL, name TEXT NOT NULL, url TEXT, playlist TEXT, allowed INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL, active INTEGER NOT NULL DEFAULT 1, problem TEXT, created_at TEXT NOT NULL, UNIQUE (kind, ext_id));
CREATE TABLE IF NOT EXISTS vods (
  id INTEGER PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE, ext_id TEXT NOT NULL, title TEXT NOT NULL, url TEXT, seconds REAL NOT NULL DEFAULT 0, published_at TEXT NOT NULL,
  file TEXT, scouted_at TEXT, dug_at TEXT, asked INTEGER NOT NULL DEFAULT 0, problem TEXT, created_at TEXT NOT NULL, UNIQUE (source_id, ext_id));
CREATE TABLE IF NOT EXISTS moments (
  id INTEGER PRIMARY KEY, vod_id INTEGER NOT NULL REFERENCES vods(id) ON DELETE CASCADE, start REAL NOT NULL, peak REAL NOT NULL, "end" REAL NOT NULL, score REAL NOT NULL, signals TEXT NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', words TEXT, status TEXT NOT NULL DEFAULT 'found', created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS moments_by_vod ON moments(vod_id);
CREATE TABLE IF NOT EXISTS marks (id INTEGER PRIMARY KEY, vod_id INTEGER NOT NULL REFERENCES vods(id) ON DELETE CASCADE, at REAL NOT NULL, note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS offers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, pitch TEXT NOT NULL DEFAULT '', niche TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS income (id INTEGER PRIMARY KEY, day TEXT NOT NULL, source TEXT NOT NULL, channel_id INTEGER REFERENCES channels(id) ON DELETE SET NULL, offer_id INTEGER REFERENCES offers(id) ON DELETE SET NULL, amount REAL NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, at TEXT NOT NULL, level TEXT NOT NULL, channel_id INTEGER, message TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usage (day TEXT NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY (day, kind));
`;

/** Columns added after the first version. Safe to run on every start. */
function upgrade(raw: DatabaseSync): void {
  raw.exec(`
    CREATE TABLE IF NOT EXISTS preview_assets(id INTEGER PRIMARY KEY,name TEXT NOT NULL,file TEXT NOT NULL,rights TEXT NOT NULL,duration REAL NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS previews(id INTEGER PRIMARY KEY,format TEXT NOT NULL,asset_id INTEGER REFERENCES preview_assets(id),hook TEXT NOT NULL,payoff TEXT NOT NULL,title TEXT NOT NULL,length REAL NOT NULL,start REAL,mute INTEGER NOT NULL,status TEXT NOT NULL,note TEXT,digest TEXT,report TEXT,video_id INTEGER REFERENCES videos(id) ON DELETE SET NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS editorial_votes(preview INTEGER PRIMARY KEY REFERENCES previews(id) ON DELETE CASCADE,category TEXT NOT NULL,feature TEXT NOT NULL,vote INTEGER NOT NULL CHECK(vote IN (-1,1)));
    CREATE TABLE IF NOT EXISTS video_observations(video INTEGER REFERENCES videos(id) ON DELETE CASCADE,owner TEXT NOT NULL,hours INTEGER,engaged INTEGER NOT NULL,observed TEXT NOT NULL,PRIMARY KEY(video,hours));
    CREATE TABLE IF NOT EXISTS format_scans(query TEXT NOT NULL, observed TEXT NOT NULL, refs TEXT NOT NULL, PRIMARY KEY(query,observed));
    CREATE TABLE IF NOT EXISTS game_charts(appid INTEGER PRIMARY KEY,name TEXT NOT NULL,rank INTEGER NOT NULL,prior_rank INTEGER NOT NULL,peak INTEGER NOT NULL,score INTEGER NOT NULL,chart_at TEXT NOT NULL,checked_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS scripts(video INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE, text TEXT);
    CREATE TABLE IF NOT EXISTS runs(name TEXT PRIMARY KEY, started TEXT, ended TEXT, error TEXT, enabled INTEGER DEFAULT 1, interval_ms INTEGER);
    CREATE TABLE IF NOT EXISTS audit(video INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE, report TEXT, digest TEXT, attempted TEXT, privacy TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS unique_render ON audit(digest) WHERE digest IS NOT NULL;
    CREATE TABLE IF NOT EXISTS samples(video INTEGER REFERENCES videos(id) ON DELETE CASCADE, hours INTEGER, views INTEGER, observed TEXT, PRIMARY KEY(video,hours));
    CREATE TABLE IF NOT EXISTS research(trend INTEGER PRIMARY KEY REFERENCES trends(id) ON DELETE CASCADE, source TEXT, evidence TEXT, score REAL);
  `);
  const has = (table: string, column: string) => (raw.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[]).some((c) => c.name === column);
  if (!has('research','traffic')) raw.exec('ALTER TABLE research ADD COLUMN traffic INTEGER DEFAULT 0');
  if (!has('research','regions')) raw.exec('ALTER TABLE research ADD COLUMN regions INTEGER DEFAULT 1');
  if (!has('channels','export_only')) raw.exec('ALTER TABLE channels ADD COLUMN export_only INTEGER NOT NULL DEFAULT 0');
  if (!has('channels','revenue_known')) raw.exec('ALTER TABLE channels ADD COLUMN revenue_known INTEGER');
  if (!has('videos','visibility')) raw.exec("ALTER TABLE videos ADD COLUMN visibility TEXT");
  for(const name of ['engaged_views','avg_seconds','shares'])if(!has('videos',name))raw.exec('ALTER TABLE videos ADD COLUMN '+name+' REAL');
  if (!has('videos','kids')) raw.exec("ALTER TABLE videos ADD COLUMN kids INTEGER DEFAULT 0");
  if (!has('videos','local_only')) raw.exec('ALTER TABLE videos ADD COLUMN local_only INTEGER NOT NULL DEFAULT 0');
  if (!has('channels', 'categories')) raw.exec(`BEGIN; ALTER TABLE channels ADD COLUMN categories TEXT NOT NULL DEFAULT '["trends","campaigns"]'; UPDATE channels SET categories = '["trends"]' WHERE role = 'lab'; COMMIT`);
  if (!has('videos', 'category')) raw.exec(`BEGIN; ALTER TABLE videos ADD COLUMN category TEXT NOT NULL DEFAULT 'trends'; ALTER TABLE videos ADD COLUMN moment_id INTEGER;
    UPDATE videos SET category = 'campaigns' WHERE campaign_id IS NOT NULL; UPDATE videos SET category = 'other' WHERE note = 'Posted outside this app'; COMMIT`);
  if (!has('channels', 'voice')) raw.exec("ALTER TABLE channels ADD COLUMN voice TEXT NOT NULL DEFAULT ''");
  if (!has('videos', 'parent_id')) raw.exec('BEGIN; ALTER TABLE videos ADD COLUMN parent_id INTEGER; ALTER TABLE videos ADD COLUMN offer_id INTEGER; ALTER TABLE videos ADD COLUMN related_at TEXT; COMMIT');
  if (!has('previews','category')) raw.exec("ALTER TABLE previews ADD COLUMN category TEXT NOT NULL DEFAULT 'memes'");
  if (!has('previews','moment_id')) raw.exec('ALTER TABLE previews ADD COLUMN moment_id INTEGER');
  raw.exec("UPDATE videos SET category='memes' WHERE category='clips' AND id IN (SELECT video_id FROM previews WHERE category='memes')");
  raw.exec('CREATE INDEX IF NOT EXISTS videos_by_moment ON videos(moment_id)');
}

type Param = string | number | null;
export type Db = ReturnType<typeof openDb>;

export function openDb(path: string) {
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  raw.exec(SCHEMA);
  upgrade(raw);
  const all = <T>(sql: string, ...p: Param[]) => raw.prepare(sql).all(...p) as T[];
  const get = <T>(sql: string, ...p: Param[]) => raw.prepare(sql).get(...p) as T | undefined;
  const run = (sql: string, ...p: Param[]) => raw.prepare(sql).run(...p);
  return {
    all, get, run,
    /** Column names always come from code, never from a request. */
    insert(table: string, row: Record<string, Param>): number {
      const keys = Object.keys(row);
      return Number(run(`INSERT INTO ${table} (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...Object.values(row)).lastInsertRowid);
    },
    update(table: string, id: number, row: Record<string, Param>): void {
      const keys = Object.keys(row);
      if (keys.length) run(`UPDATE ${table} SET ${keys.map((k) => `"${k}" = ?`).join(', ')} WHERE id = ?`, ...Object.values(row), id);
    },
    log(level: 'info' | 'good' | 'warn' | 'bad', message: string, channelId: number | null = null, at = new Date().toISOString()): void {
      run('INSERT INTO events (at, level, channel_id, message) VALUES (?,?,?,?)', at, level, channelId, message);
    },
    transaction<T>(fn: () => T): T {
      raw.exec('BEGIN');
      try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close(),
  };
}
