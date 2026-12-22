import { useState } from 'react';
import { money, num, useDesk, when } from '../api.ts';
import { Act, Empty, Panel, Verdict } from '../ui.tsx';

export function Trends() {
  const { s } = useDesk(), [view, setView] = useState<'live' | 'views' | 'money'>('live'), [niche, setNiche] = useState('');
  const niches = [...new Set(s.trends.map((t) => t.niche))].sort();
  const perView = (t: (typeof s.trends)[number]) => (t.videos ? t.views / t.videos : 0);
  const rows = s.trends.filter((t) => (!niche || t.niche === niche) && (view === 'live' ? t.live : t.videos > 0))
    .sort((a, b) => (view === 'live' ? (b.score??b.views_per_hour) - (a.score??a.views_per_hour) : view === 'views' ? perView(b) - perView(a) : (b.revenue ?? 0) - (a.revenue ?? 0)));
  return <>
    <header className="top with-action"><div><h1>Trends</h1><p>Feed stories, search results and your published videos.</p></div><Act path="run/trends" done="Searching for new trends">Search now</Act></header>
    <div className="filters"><div className="seg" role="group" aria-label="View">{([['live', 'Rising now'], ['views', 'Best for views'], ['money', 'Best for earnings']] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
      <label className="inline">Niche <select value={niche} onChange={(e) => setNiche(e.target.value)}><option value="">all</option>{niches.map((n) => <option key={n}>{n}</option>)}</select></label></div>
    <Panel>{rows.length ? <div className="scroll"><table className="trends"><thead><tr><th>Topic</th><th>Niche</th><th className="n">Signal</th><th>In your lab</th><th className="n">Your videos</th><th className="n">Views per video</th><th className="n">Ad revenue</th><th>Last seen</th></tr></thead>
      <tbody>{rows.map((t) => <tr key={t.id}><td><b>{t.topic}</b><small>{t.angle}</small></td><td>{t.niche}</td><td className="n"> {t.source?<a href={t.source} target="_blank" rel="noreferrer">{t.score!==null?'RSS · '+t.score+'/100':'Brief'}</a>:num(t.views_per_hour)+' / h'}{!!t.traffic&&<small>{num(t.traffic)}+ reported searches</small>}</td><td><Verdict v={t.status} /></td><td className="n">{t.videos}</td><td className="n">{t.videos ? num(perView(t)) : ''}</td><td className="n">{t.revenue ? money(t.revenue) : ''}</td><td>{when(t.last_seen, s.now)}</td></tr>)}</tbody></table></div>
      : <Empty>{view === 'live' ? 'No live trends. Create a profile and enable autopilot to start discovery.' : 'Your posted videos show up here by topic.'}</Empty>}</Panel>
  </>;
}
