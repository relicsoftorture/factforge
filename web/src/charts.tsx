import { useEffect, useRef, useState } from 'react';
import { chanceAboveNormal } from '../../server/learner.ts';
import { day, times, type State } from './api.ts';
import { Verdict } from './ui.tsx';

function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [w, set] = useState(600);
  useEffect(() => { const o = new ResizeObserver(([e]) => set(e.contentRect.width)); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return [ref, w] as const;
}
function niceMax(n: number): number { if (n <= 0) return 1; const p = 10 ** Math.floor(Math.log10(n)); return [1, 2, 2.5, 5, 10].find((m) => m * p >= n)! * p; }

export function DailyChart({ data, format, label }: { data: { day: string; value: number }[]; format: (n: number) => string; label: string }) {
  const [ref, w] = useWidth(), [at, setAt] = useState<number | null>(null);
  const h = 220, left = 52, bottom = 24, top = 10, max = niceMax(Math.max(...data.map((d) => d.value)));
  const x = (i: number) => left + (i / Math.max(1, data.length - 1)) * (w - left - 8), y = (v: number) => top + (1 - v / max) * (h - top - bottom);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.value).toFixed(1)}`).join('');
  const point = at === null ? null : data[at];
  const move = (px: number) => setAt(Math.max(0, Math.min(data.length - 1, Math.round(((px - left) / (w - left - 8)) * (data.length - 1)))));
  return <div className="chart" ref={ref}>
    <svg width={w} height={h} role="img" tabIndex={0} aria-label={`${label}, last ${data.length} days. Use the arrow keys to read each day.`}
      onPointerMove={(e) => move(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
      onKeyDown={(e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); setAt(Math.max(0, Math.min(data.length - 1, (at ?? data.length - 1) + d))); } }}>
      {[0, 0.5, 1].map((t) => <g key={t}><line x1={left} x2={w - 8} y1={y(max * t)} y2={y(max * t)} className="grid" /><text x={left - 8} y={y(max * t) + 4} textAnchor="end">{format(max * t)}</text></g>)}
      {[0, 0.5, 1].map((t) => { const i = Math.round(t * (data.length - 1)); return <text key={t} x={x(i)} y={h - 5} textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'}>{day(data[i].day)}</text>; })}
      <path d={`${line}L${x(data.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} className="area" /><path d={line} className="line" />
      {point && <><line x1={x(at!)} x2={x(at!)} y1={top} y2={y(0)} className="cross" /><circle cx={x(at!)} cy={y(point.value)} r="5" className="mark" /></>}
    </svg>
    {point && <div className="tip" style={{ left: Math.min(Math.max(x(at!), 60), w - 60) }} role="status"><b>{format(point.value)}</b>{day(point.day)}</div>}
  </div>;
}

/** Each row: best estimate and the range it probably sits in, against the average choice. */
export function EffectPlot({ rows }: { rows: State['learning']['dimensions'][string] }) {
  const span = 0.8, x = (v: number) => 50 + (Math.max(-span, Math.min(span, v)) / span) * 50;
  return <div className="effects">
    {rows.map((r) => {
      const lo = r.mean - 1.28 * r.sd, hi = r.mean + 1.28 * r.sd;
      return <div className={`effect e-${r.verdict}`} key={r.arm} tabIndex={0} aria-label={`${r.arm}: ${times(r.mean)} the average choice, ${r.n} videos`}>
        <span className="effect-name">{r.arm}</span>
        <span className="effect-plot" aria-hidden><i className="zero" />{r.n > 0 && <><i className="range" style={{ left: `${x(lo)}%`, width: `${x(hi) - x(lo)}%` }} /><i className="est" style={{ left: `${x(r.mean)}%` }} /></>}</span>
        <span className="effect-num">{r.n ? times(r.mean) : ''}</span><Verdict v={r.verdict} />
        {r.n > 0 && <span className="tip" role="tooltip"><b>{Math.round(chanceAboveNormal(r) * 100)}% sure it beats average</b>{r.n} videos, likely {times(lo)} to {times(hi)}</span>}
      </div>;
    })}
    <div className="effect axis" aria-hidden><span /><span className="effect-plot"><b style={{ left: `${x(-0.602)}%` }}>¼x</b><b style={{ left: `${x(-0.301)}%` }}>½x</b><b style={{ left: '50%' }}>1x</b><b style={{ left: `${x(0.301)}%` }}>2x</b><b style={{ left: `${x(0.602)}%` }}>4x</b></span></div>
  </div>;
}

export function Spark({ values, color }: { values: number[]; color: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  return <svg className="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden><path d={values.map((v, i) => `${i ? 'L' : 'M'}${(i / (values.length - 1)) * 100} ${26 - (v / max) * 24}`).join('')} style={{ stroke: `var(--ch${color})` }} /></svg>;
}
