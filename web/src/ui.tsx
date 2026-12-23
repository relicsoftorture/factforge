import { useId, useState, type ReactNode } from 'react';
import { useDesk, type Channel } from './api.ts';

export function Panel({ title, side, children, className = '' }: { title?: string; side?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}>{title && <header className="panel-head"><h2>{title}</h2>{side}</header>}{children}</section>;
}
export const Dot = ({ color }: { color: number }) => <span className="dot" style={{ background: `var(--ch${color})` }} aria-hidden />;
export function ChannelName({ id }: { id: number | null }) {
  const c = useDesk().s.channels.find((x) => x.id === id);
  return c ? <span className="ch-name"><Dot color={c.color} />{c.name}</span> : null;
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

export function Act({ path, body, done, children, kind = '', confirm }: { path: string; body?: unknown; done?: string; children: ReactNode; kind?: string; confirm?: string }) {
  const { act } = useDesk(), [busy, setBusy] = useState(false);
  return <button className={`btn ${kind}`} disabled={busy} onClick={async () => { if (confirm && !window.confirm(confirm)) return; setBusy(true); await act(path, body, done); setBusy(false); }}>{children}</button>;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>;
}

const ICONS = { winner: '▲', retired: '▼', testing: '◆', untested: '○', proven: '▲', flopped: '▼', new: '◆' };
const WORDS = { winner: 'Winner', retired: 'Retired', testing: 'Testing', untested: 'Not tried', proven: 'Proven', flopped: 'Flopped', new: 'Untested' };
export const Verdict = ({ v }: { v: keyof typeof ICONS }) => <span className={`verdict v-${v}`}><i aria-hidden>{ICONS[v]}</i>{WORDS[v]}</span>;

export function Meter({ value, label, detail, color = 'var(--ink)' }: { value: number; label: string; detail: string; color?: string }) {
  return <div className="meter"><div className="meter-text"><span>{label}</span><span>{detail}</span></div>
    <div className="meter-bar" role="progressbar" aria-label={label} aria-valuenow={Math.floor(value * 100)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${Math.max(value * 100, value > 0 ? 1.5 : 0)}%`, background: color }} /></div></div>;
}
export const channelLine = (c: Channel): string => (c.role === 'lab' ? 'Experiment lab' : c.niche || (c.categories.includes('trends') ? 'No niche yet' : c.categories.includes('clips') ? 'Clip channel' : c.categories.includes('memes') ? 'Meme channel' : c.categories.includes('screen') ? 'Screen commentary' : 'Campaign channel'));
