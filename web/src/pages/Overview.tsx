import { useState } from 'react';
import { money, num, pct, RULE_CHANGE, useDesk, when, type Channel } from '../api.ts';
import { DailyChart } from '../charts.tsx';
import { ChannelName, Empty, Panel } from '../ui.tsx';

export function nextStep(c: Channel): string {
  if (c.export_only) return 'Local export only';
  if (!c.linked) return 'Not linked to YouTube';
  if (c.problem) return c.problem;
  const { stage, ads, fan, upkeep } = c.progress;
  if (stage === 'earning') return upkeep && upkeep.pct < 1 ? `Shorts ads need ${num(upkeep.need - upkeep.have)} more views in 90 days` : `${money(c.revenue30)} from ads in 30 days`;
  if (stage === 'ads-ready') return 'Check ad eligibility in Studio';
  if (stage === 'fan-ready') return `Check fan funding in Studio. ${gap(c, ads)} for ads`;
  return `${gap(c, fan)} for fan funding`;
}
function gap(c: Channel, t: Channel['progress']['ads']): string {
  if (t.limiting === 'subs') return `${num(t.need.subs - c.subs)} subscribers to go`;
  if (t.limiting === 'uploads') return `${t.need.uploads - c.uploads_90d} uploads to go`;
  if (c.watch_hours_365d / t.need.watchHours > c.shorts_views_90d / t.need.shortsViews) return `${num(t.need.watchHours - c.watch_hours_365d)} watch hours to go`;
  return `${num(t.need.shortsViews - c.shorts_views_90d)} views to go`;
}

function Monitor({ c }: { c: Channel }) {
  const earning = c.progress.stage === 'earning', level = earning ? (c.progress.upkeep?.pct ?? 1) : c.progress.ads.pct;
  return <li className="monitor"><a href="#channels" aria-label={`${c.name}. ${earning ? 'Monetized' : `${pct(level)} of the way to ads`}. ${nextStep(c)}`}>
    <div className={`screen ${c.mode === 'paused' || !c.linked ? 'off' : ''}`}>
      <div className="fill" style={{ height: `${level * 100}%`, background: `var(--ch${c.color})` }} />
      <div className="gauge" style={{ bottom: `clamp(6px, calc(${level * 100}% - 20px), calc(100% - 50px))` }}>{earning ? <b>Earning</b> : <><b>{pct(level)}</b><span>to ads</span></>}</div>
    </div>
    <h3>{c.name}</h3>
    <p>{nextStep(c)}</p>
    {!earning && c.linked && c.progress.ads.pct < 1 && <p className="soft">{c.forecast ? `About ${c.forecast.days} days at this pace` : 'Not reachable at this pace yet'}</p>}
  </a></li>;
}

export function Overview() {
  const { s } = useDesk(), [view, setView] = useState<'revenue' | 'views'>(s.totals.last30.revenue > 0 ? 'revenue' : 'views');
  const { last30, prior30, paid, pending, other30 } = s.totals, change = prior30.revenue > 0 ? last30.revenue / prior30.revenue - 1 : null;
  const rush = s.channels.filter((c) => c.progress.stage === 'ads-ready' && s.now < RULE_CHANGE);
  const spots = Array.from({ length: Math.max(0, 6 - s.channels.length) });
  return <>
    <header className="top">
      <h1>{last30.revenue + paid > 0 ? <>{money(last30.revenue)} from ads in the last 30 days</> : 'No earnings yet'}</h1>
      <p>{change !== null && <>{change >= 0 ? 'Up' : 'Down'} {Math.abs(Math.round(change * 100))}% on the 30 days before. </>}
        {paid + pending > 0 && <>Campaigns have paid {money(paid)}, with about {money(pending)} still to come. </>}
        {other30 > 0 && <>Affiliate links and other sources brought in {money(other30)}. </>}
        {num(last30.views)} views across {s.channels.length} {s.channels.length === 1 ? 'channel' : 'channels'}.</p>
    </header>
    {rush.length > 0 && <p className="notice"><b>Check Studio eligibility.</b> {rush.map((c) => c.name).join(' and ')} {rush.length > 1 ? 'qualify' : 'qualifies'} for an eligibility check based on estimated views. From that date new applicants need 20 million Shorts views in 90 days instead of 10 million.</p>}
    <ul className="wall" aria-label="Progress to monetization">
      {s.channels.map((c) => <Monitor key={c.id} c={c} />)}
      {spots.map((_, i) => <li className="monitor" key={i}><a href="#channels"><div className="screen off empty-screen">{i === 0 && <span>Link a channel</span>}</div><h3>Empty place</h3></a></li>)}
    </ul>
    <div className="cols">
      <Panel title="Needs you">
        {s.todos.length ? <ul className="todo">{s.todos.slice(0, 8).map((t) => <li key={t.kind + t.id}><a href={`#${t.go}`}>{t.text}</a>{t.due && <time className={t.kind === 'submit' && t.due < s.now ? 'late' : ''}>{t.kind === 'submit' && t.due < s.now ? 'overdue' : when(t.due, s.now)}</time>}</li>)}</ul>
          : <Empty>{s.channels.some(c=>c.export_only)?<a href="#studio">Make a sourced draft in Studio</a>:s.channels.some((c) => c.linked) ? 'Nothing. The channels are looking after themselves.' : <>Add your keys in <a href="#settings">Settings</a>, then link your lab channel.</>}</Empty>}
      </Panel>
      <Panel title="What happened">
        {s.events.length ? <ul className="feed" tabIndex={0} aria-label="Recent activity">{s.events.slice(0, 30).map((e) => <li key={e.id} className={`l-${e.level}`}><span><ChannelName id={e.channel_id} /> {e.message}</span><time>{when(e.at, s.now)}</time></li>)}</ul> : <Empty>Activity shows up here once a channel is linked.</Empty>}
      </Panel>
    </div>
    <Panel title="Last 90 days" side={<div className="seg" role="group" aria-label="Measure">{(['revenue', 'views'] as const).map((v) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v === 'revenue' ? 'Ad revenue' : 'Views'}</button>)}</div>}>
      <DailyChart data={s.daily.map((d) => ({ day: d.day, value: d[view] }))} format={view === 'revenue' ? money : num} label={view === 'revenue' ? 'Ad revenue per day' : 'Views per day'} />
    </Panel>
  </>;
}
