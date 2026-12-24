import { useState } from 'react';
import { day, hms, money, num, post, useDesk, when, type Moment, type Source, type Vod } from '../api.ts';
import { Act, Empty, Field, Panel } from '../ui.tsx';

const SIGNAL: Record<string, string> = { marked: 'you marked it', clips: 'viewers clipped it', comments: 'timestamped in comments', chapters: 'chapter', loud: 'loud reaction', scene:'visual cut' };
const at = (url: string | null, s: number) => (url ? `${url}${url.includes('?') ? '&' : '?'}t=${Math.floor(s)}s` : null);
const tag = (m: Moment, v: Vod) => (m.video ? { published: 'Posted', rejected: 'Dropped', failed: 'Failed' }[m.video] ?? 'In the queue' : m.status === 'picked' ? 'Keeping' : m.status === 'skipped' ? 'Skipped' : v.dug_at ? 'Your call' : 'Found');

function AddStreamer() {
  const { s, say, act } = useDesk(), [d, set] = useState({ url: '', allowed: false, note: '', campaign_id: null as number | null }), [busy, setBusy] = useState(false);
  const camps = s.campaigns.filter((c) => c.status === 'accepted');
  return <form className="grid-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await act('sources', d, 'Following. Looking through recent streams now')) set({ url: '', allowed: false, note: '', campaign_id: null }); setBusy(false); }}>
    <Field label="Channel link" hint="The YouTube channel where full streams are uploaded, or a Twitch channel.">{(id) => <input id={id} required maxLength={300} value={d.url} placeholder="youtube.com/@channel or twitch.tv/name" onChange={(e) => set({ ...d, url: e.target.value })} />}</Field>
    {camps.length > 0 && <Field label="Paid by a campaign" hint="Clips get its rules and a reminder to submit.">{(id) => <select id={id} value={d.campaign_id ?? ''} onChange={(e) => set({ ...d, campaign_id: Number(e.target.value) || null })}><option value="">No</option>{camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>}
    <label className="check"><input type="checkbox" checked={d.allowed} onChange={(e) => set({ ...d, allowed: e.target.checked })} />I have permission to edit, repost and monetize these recordings</label>
    {d.allowed && <Field label="Where that permission is" hint="Record the permission and its commercial-use terms.">{(id) => <input id={id} required maxLength={300} value={d.note} placeholder="Clipping rules in their Discord, 12 December" onChange={(e) => set({ ...d, note: e.target.value })} />}</Field>}
    <div className="form-end row"><button className="btn primary" disabled={busy}>{busy ? 'Looking it up' : 'Follow streamer'}</button>{!s.settings.googleApiKey && !s.settings.twitchClientId && !s.demo && <button type="button" className="btn quiet" onClick={() => { location.hash = 'settings'; say('Add a Google API key under Streamer clips'); }}>Needs a key first</button>}</div>
  </form>;
}

function Streamer({ x }: { x: Source }) {
  const { act } = useDesk(), [asking, setAsking] = useState(false), [note, setNote] = useState(x.note);
  return <li className="streamer"><span><b>{x.url ? <a href={x.url} target="_blank" rel="noreferrer">{x.name}</a> : x.name}</b><small>{x.problem ?? (x.allowed ? x.note || 'Allowed' : 'Watching only. Nothing gets cut without permission')}</small></span>
    <span className="n">{x.clips} {x.clips === 1 ? 'clip' : 'clips'}, {num(x.views)} views<small>{x.ads + x.paid > 0 ? `${money(x.ads + x.paid)} earned` : 'Nothing earned yet'}</small></span>
    {asking ? <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await act(`sources/${x.id}`, { allowed: true, note }, `${x.name} is allowed`)) setAsking(false); }}><input aria-label="Where the permission is" required maxLength={300} placeholder="Where did they say yes?" value={note} onChange={(e) => setNote(e.target.value)} /><button className="btn primary">Allow</button><button type="button" className="btn quiet" onClick={() => setAsking(false)}>Cancel</button></form>
      : <span className="row">{x.allowed ? <Act path={`sources/${x.id}`} body={{ allowed: false }} done="Permission removed" confirm={`Stop using ${x.name}? Clips still waiting in the queue are dropped.`}>Withdraw permission</Act> : <button className="btn primary" onClick={() => setAsking(true)}>I have permission</button>}
        <Act path={`sources/${x.id}`} body={{ active: !x.active }} done="Saved">{x.active ? 'Pause' : 'Follow'}</Act><Act kind="quiet" path={`sources/${x.id}/remove`} done="Removed" confirm={`Remove ${x.name} and the moments found in their streams? Posted clips and recordings stay.`}>Remove</Act></span>}</li>;
}

