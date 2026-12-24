import { useState } from 'react';
import { num, useDesk } from '../api.ts';
import { EffectPlot } from '../charts.tsx';
import { Act, Empty, Panel } from '../ui.tsx';

const TITLES: Record<string, string> = { format: 'Format', hook: 'Opening line', length: 'Length', slot: 'Time of day', source: 'Streamer', framing: 'Framing', lead: 'Start of the clip', headline: 'On-screen headline' };
export function Learning() {
  const { s } = useDesk(), [kind, setKind] = useState<'trends' | 'clips'>('trends'), { playbook } = s.learning, { dimensions, samples } = kind === 'clips' ? s.learning.clips : s.learning;
  const best = Object.values(dimensions).map((r) => r[0]).filter((r) => r.verdict === 'winner'), power = best.reduce((n, b) => n + b.mean, 0);
  return <>
    <header className="top"><h1>{best.length ? `${best.map((b) => b.arm).join(', ')}` : 'Still finding out what works'}</h1>
      <p>{best.length ? `The winning recipe after ${num(samples)} finished ${kind === 'clips' ? 'clips' : 'videos'}. Together these choices do about ${Number((10 ** power).toFixed(1))} times as well as an average mix.` : `${samples} finished ${kind === 'clips' ? 'clip' : 'video'}${samples === 1 ? '' : 's'} so far. A choice needs at least six before it can win or be retired.`}</p></header>
    <Panel title="Preview decisions" side={s.learning.editorial.length>0?<Act path="format/reset" confirm="Clear your preview preferences? Published videos and analytics are kept.">Reset preferences</Act>:undefined}>
    <p>Format Lab uses your last 300 decisions on real recordings. Streamer preferences only adjust close choices. After four 72-hour observations across two formats, choose a channel in Format Lab to try its leading example.</p>
    {s.learning.editorial.length>0?<ul className="lines">{s.learning.editorial.map(v=><li key={v.category+v.feature}><b>{v.category} · {s.sources.find(x=>x.kind+':'+x.ext_id===v.feature)?.name??v.feature}</b><span>{v.approved} approved · {v.rejected} rejected</span></li>)}</ul>:<Empty>Review an original recording to start. Demos and failed renders are excluded.</Empty>}</Panel>
    <div className="filters"><div className="seg" role="group" aria-label="Learning from">{([['trends', 'Trend videos'], ['clips', 'Clips']] as const).map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div></div>
    <div className="learn-grid">{Object.entries(dimensions).map(([d, rows]) => <Panel key={d} title={TITLES[d]}><EffectPlot rows={rows} /></Panel>)}</div>
    <div className="cols">
      <Panel title="Playbook" side={<Act path="run/reflect" done="Rewriting the playbook">Rewrite now</Act>}>{playbook.length ? <ul className="playbook">{playbook.map((p) => <li key={p}>{p}</li>)}</ul> : <Empty>After 12 finished videos, Claude compares the best with the worst each day and writes down what to repeat. Every new trend script follows it.</Empty>}</Panel>
      <Panel title="How it decides"><div className="prose"><p>Each video is scored three days after posting on what it earned: ad revenue, plus a small value for each new subscriber. Before monetization, views stand in for revenue. Trend videos and clips are learned apart, because what works for one says little about the other.</p>
        <p>Scores are compared with the same channel's usual result, so a small channel's hit counts as much as a big one's.</p>
        <p>The lab keeps trying everything. Growth channels start from what all channels learned, lean toward winners, and drop retired choices. In the charts above, 1x is the average choice and the faint bar is the likely range.</p></div></Panel>
    </div>
  </>;
}
