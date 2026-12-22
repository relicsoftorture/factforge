import { createContext, useContext } from 'react';
import type { State } from '../../server/state.ts';
export type { State };
export type Channel = State['channels'][number];
export type Video = State['videos'][number];
export type Campaign = State['campaigns'][number];
export type Submission = State['submissions'][number];
export type Trend = State['trends'][number];
export type Category = State['categories'][number]['key'];
export type Source = State['sources'][number];
export type Vod = State['vods'][number];
export type Moment = Vod['moments'][number];

export async function fetchState(): Promise<State> {
  const r = await fetch('/api/state');
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Status ${r.status}`);
  return r.json();
}
export async function post<T = { ok: true }>(path: string, body: unknown = {}): Promise<T> {
  const file = body instanceof File;
  const r = await fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': file ? 'application/octet-stream' : 'application/json' }, body: file ? body : JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error ?? `Status ${r.status}`);
  return out;
}

export interface Desk {
  s: State;
  /** Send an action, refresh the screen, and say what happened. */
  act: (path: string, body?: unknown, done?: string) => Promise<boolean>;
  say: (text: string, bad?: boolean) => void;
}
export const DeskContext = createContext<Desk>(null!);
export const useDesk = () => useContext(DeskContext);

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
export const num = (n: number) => (Math.abs(n) < 10_000 ? Math.round(n).toLocaleString('en') : compact.format(n));
export const money = (n: number) => n.toLocaleString('en', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, ...(Math.abs(n) >= 1000 || Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }) });
export const pct = (n: number) => `${n > 0 && n < 0.01 ? '<1' : Math.floor(n * 100)}%`;
export const times = (lift: number) => `${(10 ** lift).toFixed(2)}x`;
export function when(iso: string | null, now: string): string {
  if (!iso) return '';
  const m = Math.round((Date.parse(iso) - Date.parse(now)) / 60_000), a = Math.abs(m);
  if (a < 1) return 'now';
  const t = a < 60 ? `${a} min` : a < 48 * 60 ? `${Math.round(a / 60)} h` : `${Math.round(a / 1440)} days`;
  return m > 0 ? `in ${t}` : `${t} ago`;
}
export const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en', { day: 'numeric', month: 'short' });
export const clock = (iso: string) => new Date(iso).toLocaleString('en', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
export const hms = (s: number) => { const t = Math.max(0, Math.round(s)), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, '0'); return t >= 3600 ? `${Math.floor(t / 3600)}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
export const RULE_CHANGE = '2027-02-01';