function MomentRow({ m, v, open, toggle }: { m: Moment; v: Vod; open: boolean; toggle: () => void }) {
  const { act } = useDesk(), link = at(v.url, m.start), move = (start: number, end: number) => act(`moments/${m.id}`, { start: Math.max(0, start), end }), locked = Boolean(m.video);
  return <li className={`moment ${m.status} ${open ? 'open' : ''}`}>
    <button className="moment-line" aria-expanded={open} onClick={toggle}><time>{hms(m.start)}</time><span><b>{m.title || m.note || 'Untitled moment'}</b><small>{m.signals.map((x) => SIGNAL[x]).join(', ')}</small></span><span className="tag">{tag(m, v)}</span></button>
    {open && <div className="moment-body">
      {v.playable && <video key={`${m.start}-${m.end}`} src={`/recording/${v.id}#t=${m.start},${m.end}`} controls preload="metadata" playsInline aria-label={m.title || 'Moment preview'} />}
      <div>{m.title && m.note && <p>{m.note}</p>}
        <p className="soft">{hms(m.start)} to {hms(m.end)}, {Math.round(m.end - m.start)} seconds</p>
        {!locked && <div className="row nudge" role="group" aria-label="Move the cut"><span>Start</span><button className="btn" aria-label="Start 3 seconds earlier" onClick={() => move(m.start - 3, m.end)}>−3 s</button><button className="btn" aria-label="Start 3 seconds later" onClick={() => move(m.start + 3, m.end)}>+3 s</button><span>End</span><button className="btn" aria-label="End 3 seconds earlier" onClick={() => move(m.start, m.end - 3)}>−3 s</button><button className="btn" aria-label="End 3 seconds later" onClick={() => move(m.start, m.end + 3)}>+3 s</button></div>}
        <div className="row">{!locked && m.status !== 'picked' && <Act kind="primary" path={`moments/${m.id}`} body={{ status: 'picked' }} done="Keeping it">Keep</Act>}{!locked && m.status !== 'skipped' && <Act path={`moments/${m.id}`} body={{ status: 'skipped' }} done="Skipped">Skip</Act>}{!locked&&v.allowed&&v.has_file&&v.dug_at&&v.kind!=='campaign'&&m.status==='picked'&&<button className="btn primary" onClick={async()=>{if(await act('format/moment',{moment:m.id},'Rendering an unassigned clip'))location.hash='formats'}}>Generate preview</button>}{link && <a className="btn" href={link} target="_blank" rel="noreferrer">Watch on {v.kind === 'twitch' ? 'Twitch' : 'YouTube'}</a>}</div></div>
    </div>}
  </li>;
}

