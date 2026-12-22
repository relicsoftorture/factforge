import { setTimeout as sleep } from 'node:timers/promises';

export interface Fact { title: string; url: string; text: string }

const API = 'https://en.wikipedia.org/w/api.php', LONG = 9_000;

/** Looks a topic up in Wikipedia, so scripts are built on something checked. Free, and needs no key. */
export function createFacts(pause: (ms: number) => Promise<unknown> = sleep) {
  async function get(q: Record<string, string>, tries = 3): Promise<any> {
    const res = await fetch(`${API}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...q })}`, { headers: { 'user-agent': 'MasterControl/1.2 (self-hosted script research; a few requests an hour)' }, signal: AbortSignal.timeout(20_000) });
    if (res.status === 429 && tries > 1) { await pause(Math.min(90, Number(res.headers.get('retry-after')) || 30) * 1000); return get(q, tries - 1); }
    if (!res.ok) throw new Error(`Wikipedia answered with status ${res.status}`);
    return res.json();
  }
  const read = (pages: any[]): Fact[] => pages.filter((p) => p.extract?.trim() && !/may refer to:/.test(p.extract)).map((p) => ({ title: p.title, url: p.fullurl, text: p.extract.trim() }));
  const about = { prop: 'extracts|info', explaintext: '1', inprop: 'url' };
  /** Opening sections of the named articles. If none exists by name, the best matches of a search. "deep" reads further into each, for a long video. */
  return async function facts(names: string[], deep = false): Promise<Fact[]> {
    const wanted = [...new Set(names.map((n) => n.replace(/[|#<>[\]{}]/g, ' ').trim().slice(0, 200)).filter(Boolean))].slice(0, 5), intro = { ...about, exintro: '1', exlimit: '5' };
    if (!wanted.length) return [];
    const { query = {} } = await get({ ...intro, titles: wanted.join('|'), redirects: '1' }), moved = new Map<string, string>([...query.normalized ?? [], ...query.redirects ?? []].map((r: { from: string; to: string }) => [r.from, r.to]));
    const place = (title: string) => wanted.findIndex((n) => { const a = moved.get(n) ?? n; return (moved.get(a) ?? a) === title; });
    let pages = read([...query.pages ?? []].sort((a, b) => place(a.title) - place(b.title)));
    for (const name of pages.length ? [] : wanted) {
      const found = await get({ ...intro, generator: 'search', gsrsearch: name, gsrlimit: '3' });
      pages = read([...found.query?.pages ?? []].sort((a, b) => a.index - b.index));
      if (pages.length) break;
    }
    pages = pages.slice(0, 3).map((p) => ({ ...p, text: p.text.slice(0, 1_500) }));
    if (!deep) return pages;
    // One at a time: Wikipedia sends full text for a single article per request.
    const room = Math.floor(LONG / Math.max(1, pages.length)), out: Fact[] = [];
    for (const p of pages) { const [full] = read((await get({ ...about, titles: p.title })).query?.pages ?? []); out.push({ ...p, text: (full ?? p).text.slice(0, room) }); }
    return out;
  };
}
