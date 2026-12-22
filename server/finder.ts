import { fromChapters, fromClips, fromComments, type Hit } from './moments.ts';

/** Reads public facts about streams through the official YouTube and Twitch APIs. It never fetches video. */
export type Site = 'youtube' | 'twitch';
export interface Link { kind: Site; type: 'channel' | 'video'; ref: string }
export interface Streamer { ext_id: string; name: string; playlist: string | null; url: string }
export interface Stream { ext_id: string; title: string; seconds: number; published_at: string; url: string; owner: Streamer }
export interface Finder {
  channel(kind: Site, ref: string): Promise<Streamer>;
  video(kind: Site, id: string): Promise<Stream>;
  latest(s: { kind: Site; ext_id: string; playlist: string | null }): Promise<Stream[]>;
  signals(kind: Site, owner: string, v: { ext_id: string; seconds: number; published_at: string }): Promise<Hit[]>;
}

const MIN_STREAM_SECONDS = 20 * 60, MAX_AGE_DAYS = 14, DAY = 864e5;
const BASES = { youtube: 'https://www.googleapis.com/youtube/v3', twitch: 'https://api.twitch.tv/helix', twitchToken: 'https://id.twitch.tv/oauth2/token' };

export function parseLink(text: string): Link {
  const no = () => new Error('Paste a YouTube or Twitch channel or stream link.');
  const t = text.trim();
  if (/^@[\w.-]{2,40}$/.test(t)) return { kind: 'youtube', type: 'channel', ref: t };
  const full = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  if (!URL.canParse(full)) throw no();
  const u = new URL(full), host = u.hostname.replace(/^(www|m)\./, ''), path = u.pathname.split('/').filter(Boolean);
  const isVideo = (s?: string | null): s is string => /^[\w-]{11}$/.test(s ?? '');
  if (host === 'youtu.be' && isVideo(path[0])) return { kind: 'youtube', type: 'video', ref: path[0] };
  if (host === 'youtube.com') {
    if (path[0] === 'watch' && isVideo(u.searchParams.get('v'))) return { kind: 'youtube', type: 'video', ref: u.searchParams.get('v')! };
    if (path[0] === 'live' && isVideo(path[1])) return { kind: 'youtube', type: 'video', ref: path[1] };
    if (path[0]?.startsWith('@')) return { kind: 'youtube', type: 'channel', ref: decodeURIComponent(path[0]) };
    if (path[0] === 'channel' && /^UC[\w-]{22}$/.test(path[1] ?? '')) return { kind: 'youtube', type: 'channel', ref: path[1] };
  }
  if (host === 'twitch.tv') {
    if (path[0] === 'videos' && /^\d{6,}$/.test(path[1] ?? '')) return { kind: 'twitch', type: 'video', ref: path[1] };
    if (/^\w{3,25}$/.test(path[0] ?? '') && path[0] !== 'videos') return { kind: 'twitch', type: 'channel', ref: path[0].toLowerCase() };
  }
  throw no();
}

export function isoSeconds(d: string): number {
  const m = d.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  return m ? Number(m[1] ?? 0) * 86_400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0;
}
const twitchSeconds = (d: string) => [...d.matchAll(/(\d+)([hms])/g)].reduce((n, m) => n + Number(m[1]) * { h: 3600, m: 60, s: 1 }[m[2] as 'h' | 'm' | 's'], 0);