function Stream({ v, first }: { v: Vod; first: boolean }) {
  const { s, act, say } = useDesk(), [open, setOpen] = useState<number | null>(null), [listed, setListed] = useState(first), [busy, setBusy] = useState(false), [pasting, setPasting] = useState(false), [text, setText] = useState('');
  const top = Math.max(1, ...v.moments.map((m) => m.score)), kept = v.moments.filter((m) => m.status === 'picked').length, hours = Math.floor(v.seconds / 3600), step = Math.max(1, Math.ceil(hours / 8));
  const state = v.problem ? v.problem : v.dug_at ? `Listened to. Keeping ${kept} of ${v.moments.length}` : v.has_file ? 'Recording added. Listening to it next' : v.allowed ? 'Needs the recording before it can be cut' : 'Watching only';
  return <article className="panel stream">
    <header><div><h3>{v.url ? <a href={v.url} target="_blank" rel="noreferrer">{v.title}</a> : v.title}</h3><p className="soft">{v.source}, {day(v.published_at)}{v.seconds > 0 && `, ${hms(v.seconds)} long`}</p></div><p className={v.problem ? 'late' : ''}>{state}</p></header>
    {v.seconds > 0 && <div className="tape" aria-hidden>
      {Array.from({ length: Math.floor(hours / step) }, (_, i) => (i + 1) * step).map((h) => <span key={h} className="tick" style={{ left: `${(h * 3600 / v.seconds) * 100}%` }}><i>{h} h</i></span>)}
      {v.moments.map((m) => <button key={m.id} tabIndex={-1} title={`${hms(m.start)} ${m.title || m.note}`} className={`blip ${m.video === 'published' ? 'posted' : m.status} ${open === m.id ? 'on' : ''}`} style={{ left: `${(m.peak / v.seconds) * 100}%`, height: `${25 + 75 * (m.score / top)}%` }} onClick={() => { setListed(true); setOpen(open === m.id ? null : m.id); }} />)}
    </div>}
    {listed && (v.moments.length ? <ul className="moments">{v.moments.map((m) => <MomentRow key={m.id} m={m} v={v} open={open === m.id} toggle={() => setOpen(open === m.id ? null : m.id)} />)}</ul> : <Empty>{v.scouted_at || v.dug_at ? 'Nothing stood out yet. Viewer comments keep coming in for a few days, so it is checked again.' : 'Not checked yet.'}</Empty>)}
    {pasting && <form className="paste" onSubmit={async (e) => { e.preventDefault(); try { const r = await post<{ added: number }>(`vods/${v.id}/stamps`, { text }); setPasting(false); setText(''); setListed(true); await act('run/folder'); say(`${r.added} ${r.added === 1 ? 'moment' : 'moments'} added`); } catch (x) { say((x as Error).message, true); } }}>
      <textarea aria-label="Timestamps" rows={4} required value={text} onChange={(e) => setText(e.target.value)} placeholder={'1:02:33 the chair breaks\n2:15:10 he finds out\nPaste from comments or a clip-finder extension'} /><button className="btn primary">Add moments</button></form>}
    <footer className="row"><button className="btn" aria-expanded={listed} onClick={() => setListed(!listed)}>{listed ? 'Hide moments' : `Show ${v.moments.length} moments`}</button>
      {v.kind !== 'campaign' && <button className="btn" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>{pasting ? 'Cancel' : 'Paste timestamps'}</button>}
      {!v.has_file && <label className={`btn ${v.allowed ? 'primary' : ''} ${busy ? 'busy' : ''}`}>{busy ? 'Copying it in' : 'Add recording'}<input type="file" accept="video/*,.mkv" hidden disabled={busy} onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setBusy(true); try { await post(`vods/${v.id}/recording?name=${encodeURIComponent(f.name)}`, f); await act('run/folder', {}, 'Recording added'); } catch (x) { say((x as Error).message, true); } setBusy(false); }} /></label>}
      {!v.has_file && s.looseFiles.length > 0 && <label className="inline">or use <select value="" onChange={(e) => void act(`vods/${v.id}/attach`, { name: e.target.value }, 'Recording matched')}><option value="" disabled>a file in the folder</option>{s.looseFiles.map((f) => <option key={f}>{f}</option>)}</select></label>}
      {v.problem && <Act path={`vods/${v.id}/retry`} done="Trying again">Try again</Act>}
      {v.has_file && v.kind !== 'campaign' && <Act kind="quiet" path={`vods/${v.id}/remove-recording`} done="Recording deleted" confirm="Delete this recording from your computer? Moments that haven't been clipped yet can't be used without it.">Delete recording</Act>}</footer>
  </article>;
}

