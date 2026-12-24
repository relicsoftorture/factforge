import { openAsBlob } from 'node:fs';
import { isoSeconds } from './finder.ts';

export type ErrorKind = 'reconnect' | 'quota' | 'forbidden' | 'temporary' | 'other';
export class YouTubeError extends Error {
  kind: ErrorKind;
  constructor(kind: ErrorKind, message: string) { super(message); this.kind = kind; }
}
export interface Tokens { access: string; refresh: string; expires: number }
export interface ChannelInfo { ytId: string; name: string; handle: string | null; subs: number; totalViews: number; uploadsPlaylist: string }
export interface UploadInfo { privacy?: string; id: string; title: string; publishedAt: string; views: number; likes: number; comments: number; seconds: number }
export interface VideoReport { engaged?:number; seconds?:number; shares?:number; id: string; subsGained: number; avgPct: number | null; revenue: number | null }
export interface Upload { visibility?: "public"|"unlisted"|"private"; kids?: boolean; file: string; title: string; description: string; tags: string[]; synthetic: boolean; paid: boolean }
export interface TrendVideo { id: string; title: string; channel: string; views: number; viewsPerHour: number }

const SCOPES = ['youtube.upload', 'youtube.readonly', 'yt-analytics.readonly', 'yt-analytics-monetary.readonly'].map((s) => `https://www.googleapis.com/auth/${s}`);
const BASES = {
  api: 'https://www.googleapis.com', upload: 'https://www.googleapis.com', analytics: 'https://youtubeanalytics.googleapis.com',
  token: 'https://oauth2.googleapis.com/token', auth: 'https://accounts.google.com/o/oauth2/v2/auth',
};
const SHORT_MAX_SECONDS = 180;

type Json = Record<string, any>;
type Row = (string | number)[];
export type YouTube = ReturnType<typeof createYouTube>;
export type Session = ReturnType<YouTube['session']>;

