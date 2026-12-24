import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { NotReady } from './ollama.ts';
import { join } from 'node:path';
import type { CampaignRow, ChannelRow, Db, MomentRow, SourceRow, VodRow } from './db.ts';
import { channelPosterior, choose, evidence, type Outcome } from './learner.ts';
import { detect, fromLoudness, fromMark, parseTimestamps, transcriptLines, trim, type Hit, type Word } from './moments.ts';
import { parseLink, type Finder, type Site, type Stream, type Streamer } from './finder.ts';
import type { Media } from './media.ts';
import type { Writer } from './writer.ts';

const HOUR = 36e5, DAY = 24 * HOUR;
const VIDEO_FILE = /\.(mp4|mov|mkv|webm|m4v)$/i, SETTLED_MS = 60_000, LISTEN_MARGIN = 20;
/** Clips from a streamer need permission. If that came with a campaign, it lasts as long as the campaign. */
const USABLE = `s.allowed = 1 AND v.file IS NOT NULL AND (s.campaign_id IS NULL OR EXISTS (SELECT 1 FROM campaigns c WHERE c.id = s.campaign_id AND c.status = 'accepted' AND c.joined = 1))`;
const UNUSED = 'NOT EXISTS (SELECT 1 FROM videos x WHERE x.moment_id = m.id)';
const UNRESERVED = `NOT EXISTS (SELECT 1 FROM moments old JOIN videos x ON x.moment_id=old.id WHERE old.vod_id=m.vod_id AND old.start<m.end AND old.end>m.start)
 AND NOT EXISTS (SELECT 1 FROM moments old JOIN previews p ON p.moment_id=old.id WHERE old.vod_id=m.vod_id AND old.start<m.end AND old.end>m.start AND p.status!='rejected')`;

export interface VodDeps {
  db: Db; dataDir: string; now: () => number; rng: () => number; finder: Finder; media: Media; writer: Writer;
  canWrite: () => boolean; log: (level: 'info' | 'good' | 'warn' | 'bad', message: string) => void; alert: (message: string) => Promise<void>;
}
export type PickedMoment = MomentRow & { source_id: number; source_name: string; kind: SourceRow['kind']; campaign_id: number | null; url: string | null; file: string; seconds: number };

