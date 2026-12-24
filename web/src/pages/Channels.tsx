import { useState } from 'react';
import { money, num, pct, post, useDesk, when, type Channel } from '../api.ts';
import { Spark } from '../charts.tsx';
import { Act, channelLine, Dot, Empty, Field, Meter, Panel } from '../ui.tsx';
import { nextStep } from './Overview.tsx';
import { VOICES } from '../../../server/voices.ts';
import { CATEGORY } from './Categories.tsx';

type Draft = Pick<Channel, 'name' | 'export_only' | 'role' | 'niche' | 'persona' | 'mode' | 'per_day' | 'categories' | 'voice'>;
function Form({ start, submit, label }: { start: Draft; submit: (d: Draft) => Promise<unknown>; label: string }) {
  const [d, set] = useState(start), needsNiche = d.categories.includes('trends') || d.categories.includes('long'), up = (p: Partial<Draft>) => set({ ...d, ...p });
  return <form className="grid-form" onSubmit={(e) => { e.preventDefault(); void submit(d); }}>
    <label className="field">Profile name<input required value={d.name} maxLength={80} onChange={e=>up({name:e.target.value})}/></label>
    <label className="inline"><input type="checkbox" checked={!!d.export_only} onChange={e=>up({export_only:+e.target.checked})}/> Local export only</label>
    <fieldset className="field wide"><legend>Makes</legend><div className="row">{(Object.keys(CATEGORY) as (keyof typeof CATEGORY)[]).map((k) => <label key={k} className="pill"><input type="checkbox" checked={d.categories.includes(k)} onChange={(e) => up({ categories: e.target.checked ? [...d.categories, k] : d.categories.filter((x) => x !== k) })} />{CATEGORY[k].name}</label>)}</div></fieldset>
    <Field label={needsNiche ? 'Niche' : 'Niche (optional)'} hint="Use Gaming for game research and authorized clips, Global for all feeds, or enter story keywords.">{(id) => <input id={id} value={d.niche} required={needsNiche} maxLength={80} placeholder="everyday science" onChange={(e) => up({ niche: e.target.value })} />}</Field>
    <Field label="Role" hint="The lab tests ideas first. Growth channels use what worked.">{(id) => <select id={id} value={d.role} onChange={(e) => up({ role: e.target.value as Draft['role'] })}><option value="growth">Growth channel</option><option value="lab">Experiment lab</option></select>}</Field>
    <Field label="Character" hint="Who is talking? Give each channel its own, so they don't read as copies.">{(id) => <textarea id={id} value={d.persona} maxLength={600} rows={2} placeholder="Dry lab tech who loves a clean demo" onChange={(e) => up({ persona: e.target.value })} />}</Field>
    <Field label="Spoken voice" hint="Free, and made on this computer.">{(id) => <select id={id} value={d.voice} onChange={(e) => up({ voice: e.target.value })}><option value="">Picked for you</option>{Object.entries(VOICES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
    <Field label="Control">{(id) => <select id={id} value={d.mode} onChange={(e) => up({ mode: e.target.value as Draft['mode'] })}><option value="autopilot">Autopilot: posts by itself</option><option value="review">Review: you approve each video</option><option value="paused">Paused</option></select>}</Field>
    <Field label="Shorts per day">{(id) => <select id={id} value={d.per_day} onChange={(e) => up({ per_day: Number(e.target.value) })}>{[0, 1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select>}</Field>
    <div className="form-end"><button className="btn primary">{label}</button></div>
  </form>;
}

function Row({ c }: { c: Channel }) {
  const { s, act } = useDesk(), [open, setOpen] = useState(false), { fan, ads, upkeep, stage } = c.progress, color = `var(--ch${c.color})`;
  const paths = (t: typeof ads) => <>
    <Meter label="Subscribers" value={Math.min(1, c.subs / t.need.subs)} detail={`${num(c.subs)} of ${num(t.need.subs)}`} color={color} />
    <Meter label="Engaged views, 90 days (estimate)" value={Math.min(1, c.shorts_views_90d / t.need.shortsViews)} detail={`${num(c.shorts_views_90d)} of ${num(t.need.shortsViews)}`} color={color} />
    <Meter label="or watch hours, one year" value={Math.min(1, c.watch_hours_365d / t.need.watchHours)} detail={`${num(c.watch_hours_365d)} of ${num(t.need.watchHours)}`} color={color} />
  </>;
  const [checking,setChecking]=useState(false);
  async function checkConnection(){
    setChecking(true);
    try{
      const info=await post<{name:string;id:string}>('channels/'+c.id+'/check');
      window.alert(info.name+' ('+info.id+') — Channel identity and Analytics access verified. Upload access remains untested.');
    }catch(e){window.alert((e as Error).message)}finally{setChecking(false)}
  }
  return <article className="channel">
    <header><h2><Dot color={c.color} />{c.name}</h2><p>{channelLine(c)}. {c.categories.length ? c.categories.map((k) => CATEGORY[k].name).join(', ') : 'No category'}{c.handle && <span className="soft"> {c.handle}</span>}</p><span className={`mode m-${c.mode}`}>{c.export_only ? (c.mode==='paused'?'Paused':'Local export') : !c.linked ? 'Not linked' : c.problem ? 'Stopped' : { autopilot: 'On autopilot', review: 'You review', paused: 'Paused' }[c.mode]}</span></header>
    {c.linked&&<p className="soft">{c.handle} · {c.yt_id} <button className="btn quiet" disabled={checking} onClick={checkConnection}>{checking?'Checking…':'Check connection'}</button></p>}
    {c.linked&&!!c.export_only&&<p className="notice">Uploads are disabled. Turn off Local export only in Edit when ready.</p>}
    {c.problem && <p className="notice bad">{c.problem} <a className="btn primary" href={`/oauth/start/${c.id}`}>Reconnect</a></p>}
    {!c.linked?<p className="soft">{c.export_only?'Export-only profile. Open Studio to make a local draft.':'Link a channel to sync its analytics.'}</p>:<div className="channel-body">
      <dl className="facts"><div><dt>Ad revenue recorded here</dt><dd>{c.revenue_known===0?'Unavailable':c.monetized ? money(c.revenue_total) : 'Not monetized'}</dd></div><div><dt>Views, 30 days</dt><dd>{num(c.views30)}</dd></div><div><dt>New subscribers, 30 days</dt><dd>{num(c.subs30)}</dd></div><Spark values={c.spark} color={c.color} /></dl>
      <div className="tiers"><p className="soft">Estimates only. Confirm qualified views and eligibility in YouTube Studio → Earn.</p>
        {stage === 'earning' ? <section><h3>Monetized{c.monetized_at ? ` ${when(c.monetized_at, s.now)}` : ''}</h3>
          <Meter label="Engaged views, 90 days (estimate)" value={Math.min(1, c.shorts_views_90d / 10e6)} detail={`${num(c.shorts_views_90d)} of 10M`} color={color} />
          <p className="soft">{upkeep ? 'YouTube checks this every month. Below 10M, Shorts ad money pauses until you are back above it.' : 'From 1 February 2027, Shorts ad money needs 10M views in the last 90 days, checked every month.'} Ads on long videos keep paying either way.</p></section>
          : <><section><h3>Fan funding <b>{pct(fan.pct)}</b></h3>{paths(fan)}</section><section><h3>Ads <b>{pct(ads.pct)}</b></h3>{paths(ads)}</section></>}
      </div>
    </div>}
    <footer><p>{nextStep(c)}{c.last_sync && <span className="soft"> Updated {when(c.last_sync, s.now)}</span>}</p>
      <div>{!c.linked && <a className="btn primary" href={`/oauth/start/${c.id}`}>Link YouTube</a>}<button className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Edit'}</button></div></footer>
    {open && <div className="drawer"><Form start={c} label="Save changes" submit={async (d) => { if (await act(`channels/${c.id}`, { name:d.name,export_only:!!d.export_only,niche: d.niche, role: d.role, persona: d.persona, mode: d.mode, per_day: d.per_day, categories: d.categories, voice: d.voice }, 'Changes saved')) setOpen(false); }} />
      <div className="row"><Act path={`channels/${c.id}`} body={{ monetized: !c.monetized }} done="Saved">{c.monetized ? 'Mark as not monetized' : 'Mark as monetized'}</Act>
        {c.linked ? <Act path={`channels/${c.id}/unlink`} kind="danger" done="Channel unlinked" confirm={`Unlink ${c.name}? Queued releases return to review. Learning snapshots are cleared. An upload already in progress may finish.`}>Unlink</Act>
          : <Act path={`channels/${c.id}/remove`} kind="danger" done="Channel removed" confirm={`Remove ${c.name} and its history from this app? Nothing changes on YouTube.`}>Remove</Act>}</div></div>}
  </article>;
}

export function Channels() {
  const { s, say,act } = useDesk(), [query,search]=useState(''), [order,sort]=useState('default'), [adding, setAdding] = useState(false), ready = s.settings.googleClientId && s.settings.googleClientSecret, hasLab = s.channels.some((c) => c.role === 'lab');
  return <>
    <header className="top with-action"><h1>Channels</h1><div className="row"><Act path="run/sync" done="Refreshing from YouTube">Refresh now</Act>{s.channels.length < 20 && <button className="btn primary" onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Add a channel'}</button>}</div></header>
    {!s.demo&&<Panel title="First connection">
      <p>{ready?'Google credentials saved. Link one profile in Review mode.':'Add your Google client ID and secret in Settings.'} Use this exact redirect URI in Google Cloud.</p>
      <code>{s.redirect}</code>
      <p className="soft">After linking, check the channel ID and use Check connection. Keep the first upload private and confirm it in YouTube Studio.</p>
      {s.settings.autopilot&&<p className="notice">Autopilot is on. <Act path="settings" body={{autopilot:false}} done="Autopilot paused">Pause autopilot</Act></p>}
      {!ready&&<a href="#settings">Open Settings</a>}
    </Panel>}
    {adding && <Panel title={hasLab ? 'Add a growth channel' : 'Add your lab channel'}>
      <Form label="Create profile" start={{name:'Channel '+(s.channels.length+1),export_only:1,role:hasLab?'growth':'lab',niche:'Gaming',persona:'',mode:'review',per_day:1,voice:'',categories:[]}} submit={async d=>{
        if(!d.export_only&&!ready&&!s.demo){say('Set up Google in Settings or select local export.',true);return}
        if(await act('channels',{...d,export_only:!!d.export_only},'Profile created'))setAdding(false);
      }}/>
    </Panel>}
    <div className="filters"><input type="search" aria-label="Filter profiles" placeholder="Name, niche or mode" value={query} onChange={e=>search(e.target.value)}/><select aria-label="Order profiles" value={order} onChange={e=>sort(e.target.value)}><option value="default">Lab first</option><option value="views">Views this month</option><option value="subs">Subscribers</option><option value="money">Revenue this month</option></select></div>
    {s.channels.length ? s.channels.filter(c=>[c.name,c.niche,c.handle,c.mode,c.export_only?'local':'',c.monetized?'earning':'building'].join(' ').toLowerCase().includes(query.toLowerCase())).sort((a,b)=>order==='views'?b.views30-a.views30:order==='subs'?b.subs-a.subs:order==='money'?b.revenue30-a.revenue30:0).map((c) => <Row key={c.id} c={c} />) : !adding && <Panel><Empty>No channels yet. Start with the lab channel, then add up to nineteen growth channels, each with a different niche.</Empty></Panel>}
  </>;
}
