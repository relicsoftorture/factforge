import { useState, type FormEvent } from 'react';
import { day, money, num, useDesk, type State } from '../api.ts';
import { INCOME, type IncomeSource } from '../../../server/earning.ts';
import { Act, ChannelName, Empty, Field, Panel } from '../ui.tsx';

type Pay = State['money']['pay'][number];
const cents = (n: number) => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;

/** One row per way of being paid, drawn to the same scale, so the gap speaks for itself. */
function Worth({ pay }: { pay: Pay[] }) {
  const top = Math.max(...pay.map((p) => p.value));
  return <ul className="worth">{[...pay].sort((a, b) => b.value - a.value).map((p) => <li key={p.key}>
    <h3>{p.name}<small>{p.measured ? 'Your own figure' : p.key === 'campaigns' ? 'Best rate you accepted' : 'Assumed until you have your own'}</small></h3>
    <div className="worth-track"><div className={p.measured ? 'worth-bar' : 'worth-bar guess'} style={{ width: `max(4px, ${(p.value / top) * 100}%)` }} /></div>
    <p><b>{cents(p.value)}</b><small>{num(100_000 / p.value)} views to make $100</small></p>
  </li>)}</ul>;
}

function Offers() {
  const { s, act } = useDesk(), empty = { name: '', url: '', pitch: '', niche: '' }, [adding, setAdding] = useState(false), [d, set] = useState(empty), { offers } = s.money;
  const niches = [...new Set(s.channels.map((c) => c.niche).filter(Boolean))];
  const save = async (e: FormEvent) => { e.preventDefault(); if (await act('offers', d, 'Offer added')) { set(empty); setAdding(false); } };
  return <Panel title="Affiliate offers" side={<button className="btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Add an offer'}</button>}>
    {adding && <form className="grid-form" onSubmit={save}>
      <Field label="Product">{(id) => <input id={id} required maxLength={100} value={d.name} onChange={(e) => set({ ...d, name: e.target.value })} />}</Field>
      <Field label="Your affiliate link" hint="Starts with https://">{(id) => <input id={id} type="url" pattern="https://.*" required value={d.url} onChange={(e) => set({ ...d, url: e.target.value })} />}</Field>
      <Field label="What it's for" hint="One line beside the link. Keep it true: don't say you use it if you don't.">{(id) => <input id={id} maxLength={160} value={d.pitch} placeholder="See it for yourself with a pocket thermometer" onChange={(e) => set({ ...d, pitch: e.target.value })} />}</Field>
      <Field label="Niche" hint="A link that has nothing to do with the video rarely sells.">{(id) => <select id={id} value={d.niche} onChange={(e) => set({ ...d, niche: e.target.value })}><option value="">Any channel</option>{niches.map((n) => <option key={n}>{n}</option>)}</select>}</Field>
      <div className="form-end"><button className="btn primary">Add offer</button></div></form>}
    {offers.length ? <ul className="lines">{offers.map((o) => <li key={o.id} className="offer"><span><b>{o.name}</b><small>{o.niche || 'Any channel'}{o.active ? '' : '. Paused'}</small></span><span className="n">{money(o.earned)}<small>earned</small></span><span className="n">{num(o.views)}<small>views on {o.videos} {o.videos === 1 ? 'video' : 'videos'}</small></span>
      <span className="row"><Act kind="quiet" path={`offers/${o.id}`} body={{ active: !o.active }} done={o.active ? 'Paused' : 'In use again'}>{o.active ? 'Pause' : 'Use again'}</Act><Act kind="quiet" path={`offers/${o.id}/remove`} done="Offer removed" confirm={`Remove ${o.name}? Videos already posted keep the link. Money it earned stays counted.`}>Remove</Act></span></li>)}</ul>
      : !adding && <Empty>No offers yet. Join a programme that fits a channel's niche, then add your link. The app puts it in the description of matching long videos, labelled as a paid link.</Empty>}
  </Panel>;
}

function Income() {
  const { s, act } = useDesk(), blank = { day: s.now.slice(0, 10), source: 'affiliate' as IncomeSource, amount: '', channel_id: 0, offer_id: 0, note: '' }, [adding, setAdding] = useState(false), [d, set] = useState(blank), { income, bySource, offers } = s.money;
  const save = async (e: FormEvent) => { e.preventDefault(); if (await act('income', { ...d, amount: Number(d.amount), channel_id: d.channel_id || null, offer_id: (d.source === 'affiliate' && d.offer_id) || null }, 'Income saved')) { set({ ...blank, source: d.source }); setAdding(false); } };
  return <Panel title="Other income" side={<button className="btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Add income'}</button>}>
    {adding && <form className="grid-form" onSubmit={save}>
      <Field label="From">{(id) => <select id={id} value={d.source} onChange={(e) => set({ ...d, source: e.target.value as IncomeSource })}>{Object.entries(INCOME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
      <Field label="Amount ($)">{(id) => <input id={id} type="number" required min={0.01} step={0.01} value={d.amount} onChange={(e) => set({ ...d, amount: e.target.value })} />}</Field>
      <Field label="Day">{(id) => <input id={id} type="date" required value={d.day} onChange={(e) => set({ ...d, day: e.target.value })} />}</Field>
      {d.source === 'affiliate' && offers.length > 0 && <Field label="Offer">{(id) => <select id={id} value={d.offer_id} onChange={(e) => set({ ...d, offer_id: Number(e.target.value) })}><option value={0}>Not sure</option>{offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}</Field>}
      <Field label="Channel">{(id) => <select id={id} value={d.channel_id} onChange={(e) => set({ ...d, channel_id: Number(e.target.value) })}><option value={0}>All of them</option>{s.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>
      <Field label="Note">{(id) => <input id={id} maxLength={200} value={d.note} onChange={(e) => set({ ...d, note: e.target.value })} />}</Field>
      <div className="form-end"><button className="btn primary">Save income</button></div></form>}
    {income.length ? <><p className="sums">{bySource.map((x) => <span key={x.source}><b>{money(x.total)}</b> {INCOME[x.source]}</span>)}</p>
      <ul className="lines ledger">{income.map((x) => <li key={x.id}><time>{day(x.day)}</time><span><b>{INCOME[x.source as IncomeSource]}</b><small>{offers.find((o) => o.id === x.offer_id)?.name ?? x.note}</small></span><span><ChannelName id={x.channel_id} /></span><span className="n">{money(x.amount)}</span><Act kind="quiet" path={`income/${x.id}/remove`} done="Removed" confirm="Remove this entry?">Remove</Act></li>)}</ul></>
      : !adding && <Empty>YouTube ads and campaigns count themselves. Add money from affiliate programmes, fan funding or sponsors here.</Empty>}
  </Panel>;
}

function NetGoal(){
 const key='net-'+new Date().toISOString().slice(0,7);
 const [n,set]=useState(localStorage.getItem(key)??'');
 return <div className="row"><input aria-label="Monthly net euros" placeholder="Net EUR" type="number" min="0" value={n} onChange={e=>{set(e.target.value);localStorage.setItem(key,e.target.value)}}/><b>{n?Math.round(Number(n)/20)+'% of goal':'No amount entered'}</b></div>
}
export function Money() {
  const { s, act } = useDesk(), { pay, moves, longShorts } = s.money, { ads, paid, other } = s.totals, waiting = longShorts.filter((x) => !x.related_at);
  return <>
    <header className="top"><h1>{ads + paid + other > 0 ? `${money(ads + paid + other)} earned so far` : 'Nothing earned yet'}</h1><p>{money(ads)} from YouTube ads, {money(paid)} from campaigns and {money(other)} from everything else.</p></header>
    <Panel title="Monthly take-home goal"><p>€2,000 · YouTube only</p><p className="soft">YouTube reports here use USD. Enter actual net euros received after tax for the month. Stored on this device only.</p><NetGoal/></Panel>
    <Panel title="What 1,000 views are worth"><Worth pay={pay} />
      <p className="soft prose">A Short is how people find you. A long video is where a view pays. That's why a topic only becomes a long video after a Short on it beats the channel's normal views by half.</p></Panel>
    <Panel title="Do next">{moves.length ? <ol className="moves">{moves.map((m) => <li key={m.key}><div><h3>{m.title}</h3><p>{m.why}</p></div><span className="row">
      {m.link && <a className="btn" href={m.link} target="_blank" rel="noreferrer">{m.link.includes('studio.') ? 'Open YouTube Studio' : 'How to do it'}</a>}
      {m.go && m.go !== 'money' && <a className="btn" href={`#${m.go}`}>Go to {m.go[0].toUpperCase() + m.go.slice(1)}</a>}
      {m.tick && <button className="btn quiet" onClick={() => void act('settings', { doneMoves: [...s.settings.doneMoves, m.key] }, 'Ticked off')}>I've done this</button>}</span></li>)}</ol>
      : <Empty>Nothing left to set up. More money now comes from more views.</Empty>}</Panel>
    {waiting.length > 0 && <Panel title="Point these Shorts at their long videos"><p className="soft prose">YouTube has no way for an app to do this. In YouTube Studio, open the Short, choose Related video, and pick the long one.</p>
      <ul className="lines pairs">{waiting.map((x) => <li key={x.id}><span><b>{x.short}</b><small>Short on <ChannelName id={x.channel_id} /></small></span><span><b>{x.title}</b><small>Long video</small></span><span className="row">{!s.demo && <a className="btn" href={`https://studio.youtube.com/video/${x.short_id}/edit`} target="_blank" rel="noreferrer">Open the Short</a>}<Act path={`videos/${x.id}/related`} done="Linked">Done</Act></span></li>)}</ul></Panel>}
    <Offers /><Income />
  </>;
}