export function Clips() {
  const { s, act } = useDesk(), [adding, setAdding] = useState(!s.sources.length), [only, setOnly] = useState(''), [all, setAll] = useState(false), [url, setUrl] = useState('');
  const connected = s.channels.some((c) => c.categories.includes('clips')), streams = s.vods.filter((v) => !only || v.source === only), names = [...new Set(s.vods.map((v) => v.source))];
  return <>
    <header className="top with-action"><div><h1>Clips</h1><p>The app checks each streamer every half hour, finds the moments viewers reacted to, and cuts the best ones once it has the recording.</p></div><div className="row"><Act path="run/watch" done="Checking for new streams">Check now</Act><button className="btn primary" onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Follow a streamer'}</button></div></header>
    <Panel title="Visual scan"><label className="check"><input type="checkbox" checked={s.settings.visualScan} onChange={e=>void act('settings',{visualScan:e.target.checked},'Visual scan settings saved')}/> Look for scene changes in new recordings and use local vision for selected previews</label><p className="soft">Adds processing time. Requires a local vision model for descriptions. Every generated clip still waits for approval.</p></Panel>
    <Panel title="Trending PC games"  side={<Act path="run/games" done="Checking Steam rankings">Refresh games</Act>}>
      <p className="soft">Weekly Steam player peaks and rank movement. Use as background research. Moment quality now decides what gets previewed. Steam coverage does not include every game or platform.</p>
      {s.games.length>0?<div className="scroll"><table><thead><tr><th>Game</th><th>Weekly peak</th><th>Rank</th><th>Priority</th></tr></thead><tbody>{s.games.map(g=><tr key={g.appid}><td><a href={`https://store.steampowered.com/app/${g.appid}/`} target="_blank" rel="noreferrer">{g.name}</a></td><td>{g.peak.toLocaleString()}</td><td>{g.rank}</td><td>{g.score}/100</td></tr>)}</tbody></table></div>:<Empty>Create a Gaming clips profile, enable autopilot and refresh to load rankings.</Empty>}
    </Panel>
    {!connected && s.sources.length > 0 && <p className="notice"><b>No channel makes streamer clips yet.</b> <a href="#categories">Connect one in Categories</a>.</p>}
    {adding && <Panel title="Follow a streamer"><AddStreamer /></Panel>}
    {s.sources.length > 0 && <Panel title="Streamers"><ul className="lines">{s.sources.map((x) => <Streamer key={x.id} x={x} />)}</ul></Panel>}
    <div className="filters"><label className="inline">Streams from <select value={only} onChange={(e) => setOnly(e.target.value)}><option value="">everyone</option>{names.map((n) => <option key={n}>{n}</option>)}</select></label>
      <form className="row one-stream" onSubmit={async (e) => { e.preventDefault(); if (await act('vods', { url }, 'Stream added')) setUrl(''); }}><input aria-label="Link to one stream" required value={url} placeholder="Or paste a link to one stream" onChange={(e) => setUrl(e.target.value)} /><button className="btn">Find moments</button></form></div>
    {streams.length > 0 && <p className="key"><span><i className="k-picked" />Keeping</span><span><i className="k-posted" />Posted</span><span><i className="k-found" />Found</span><span><i className="k-skipped" />Skipped</span><span className="soft">Taller means a stronger reaction</span></p>}
    {streams.slice(0, all ? undefined : 6).map((v, i) => <Stream key={v.id} v={v} first={i === 0} />)}
    {!all && streams.length > 6 && <div><button className="btn" onClick={() => setAll(true)}>Show {streams.length - 6} older streams</button></div>}
    {!streams.length && <Panel><Empty>No streams yet. Follow a streamer above and their uploads from the last two weeks appear here.</Empty></Panel>}
    <Panel title="Recordings folder"><div className="prose"><p>YouTube doesn't let apps download videos, so this one can't fetch recordings itself. Save each stream you have the right to use into this folder. If the file name contains the video ID, it is matched and clipped without another click.</p><p><code>{s.recordingsFolder}</code></p>{s.looseFiles.length > 0 && <p>Not matched to a stream yet: {s.looseFiles.join(', ')}. Pick it on the right stream above.</p>}{s.freeDisk !== null && !s.demo && <p className="soft">{Math.round(s.freeDisk / 1e9)} GB free on this disk.</p>}</div></Panel>
  </>;
}