export function createYouTube(o: { clientId: () => string; clientSecret: () => string; bases?: typeof BASES; now?: () => number }) {
  const bases = o.bases ?? BASES, now = o.now ?? Date.now;
  const daysAgo = (n: number) => new Date(now() - n * 864e5).toISOString().slice(0, 10);

  async function send(url: string, init: RequestInit = {}, timeout = 30_000): Promise<Response> {
    let res: Response;
    try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) }); }
    catch (e) { throw new YouTubeError('temporary', `Could not reach Google: ${(e as Error).message}`); }
    if (res.ok) return res;
    const body = await res.json().catch(() => ({})) as Json;
    const reason: string = body.error?.errors?.[0]?.reason ?? (typeof body.error === 'string' ? body.error : '');
    const message: string = body.error?.message ?? body.error_description ?? reason ?? '';
    const kind: ErrorKind = reason === 'invalid_grant' || res.status === 401 ? 'reconnect'
      : /quota|rateLimit|uploadLimit/i.test(reason) || res.status === 429 ? 'quota'
      : res.status === 403 ? 'forbidden' : res.status >= 500 ? 'temporary' : 'other';
    throw new YouTubeError(kind, message || `Google answered with status ${res.status}`);
  }
  async function token(params: Record<string, string>): Promise<Json> {
    const body = new URLSearchParams({ client_id: o.clientId(), client_secret: o.clientSecret(), ...params });
    return (await send(bases.token, { method: 'POST', body })).json() as Promise<Json>;
  }

  return {
    authUrl(redirect: string, state: string): string {
      const q = new URLSearchParams({ client_id: o.clientId(), redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent select_account', state });
      return `${bases.auth}?${q}`;
    },
    async exchange(code: string, redirect: string): Promise<Tokens> {
      const t = await token({ code, redirect_uri: redirect, grant_type: 'authorization_code' });
      if (!t.refresh_token) throw new YouTubeError('reconnect', 'Google did not return long-term access. Remove the app at myaccount.google.com/permissions and link again.');
      return { access: t.access_token, refresh: t.refresh_token, expires: now() + t.expires_in * 1000 };
    },

    session(tokens: Tokens, save: (t: Tokens) => void) {
      let t = tokens;
      async function auth(): Promise<Record<string, string>> {
        if (t.expires < now() + 60_000) {
          const r = await token({ refresh_token: t.refresh, grant_type: 'refresh_token' });
          t = { access: r.access_token, refresh: r.refresh_token ?? t.refresh, expires: now() + r.expires_in * 1000 };
          save(t);
        }
        return { authorization: `Bearer ${t.access}` };
      }
      const data = async (path: string, q: Record<string, string>) =>
        (await send(`${bases.api}/youtube/v3/${path}?${new URLSearchParams(q)}`, { headers: await auth() })).json() as Promise<Json>;
      const report = async (q: Record<string, string>): Promise<Row[]> =>
        ((await (await send(`${bases.analytics}/v2/reports?${new URLSearchParams({ ids: 'channel==MINE', endDate: daysAgo(0), ...q })}`, { headers: await auth() })).json()) as Json).rows ?? [];
      /** Revenue is refused for channels outside the Partner Program, so ask again without it. */
      async function withRevenue(q: Record<string, string>): Promise<{ known: boolean; rows: Row[] }> {
        try { return { known: true, rows: await report({ ...q, metrics: `${q.metrics},estimatedRevenue`, currency: 'USD' }) }; }
        catch (e) {
          if (!(e instanceof YouTubeError) || e.kind !== 'forbidden') throw e;
          return { known: false, rows: await report(q) };
        }
      }

      return {
        async channel(): Promise<ChannelInfo> {
          const c = (await data('channels', { part: 'snippet,statistics,contentDetails', mine: 'true' })).items?.[0];
          if (!c) throw new YouTubeError('other', 'That Google account has no YouTube channel.');
          return {
            ytId: c.id, name: c.snippet.title, handle: c.snippet.customUrl ?? null, subs: Number(c.statistics.subscriberCount ?? 0),
            totalViews: Number(c.statistics.viewCount ?? 0), uploadsPlaylist: c.contentDetails.relatedPlaylists.uploads,
          };
        },
        async totals() {
          const views = await report({ startDate: daysAgo(90), dimensions: 'creatorContentType', metrics: 'engagedViews' });
          const minutes = await report({ startDate: daysAgo(365), dimensions: 'creatorContentType', metrics: 'estimatedMinutesWatched' });
          const isShort = (r: Row) => String(r[0]).toUpperCase() === 'SHORTS';
          return {
            shortsViews90d: views.filter(isShort).reduce((n, r) => n + Number(r[1]), 0),
            watchHours365d: minutes.filter((r) => !isShort(r)).reduce((n, r) => n + Number(r[1]), 0) / 60,
          };
        },
        async daily(days: number) {
          const { known, rows } = await withRevenue({ startDate: daysAgo(days), dimensions: 'day', metrics: 'engagedViews,subscribersGained', sort: 'day' });
          return { revenueKnown: known, rows: rows.map((r) => ({ day: String(r[0]), views: Number(r[1]), subs: Number(r[2]), revenue: known ? Number(r[3]) : 0 })) };
        },
        async videoReports(): Promise<VideoReport[]> {
          const { known, rows } = await withRevenue({ startDate: daysAgo(365), dimensions: 'video', metrics: 'views,subscribersGained,averageViewPercentage', sort: '-views', maxResults: '200' });
          const base:VideoReport[]=rows.map(r=>({id:String(r[0]),subsGained:Number(r[2]),avgPct:r[3]==null?null:Number(r[3]),revenue:known?Number(r[4]):null}));
          if(!base.length)return base;
          try{
            const more=await report({startDate:daysAgo(365),dimensions:'video',metrics:'engagedViews,averageViewDuration,shares,views',sort:'-views',maxResults:'200'});
            const index=new Map(more.map(r=>[String(r[0]),r]));
            for(const item of base){
              const r=index.get(item.id);
              if(r&&r.length>=4&&r.slice(1,4).every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0))
                Object.assign(item,{engaged:Number(r[1]),seconds:Number(r[2]),shares:Number(r[3])});
            }
          }catch(e){if(!(e instanceof YouTubeError)||!['forbidden','other'].includes(e.kind))throw e;}
          return base;
        },
        async uploads(playlist: string): Promise<UploadInfo[]> {
          const all: UploadInfo[]=[];
          let pageToken='';
          for(let page=0;page<10;page++){
          const list = await data('playlistItems', { part: 'contentDetails', playlistId: playlist, maxResults: '50', ...(pageToken?{pageToken}:{}) });
          const ids = (list.items ?? []).map((i: Json) => i.contentDetails.videoId).join(',');
          if(ids)all.push(...await this.stats(ids));
          if(!list.nextPageToken || pageToken===list.nextPageToken || (all.length && Date.parse(all.at(-1)!.publishedAt)<now()-91*864e5))break;
          pageToken=list.nextPageToken;
          }
          return all;
        },
        async stats(ids: string): Promise<UploadInfo[]> {
          const v = await data('videos', { part: 'snippet,statistics,contentDetails,status', id: ids, maxResults: '50' });
          return (v.items ?? []).map((i: Json) => ({
            ...(i.status?.privacyStatus?{privacy:i.status.privacyStatus}:{}), id: i.id, title: i.snippet.title, publishedAt: i.snippet.publishedAt, views: Number(i.statistics?.viewCount ?? 0),
            likes: Number(i.statistics?.likeCount ?? 0), comments: Number(i.statistics?.commentCount ?? 0), seconds: isoSeconds(i.contentDetails?.duration ?? ''),
          }));
        },
        async searchShorts(query: string): Promise<TrendVideo[]> {
          const s = await data('search', { part: 'id', q: query, type: 'video', videoDuration: 'short', order: 'viewCount', publishedAfter: new Date(now() - 3 * 864e5).toISOString(), maxResults: '50', safeSearch: 'strict' });
          const ids = (s.items ?? []).map((i: Json) => i.id.videoId).join(',');
          if (!ids) return [];
          const v = await data('videos', { part: 'snippet,statistics,contentDetails', id: ids, maxResults: '50' });
          return (v.items ?? []).filter((i: Json) => { const n = isoSeconds(i.contentDetails.duration); return n > 0 && n <= SHORT_MAX_SECONDS; }).map((i: Json) => {
            const views = Number(i.statistics?.viewCount ?? 0), hours = Math.max(1, (now() - Date.parse(i.snippet.publishedAt)) / 36e5);
            return { id: i.id, title: i.snippet.title, channel: i.snippet.channelTitle, views, viewsPerHour: Math.round(views / hours) };
          }).sort((a: TrendVideo, b: TrendVideo) => b.viewsPerHour - a.viewsPerHour);
        },
        async upload(v: Upload): Promise<{ id: string; privacy: string }> {
          const clean = (s: string, n: number) => s.replace(/[<>]/g, '').slice(0, n);
          const meta = {
            snippet: { title: clean(v.title, 100), description: clean(v.description, 4900), tags: v.tags.slice(0, 15), categoryId: '22' },
            status: { privacyStatus: v.visibility??'public', selfDeclaredMadeForKids: v.kids??false, containsSyntheticMedia: v.synthetic },
            paidProductPlacementDetails: { hasPaidProductPlacement: v.paid },
          };
          const body = await openAsBlob(v.file, { type: 'video/mp4' });
          const start = await send(`${bases.upload}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status,paidProductPlacementDetails`, {
            method: 'POST', body: JSON.stringify(meta),
            headers: { ...(await auth()), 'content-type': 'application/json', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(body.size) },
          });
          const to = start.headers.get('location');
          if (!to) throw new YouTubeError('temporary', 'YouTube did not open an upload.');
          const done = await (await send(to, { method: 'PUT', body, headers: { 'content-type': 'video/mp4' } }, 15 * 60_000)).json() as Json;
          return { id: done.id, privacy: done.status?.privacyStatus ?? 'unknown' };
        },
        async thumbnail(id: string, file: string): Promise<void> {
          await send(`${bases.upload}/upload/youtube/v3/thumbnails/set?${new URLSearchParams({ videoId: id, uploadType: 'media' })}`, { method: 'POST', body: await openAsBlob(file, { type: 'image/jpeg' }), headers: { ...(await auth()), 'content-type': 'image/jpeg' } }, 60_000);
        },
      };
    },
  };
}
