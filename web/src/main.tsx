import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/national-park';
import '@fontsource-variable/instrument-sans';
import './styles.css';
import { DeskContext, fetchState, post, type State } from './api.ts';
import { Overview } from './pages/Overview.tsx';
import {Formats} from './pages/Formats.tsx';
import {Studio} from './pages/Studio.tsx';
import { Channels } from './pages/Channels.tsx';
import { Categories } from './pages/Categories.tsx';
import { Clips } from './pages/Clips.tsx';
import { Queue } from './pages/Queue.tsx';
import { Trends } from './pages/Trends.tsx';
import { Learning } from './pages/Learning.tsx';
import { Campaigns } from './pages/Campaigns.tsx';
import { Money } from './pages/Money.tsx';
import { Settings, missing } from './pages/Settings.tsx';

const PAGES = { formats:['Format Lab',Formats], overview: ['Overview', Overview], channels: ['Channels', Channels], studio:['Studio',Studio], categories: ['Categories', Categories], queue: ['Queue', Queue], trends: ['Trends', Trends], clips: ['Clips', Clips], campaigns: ['Campaigns', Campaigns], money: ['Money', Money], learning: ['Learning', Learning], settings: ['Settings', Settings] } as const;
type PageName = keyof typeof PAGES;
const fromHash = (): PageName => { const h = location.hash.slice(1); return h in PAGES ? (h as PageName) : 'formats'; };

function App() {
  const [s, setS] = useState<State | null>(null), [offline, setOffline] = useState(''), [page, setPage] = useState(fromHash), [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  const refresh = useCallback(async () => { try { setS(await fetchState()); setOffline(''); } catch (e) { setOffline((e as Error).message); } }, []);
  useEffect(() => { void refresh(); const t = setInterval(() => { if (!document.hidden) void refresh(); }, 5000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => { const f = () => { setPage(fromHash()); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { document.querySelector('.rail [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [page, s === null]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.bad ? 8000 : 3500); return () => clearTimeout(t); }, [toast]);
  const say = useCallback((text: string, bad = false) => setToast({ text, bad }), []);
  const act = useCallback(async (path: string, body?: unknown, done?: string) => {
    try { await post(path, body); await refresh(); if (done) say(done); return true; } catch (e) { say((e as Error).message, true); return false; }
  }, [refresh, say]);
  const desk = useMemo(() => (s ? { s, act, say } : null), [s, act, say]);

  if (!desk || !s) return <p className="boot">{offline ? `Can't reach the app: ${offline}` : 'Starting up'}</p>;
  const Page = PAGES[page][1], waiting = s.videos.filter((v) => v.status === 'review').length;
  const due = (go: string) => s.todos.filter((t) => t.go === go).length, needs = missing(s), on = s.settings.autopilot;
  const badge: Partial<Record<PageName, number>> = { formats:s.previews.filter(p=>p.status==='review'||p.status==='approved').length, queue: waiting, campaigns: due('campaigns'), clips: due('clips'), money: due('money'), channels: s.channels.filter((c) => c.problem).length };
  return <DeskContext.Provider value={desk}>
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <p className="brand">Master Control</p>
        <ul>{(Object.keys(PAGES) as PageName[]).map((p) => <li key={p}><a href={`#${p}`} aria-current={p === page ? 'page' : undefined}>{PAGES[p][0]}{badge[p] ? <span className="badge" aria-label={`${badge[p]} waiting`}>{badge[p]}</span> : null}</a></li>)}</ul>
        <div className="master">
          <button className="switch" role="switch" aria-checked={on} aria-label="Autopilot" onClick={() => act('settings', { autopilot: !on }, on ? 'Autopilot is off. Nothing will be made or posted.' : 'Autopilot is on.')}><span /></button>
          <p><b>Autopilot {on ? 'on' : 'off'}</b>{on ? (needs.length && !s.demo ? <a href="#settings">Waiting for {needs[0]}</a> : <span>{s.running.includes('produce') ? 'Making a video' : 'Watching the clock'}</span>) : <span>Nothing gets posted</span>}</p>
        </div>
      </nav>
      <main>
        {s.demo && <p className="banner">Demo data. Every channel and number here is invented. Run npm start for the real thing.</p>}
        {offline && <p className="banner bad" role="alert">Lost contact with the app. Is it still running? Showing the last known state.</p>}
        <Page />
      </main>
      <div className="toast-area" aria-live="polite">{toast && <div className={`toast ${toast.bad ? 'bad' : ''}`}>{toast.text}</div>}</div>
    </div>
  </DeskContext.Provider>;
}
createRoot(document.getElementById('root')!).render(<App />);