type Json = Record<string, any>;
export function createFinder(o: { keys: () => { google: string; twitchId: string; twitchSecret: string }; bases?: typeof BASES; now?: () => number }): Finder {
  const bases = o.bases ?? BASES, now = o.now ?? Date.now;

  async function read(site: string, url: string, init: RequestInit): Promise<{ ok: boolean; status: number; body: Json; reason: string }> {
    let res: Response;
    try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }); } catch (e) { throw new Error(`Could not reach ${site}: ${(e as Error).message}`); }
    const body = await res.json().catch(() => ({})) as Json;
    return { ok: res.ok, status: res.status, body, reason: body.error?.errors?.[0]?.reason ?? '' };
  }
  async function yt(path: string, q: Record<string, string>, allow: string[] = []): Promise<Json> {
    const key = o.keys().google;
    if (!key) throw new Error('Add a Google API key in Settings to read YouTube streams.');
    const r = await read('YouTube', `${bases.youtube}/${path}?${new URLSearchParams(q)}`, { headers: { 'x-goog-api-key': key } });
    if (!r.ok && !allow.includes(r.reason)) throw new Error(`YouTube refused: ${r.body.error?.message ?? r.status}`);
    return r.ok ? r.body : {};
  }

  let token = { value: '', until: 0, id: '' };
  async function tw(path: string, q: Record<string, string>): Promise<Json[]> {
    const { twitchId, twitchSecret } = o.keys();
    if (!twitchId || !twitchSecret) throw new Error('Add your Twitch client ID and secret in Settings to read Twitch streams.');
    if (token.until < now() + 60_000 || token.id !== twitchId) {
      const r = await read('Twitch', bases.twitchToken, { method: 'POST', body: new URLSearchParams({ client_id: twitchId, client_secret: twitchSecret, grant_type: 'client_credentials' }) });
      if (!r.ok) throw new Error(`Twitch refused the client ID or secret: ${r.body.message ?? r.status}`);
      token = { value: r.body.access_token, until: now() + r.body.expires_in * 1000, id: twitchId };
    }
    const r = await read('Twitch', `${bases.twitch}/${path}?${new URLSearchParams(q)}`, { headers: { authorization: `Bearer ${token.value}`, 'client-id': twitchId } });
    if (r.status === 401) token.until = 0;
    if (!r.ok) throw new Error(`Twitch refused: ${r.body.message ?? r.status}`);
    return r.body.data ?? [];
  }

  const ytOwner = (id: string, name: string): Streamer => ({ ext_id: id, name, playlist: null, url: `https://www.youtube.com/channel/${id}` });
  const ytStream = (v: Json): Stream => ({ ext_id: v.id, title: v.snippet.title, seconds: isoSeconds(v.contentDetails?.duration ?? ''), published_at: v.snippet.publishedAt, url: `https://www.youtube.com/watch?v=${v.id}`, owner: ytOwner(v.snippet.channelId, v.snippet.channelTitle) });
  const twStream = (v: Json): Stream => ({ ext_id: v.id, title: v.title, seconds: twitchSeconds(v.duration), published_at: v.created_at, url: `https://www.twitch.tv/videos/${v.id}`, owner: { ext_id: v.user_id, name: v.user_name, playlist: null, url: `https://www.twitch.tv/${v.user_login ?? v.user_name}` } });

  return {
    async channel(kind, ref) {
      if (kind === 'twitch') {
        const u = (await tw('users', { login: ref }))[0];
        if (!u) throw new Error('No Twitch channel has that name.');
        return { ext_id: u.id, name: u.display_name, playlist: null, url: `https://www.twitch.tv/${u.login}` };
      }
      const c = (await yt('channels', { part: 'snippet,contentDetails', ...(ref.startsWith('@') ? { forHandle: ref } : { id: ref }) })).items?.[0];
      if (!c) throw new Error('No YouTube channel matches that link.');
      return { ...ytOwner(c.id, c.snippet.title), playlist: c.contentDetails.relatedPlaylists.uploads };
    },
    async video(kind, id) {
      const v = kind === 'twitch' ? (await tw('videos', { id }))[0] : (await yt('videos', { part: 'snippet,contentDetails', id })).items?.[0];
      if (!v) throw new Error('That stream is private or no longer exists.');
      return kind === 'twitch' ? twStream(v) : ytStream(v);
    },
    async latest(s) {
      const fresh = (v: Stream) => v.seconds >= MIN_STREAM_SECONDS && Date.parse(v.published_at) > now() - MAX_AGE_DAYS * DAY;
      if (s.kind === 'twitch') return (await tw('videos', { user_id: s.ext_id, type: 'archive', first: '10' })).map(twStream).filter(fresh);
      if (!s.playlist) return [];
      const ids = ((await yt('playlistItems', { part: 'contentDetails', playlistId: s.playlist, maxResults: '20' }, ['playlistNotFound'])).items ?? []).map((i: Json) => i.contentDetails.videoId).join(',');
      if (!ids) return [];
      const found: Json[] = (await yt('videos', { part: 'snippet,contentDetails', id: ids, maxResults: '20' })).items ?? [];
      return found.filter((v) => !['live', 'upcoming'].includes(v.snippet.liveBroadcastContent)).map(ytStream).filter(fresh);
    },
    async signals(kind, owner, v) {
      if (kind === 'twitch') {
        const clips = await tw('clips', { broadcaster_id: owner, first: '100', started_at: v.published_at, ended_at: new Date(Math.min(now(), Date.parse(v.published_at) + 7 * DAY)).toISOString() });
        return fromClips(clips.filter((c) => c.video_id === v.ext_id && c.vod_offset !== null).map((c) => ({ offset: c.vod_offset, seconds: c.duration, views: c.view_count, title: c.title })), v.seconds);
      }
      const [comments, video] = await Promise.all([
        yt('commentThreads', { part: 'snippet', videoId: v.ext_id, order: 'relevance', maxResults: '100', textFormat: 'plainText' }, ['commentsDisabled', 'videoNotFound']),
        yt('videos', { part: 'snippet', id: v.ext_id }),
      ]);
      const list = (comments.items ?? []).map((c: Json) => c.snippet.topLevelComment.snippet).map((c: Json) => ({ text: c.textDisplay ?? '', likes: Number(c.likeCount ?? 0) }));
      return [...fromComments(list, v.seconds), ...fromChapters(video.items?.[0]?.snippet.description ?? '', v.seconds)];
    },
  };
}