export function createVods(d: VodDeps) {
  const { db } = d, folderPath = join(d.dataDir, 'vods');
  const iso = (t = d.now()) => new Date(t).toISOString();
  const source = (id: number) => db.get<SourceRow>('SELECT * FROM sources WHERE id = ?', id)!;
  const vodRow = (id: number) => db.get<VodRow>('SELECT * FROM vods WHERE id = ?', id)!;
  const unknown = new Set<string>();

  /* ---------- Streamers and their streams ---------- */

  function saveSource(kind: Site, s: Streamer, extra: Record<string, string | number | null>): number {
    const old = db.get<SourceRow>('SELECT * FROM sources WHERE kind = ? AND ext_id = ?', kind, s.ext_id);
    if (old) { db.update('sources', old.id, { name: s.name, ...(s.playlist ? { playlist: s.playlist } : {}), ...extra }); return old.id; }
    return db.insert('sources', { kind, ext_id: s.ext_id, name: s.name, url: s.url, playlist: s.playlist, created_at: iso(), ...extra });
  }
  async function follow(o: { url: string; allowed: boolean; note: string; campaign_id: number | null }): Promise<number> {
    const link = parseLink(o.url);
    if (link.type === 'video') { const v = await addStream(o.url); change(source(v.source_id).id, { allowed: o.allowed, note: o.note, campaign_id: o.campaign_id }); return v.source_id; }
    const id = saveSource(link.kind, await d.finder.channel(link.kind, link.ref), { active: 1 });
    change(id, { allowed: o.allowed, note: o.note, campaign_id: o.campaign_id });
    return id;
  }
  function change(id: number, p: { allowed?: boolean; note?: string; campaign_id?: number | null; active?: boolean }): void {
    db.transaction(() => {
      db.update('sources', id, { ...(p.allowed === undefined ? {} : { allowed: p.allowed ? 1 : 0 }), ...(p.active === undefined ? {} : { active: p.active ? 1 : 0 }), ...(p.note === undefined ? {} : { note: p.note }), ...(p.campaign_id === undefined ? {} : { campaign_id: p.campaign_id }) });
      if(p.allowed===false)db.run("UPDATE previews SET status='rejected',note='Source permission withdrawn' WHERE status IN ('queued','rendering','review','approved','failed') AND moment_id IN (SELECT m.id FROM moments m JOIN vods v ON v.id=m.vod_id WHERE v.source_id=?)",id);
      if (p.allowed === false) db.run(`UPDATE videos SET status = 'rejected' WHERE status IN ('planned','working','review','ready','failed') AND moment_id IN (SELECT m.id FROM moments m JOIN vods v ON v.id = m.vod_id WHERE v.source_id = ?)`, id);
    });
  }
  /** Forget a streamer. Posted clips and recordings stay. */
  function remove(id: number): void {
    change(id, { allowed: false });
    db.transaction(() => {
      db.run('UPDATE videos SET moment_id = NULL WHERE moment_id IN (SELECT m.id FROM moments m JOIN vods v ON v.id = m.vod_id WHERE v.source_id = ?)', id);
      db.run('DELETE FROM sources WHERE id = ?', id);
    });
  }
  function saveStream(sourceId: number, v: Stream): VodRow {
    db.run('INSERT INTO vods (source_id, ext_id, title, url, seconds, published_at, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(source_id, ext_id) DO UPDATE SET title = excluded.title, seconds = excluded.seconds', sourceId, v.ext_id, v.title, v.url, v.seconds, v.published_at, iso());
    return db.get<VodRow>('SELECT * FROM vods WHERE source_id = ? AND ext_id = ?', sourceId, v.ext_id)!;
  }
  /** One stream by link. Its streamer is remembered but not followed. */
  async function addStream(url: string): Promise<VodRow> {
    const link = parseLink(url);
    if (link.type !== 'video') throw new Error('That is a channel link. Add it under Streamers.');
    const old = db.get<VodRow>('SELECT v.* FROM vods v JOIN sources s ON s.id = v.source_id WHERE s.kind = ? AND v.ext_id = ?', link.kind, link.ref);
    if (old) return old;
    const found = await d.finder.video(link.kind, link.ref);
    const known = db.get<SourceRow>('SELECT * FROM sources WHERE kind = ? AND ext_id = ?', link.kind, found.owner.ext_id);
    const vod = saveStream(known?.id ?? saveSource(link.kind, found.owner, { active: 0 }), found);
    await scout(vod).catch((e: Error) => d.log('warn', `Could not read signals for "${vod.title}": ${e.message}`));
    return vodRow(vod.id);
  }

  /* ---------- Finding moments ---------- */

  const marks = (vodId: number): Hit[] => db.all<{ at: number; note: string; kind: string }>('SELECT * FROM marks WHERE vod_id = ?', vodId)
    .map((m) => (m.kind === 'mark' ? fromMark(m.at, m.note) : { start: Math.max(0, m.at - 5), end: m.at + 30, weight: 12, signal: 'marked', note: m.note }));

  function replaceMoments(vodId: number, rows: { start: number; peak: number; end: number; score: number; signals: string[]; note: string; status: MomentRow['status']; title?: string; words?: Word[] | null }[]): void {
    db.transaction(() => {
      db.run(`DELETE FROM moments AS m WHERE vod_id = ? AND ${UNUSED} AND NOT EXISTS(SELECT 1 FROM previews p WHERE p.moment_id=m.id AND p.status!='rejected')`, vodId);
      const used = db.all<MomentRow>('SELECT * FROM moments WHERE vod_id = ?', vodId);
      for (const r of rows) {
        if (used.some((u) => u.start < r.end && u.end > r.start)) continue;
        db.insert('moments', { vod_id: vodId, start: r.start, peak: r.peak, end: r.end, score: r.score, signals: JSON.stringify(r.signals), note: r.note, title: r.title ?? '', words: r.words ? JSON.stringify(r.words) : null, status: r.status, created_at: iso() });
      }
    });
  }
  const many = (seconds: number) => Math.min(40, Math.max(6, Math.ceil((seconds / 3600) * 6)));

  /** Before the recording arrives: only what viewers and the uploader left behind. */
  async function scout(v: VodRow): Promise<void> {
    const s = source(v.source_id);
    if (s.kind === 'campaign' || v.dug_at) return;
    const hits = [...await d.finder.signals(s.kind, s.ext_id, v), ...marks(v.id)];
    replaceMoments(v.id, detect(hits, v.seconds, many(v.seconds)).map((m) => ({ ...m, status: m.signals.includes('marked') ? 'picked' : 'found' })));
    db.update('vods', v.id, { scouted_at: iso() });
  }

  async function watch(): Promise<void> {
    for (const s of db.all<SourceRow>("SELECT * FROM sources WHERE active = 1 AND kind != 'campaign'")) {
      try {
        for (const v of await d.finder.latest({ kind: s.kind as Site, ext_id: s.ext_id, playlist: s.playlist })) saveStream(s.id, v);
        for (const v of db.all<VodRow>('SELECT * FROM vods WHERE source_id = ? AND dug_at IS NULL AND published_at > ? AND (scouted_at IS NULL OR scouted_at < ?)', s.id, iso(d.now() - 7 * DAY), iso(d.now() - 6 * HOUR))) {
          await scout(v);
          const n = db.get<{ n: number }>('SELECT COUNT(*) n FROM moments WHERE vod_id = ?', v.id)!.n;
          if (s.allowed && !v.file && !v.asked && n) { db.update('vods', v.id, { asked: 1 }); await d.alert(`New stream from ${s.name}: ${n} key ${n === 1 ? 'moment' : 'moments'} found. Add the recording to start clipping.`); }
        }
        if (s.problem) db.update('sources', s.id, { problem: null });
      } catch (e) {
        if (s.problem !== (e as Error).message) d.log('warn', `Could not check ${s.name}: ${(e as Error).message}`);
        db.update('sources', s.id, { problem: (e as Error).message });
      }
    }
  }

  /* ---------- Recordings ---------- */

  const attach = (vodId: number, file: string) => db.update('vods', vodId, { file, dug_at: null, problem: null });
  function looseFiles(): string[] {
    if (!existsSync(folderPath)) return [];
    const taken = new Set(db.all<{ file: string }>('SELECT file FROM vods WHERE file IS NOT NULL').map((v) => v.file));
    return readdirSync(folderPath).filter((f) => VIDEO_FILE.test(f) && !taken.has(`vods/${f}`));
  }
  /** Match recordings to streams by the video ID in the file name. */
  async function folder(): Promise<void> {
    mkdirSync(folderPath, { recursive: true });
    for (const v of db.all<VodRow>('SELECT * FROM vods WHERE file IS NOT NULL')) if (!existsSync(join(d.dataDir, v.file!))) db.update('vods', v.id, { file: null });
    const waiting = db.all<VodRow>('SELECT * FROM vods WHERE file IS NULL');
    for (const name of looseFiles()) {
      const st = statSync(join(folderPath, name));
      if (!st.isFile() || !st.size || d.now() - st.mtimeMs < SETTLED_MS) continue; // still being copied
      let vod = waiting.find((v) => v.ext_id.length >= 8 && name.includes(v.ext_id));
      const id = name.match(/\[v?(\d{8,}|[\w-]{11})\]/)?.[1];
      if (!vod && id && !unknown.has(id)) {
        try { vod = await addStream(/^\d+$/.test(id) && id.length !== 11 ? `https://www.twitch.tv/videos/${id}` : `https://youtu.be/${id}`); }
        catch (e) { unknown.add(id); d.log('warn', `Could not match "${name}" to a stream: ${(e as Error).message}`); }
      }
      if (vod && !vod.file) { attach(vod.id, `vods/${name}`); d.log('info', `Found the recording of "${vod.title}".`); }
    }
  }
  function removeFile(vodId: number): void {
    const v = vodRow(vodId);
    if (v.file) rmSync(join(d.dataDir, v.file), { force: true });
    db.update('vods', vodId, { file: null });
  }
  /** Footage from a campaign is treated as a stream with nobody's comments on it. */
  function campaignFootage(campaignId: number, asset: string): void {
    const c = db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', campaignId)!;
    const old = db.get<SourceRow>("SELECT * FROM sources WHERE kind = 'campaign' AND ext_id = ?", String(campaignId));
    const id = old?.id ?? db.insert('sources', { kind: 'campaign', ext_id: String(campaignId), name: c.name, url: c.url, allowed: 1, active: 0, campaign_id: campaignId, note: 'Supplied by the campaign', created_at: iso() });
    db.insert('vods', { source_id: id, ext_id: asset, title: c.name, seconds: 0, published_at: iso(), file: `assets/${asset}`, created_at: iso() });
  }

  /** Listen to one recording: noise, then a transcript of only the promising parts, then Claude's choice of cuts. */
  async function dig(): Promise<boolean> {
    if (!d.canWrite()) return false;
    const v = db.get<VodRow>('SELECT * FROM vods WHERE file IS NOT NULL AND dug_at IS NULL AND problem IS NULL ORDER BY id LIMIT 1');
    if (!v) return false;
    const s = source(v.source_id), file = v.file!;
    try {
      const { seconds, levels,scenes,scanFailed } = await d.media.listen(file);
      if(scanFailed)d.log('warn','Visual scan failed. Continuing with other signals.');
      const sameLength = !v.seconds || Math.abs(seconds - v.seconds) <= Math.max(60, v.seconds * 0.02);
      const hits = fromLoudness(levels);
      if (sameLength) {
        hits.push(...marks(v.id));
        if (s.kind !== 'campaign') hits.push(...await d.finder.signals(s.kind, s.ext_id, v).catch((e: Error) => { d.log('warn', `Using sound only for "${v.title}": ${e.message}`); return []; }));
      } else d.log('warn', `The recording of "${v.title}" is a different length from the stream, so comment times were ignored.`);
      for(const at of scenes??[])hits.push({start:Math.max(0,at-8),end:Math.min(seconds,at+10),signal:'scene',note:'',weight:0.8});
      const found = detect(hits, seconds, many(seconds));

      const windows: { from: number; to: number; words: Word[] }[] = [];
      let heard = true;
      try {
        for (const m of found) {
          const from = Math.max(0, m.start - LISTEN_MARGIN), to = Math.min(seconds, m.end + LISTEN_MARGIN), words = await d.media.transcribe(file, from, to - from);
          if (!words) { heard = false; break; }
          windows.push({ from, to, words });
        }
      } catch (e) { if (e instanceof NotReady) throw e; heard = false; d.log('warn', `No transcript for "${v.title}": ${(e as Error).message}`); }

      if (heard && found.length) {
        const cuts = await d.writer.judge({ streamer: s.name, title: v.title, moments: found.map((m, i) => ({ from: Math.round(windows[i].from), to: Math.round(windows[i].to), signals: m.signals, note: m.note, lines: transcriptLines(windows[i].words) })) });
        const rows = found.map((m, i) => {
          const c = cuts.find((x) => x.moment === i), marked = m.signals.includes('marked'), cut = c ? trim(c, m, windows[i]) : { start: m.start, end: m.end };
          return { ...m, ...cut, peak: Math.min(cut.end, Math.max(cut.start, m.peak)), score: c?.score ?? m.score, title: c?.title.slice(0, 140) ?? '', note: c?.why.slice(0, 200) || m.note, words: windows[i].words, status: (marked || c?.keep ? 'picked' : 'skipped') as MomentRow['status'] };
        });
        rows.sort((a, b) => b.score - a.score);
        replaceMoments(v.id, rows.filter((r, i) => !rows.slice(0, i).some((o) => o.start < r.end && o.end > r.start)));
      } else {
        // Without words, trust viewers but not noise alone. Campaign footage has no viewers, so noise is all there is.
        replaceMoments(v.id, found.map((m) => ({ ...m, status: s.kind === 'campaign' || m.signals.some((x) => x !== 'loud' && x !== 'chapters' && x !== 'scene') ? 'picked' : 'found' })));
      }
      db.update('vods', v.id, { dug_at: iso(), seconds: v.seconds && sameLength ? v.seconds : Math.round(seconds) });
      const n = db.get<{ n: number }>("SELECT COUNT(*) n FROM moments WHERE vod_id = ? AND status = 'picked'", v.id)!.n;
      d.log('good', `Listened to "${v.title}" and kept ${n} ${n === 1 ? 'moment' : 'moments'}.`);
    } catch (e) {
      if (e instanceof NotReady) return false; // the free writer stopped; the recording is tried again
      db.update('vods', v.id, { problem: (e as Error).message });
      d.log('bad', `Could not use the recording of "${v.title}": ${(e as Error).message}`);
    }
    return true;
  }

  /* ---------- Marks from you, the extension, or any other tool ---------- */

  function addMark(v: VodRow, at: number, note: string, kind: 'mark' | 'list'): boolean {
    if (at < 0 || (v.seconds && at > v.seconds)) return false;
    if (db.get('SELECT id FROM marks WHERE vod_id = ? AND ABS(at - ?) < 5', v.id, at)) return false;
    db.insert('marks', { vod_id: v.id, at, note: note.slice(0, 140), kind });
    const hit = marks(v.id).at(-1)!, [m] = detect([hit], v.seconds || at + 60, 1);
    const near = db.all<MomentRow>('SELECT * FROM moments WHERE vod_id = ? AND start < ? AND "end" > ?', v.id, m.end, m.start);
    if (near.length) for (const x of near) db.update('moments', x.id, { status: 'picked', signals: JSON.stringify([...new Set([...JSON.parse(x.signals) as string[], 'marked'])]) });
    else db.insert('moments', { vod_id: v.id, start: m.start, peak: Math.min(m.end, at), end: m.end, score: m.score, signals: '["marked"]', note: note.slice(0, 140), status: 'picked', created_at: iso() });
    return true;
  }
  async function mark(o: { url: string; at: number; note: string }): Promise<{ stream: string; added: number }> {
    const v = await addStream(o.url);
    return { stream: v.title, added: addMark(v, o.at, o.note, 'mark') ? 1 : 0 };
  }
  async function stamps(o: { url: string; text: string }): Promise<{ stream: string; added: number }> {
    const times = parseTimestamps(o.text).slice(0, 100);
    if (!times.length) throw new Error('No timestamps found. They look like 12:45 or 1:02:33.');
    const v = await addStream(o.url);
    return { stream: v.title, added: times.filter((t) => addMark(v, t.at, t.note, 'list')).length };
  }

  /* ---------- Choosing what to post ---------- */

  function pick(c: ChannelRow, history: (Outcome & { lift: number })[], o: { campaign?: number; unpaidOnly?: boolean }): PickedMoment | null {
    const rows = db.all<PickedMoment>(`SELECT m.*, s.id source_id, s.name source_name, s.kind, s.campaign_id, v.url, v.file, v.seconds FROM moments m JOIN vods v ON v.id = m.vod_id JOIN sources s ON s.id = v.source_id
      WHERE m.status = 'picked' AND v.dug_at IS NOT NULL AND ${USABLE} AND ${UNRESERVED} AND ${o.campaign ? `s.kind = 'campaign' AND s.campaign_id = ${Number(o.campaign)}` : `s.kind != 'campaign'${o.unpaidOnly ? ' AND s.campaign_id IS NULL' : ''}`}
      ORDER BY m.score DESC, v.published_at DESC`);
    if(!rows.length)return null;
    // The strongest evaluated moment wins, regardless of which game or creator is trending.
    // Learned creator preference breaks exact score ties only.
    const best=rows.filter(m=>m.score===rows[0].score);
    const names=[...new Set(best.map(m=>m.source_name))];
    const name=names.length===1?names[0]:choose(channelPosterior(evidence(history,'source'),c.id,names),{role:c.role,rng:d.rng}).arm;
    return best.find(m=>m.source_name===name)!;
  }
  const moment = (id: number) => db.get<PickedMoment>('SELECT m.*, s.id source_id, s.name source_name, s.kind, s.campaign_id, v.url, v.file, v.seconds FROM moments m JOIN vods v ON v.id = m.vod_id JOIN sources s ON s.id = v.source_id WHERE m.id = ? AND '+USABLE, id);
  const streamTitle = (vodId: number) => vodRow(vodId).title;
  const digging = (campaignId: number) => Boolean(db.get("SELECT v.id FROM vods v JOIN sources s ON s.id = v.source_id WHERE s.kind = 'campaign' AND s.campaign_id = ? AND v.file IS NOT NULL AND v.dug_at IS NULL AND v.problem IS NULL", campaignId));

  /** YouTube lets apps keep other people's data for 30 days. */
  function forget(): void {
    const old = iso(d.now() - 30 * DAY);
    db.run("UPDATE moments SET note = '' WHERE created_at < ?", old);
    db.run(`DELETE FROM vods AS v WHERE created_at < ? AND file IS NULL AND NOT EXISTS (SELECT 1 FROM moments m JOIN videos x ON x.moment_id = m.id WHERE m.vod_id = v.id)`, old);
  }

  return { follow, change, remove, addStream, watch, scout, attach, looseFiles, folder, removeFile, campaignFootage, dig, mark, stamps, pick, moment, streamTitle, digging, forget, folderPath };
}
export type Vods = ReturnType<typeof createVods>;
