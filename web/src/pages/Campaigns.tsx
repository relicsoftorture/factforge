import { useState } from 'react';
import { money, num, post, useDesk, when, type Campaign, type Submission } from '../api.ts';
import { Act, ChannelName, Empty, Field, Panel } from '../ui.tsx';

function Ticket({ x }: { x: Submission }) {
  const { s, say, act } = useDesk(), [payout, setPayout] = useState(''), late = x.status === 'due' && x.due_at < s.now, link = `https://youtube.com/shorts/${x.yt_video_id}`;
  return <li><span><b>{x.campaign}</b><small>{x.title}</small></span><ChannelName id={x.channel_id} /><span className="n views">{num(x.views)} views<small>{x.expected ? `worth about ${money(x.expected)}` : `pays from ${num(x.min_views)} views`}</small></span>
    {x.status === 'due' ? <span className="row"><time className={late ? 'late' : ''}>{late ? 'Overdue' : `Due ${when(x.due_at, s.now)}`}</time>
      <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(link); say('Video link copied'); } catch { say(link); } }}>Copy link</button>{x.url && <a className="btn" href={x.url} target="_blank" rel="noreferrer">Open campaign</a>}<Act kind="primary" path={`submissions/${x.id}`} body={{ status: 'submitted' }} done="Marked as submitted">Submitted</Act></span>
      : x.status === 'submitted' ? <form className="row" onSubmit={(e) => { e.preventDefault(); void act(`submissions/${x.id}`, { status: 'paid', payout: Number(payout) }, 'Payout saved'); }}><input aria-label="Payout in dollars" type="number" min="0" step="0.01" required placeholder="Payout $" value={payout} onChange={(e) => setPayout(e.target.value)} /><button className="btn primary">Save payout</button><Act path={`submissions/${x.id}`} body={{ status: 'rejected' }} done="Marked as rejected">Rejected</Act></form>
        : <span className="tag">{x.status === 'paid' ? `Paid ${money(x.payout)}` : 'Rejected'}</span>}</li>;
}

function Row({ c }: { c: Campaign }) {
  const { act, say } = useDesk(), [busy, setBusy] = useState(false);
  return <li className="campaign"><span><b>{c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.name}</a> : c.name}</b><small>{c.status === 'accepted' ? (!c.joined ? 'Join it on the site, then mark it joined' : !c.asset ? 'Add the footage they supply and clips start automatically' : `${c.clips} ${c.clips === 1 ? 'clip' : 'clips'} posted`) : `${c.reasons.join('. ')}`}</small></span>
    <span className="n">{c.rate_per_1k === null ? 'Rate unknown' : `${money(c.rate_per_1k)} per 1,000`}<small>{c.paid ? `${money(c.paid)} earned` : c.budget_left ? `${money(c.budget_left)} left` : ''}</small></span>
    <span className="row">
      {c.status === 'accepted' && !c.joined && <Act kind="primary" path={`campaigns/${c.id}`} body={{ joined: true }} done="Marked as joined">I've joined</Act>}
      {c.status === 'accepted' && Boolean(c.joined) && <label className={`btn ${c.asset ? '' : 'primary'} ${busy ? 'busy' : ''}`}>{busy ? 'Uploading' : c.asset ? 'Replace footage' : 'Add footage'}<input type="file" accept="video/*,.mkv" hidden disabled={busy} onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setBusy(true); try { await post(`campaigns/${c.id}/footage?name=${encodeURIComponent(f.name)}`, f); await act(`campaigns/${c.id}`, {}, 'Footage added'); } catch (x) { say((x as Error).message, true); } setBusy(false); }} /></label>}
      {c.status === 'accepted' && Boolean(c.joined) && <Act path={`campaigns/${c.id}`} body={{ status: 'finished' }} done="Campaign finished">Finish</Act>}
      {(c.status === 'needs_you' || c.status === 'rejected') && <Act kind={c.status === 'needs_you' ? 'primary' : ''} path={`campaigns/${c.id}`} body={{ status: 'accepted' }} done="Accepted">{c.status === 'rejected' ? 'Accept anyway' : 'Accept'}</Act>}
      {(c.status === 'needs_you' || (c.status === 'accepted' && !c.joined)) && <Act path={`campaigns/${c.id}`} body={{ status: 'rejected' }} done="Turned down">Turn down</Act>}
    </span></li>;
}

function Rules() {
  const { s, act } = useDesk(), [r, set] = useState(s.settings.campaignRules), [words, setWords] = useState(r.blockedWords.join(', '));
  const n = (k: 'minRate' | 'minBudgetLeft' | 'maxMinViews' | 'maxOpen', label: string, step = 1) => <Field label={label}>{(id) => <input id={id} type="number" min="0" step={step} required value={r[k]} onChange={(e) => set({ ...r, [k]: Number(e.target.value) })} />}</Field>;
  return <form className="grid-form" onSubmit={(e) => { e.preventDefault(); void act('settings', { campaignRules: { ...r, blockedWords: words.split(',').map((w) => w.trim()).filter(Boolean) } }, 'Rules saved'); }}>
    <label className="check"><input type="checkbox" checked={r.autoAccept} onChange={(e) => set({ ...r, autoAccept: e.target.checked })} />Accept instantly when every rule passes</label>
    {n('minRate', 'Lowest pay per 1,000 views ($)', 0.05)}{n('minBudgetLeft', 'Lowest budget left ($)')}{n('maxMinViews', 'Highest view minimum')}{n('maxOpen', 'Campaigns at once')}
    <Field label="Blocked words" hint="Separate with commas. Whole words only.">{(id) => <textarea id={id} rows={2} value={words} onChange={(e) => setWords(e.target.value)} />}</Field>
    <div className="form-end"><button className="btn primary">Save rules</button></div></form>;
}

export function Campaigns() {
  const { s, act, say } = useDesk(), [text, setText] = useState(''), open = s.submissions.filter((x) => x.status === 'due' || x.status === 'submitted').sort((a, b) => a.status.localeCompare(b.status) || a.due_at.localeCompare(b.due_at)), done = s.submissions.filter((x) => x.status === 'paid' || x.status === 'rejected');
  const groups = [['Needs your decision', 'needs_you'], ['Running', 'accepted'], ['Turned down', 'rejected'], ['Finished', 'finished']] as const;
  return <>
    <header className="top"><h1>Campaigns</h1><p>Paste campaigns from Whop or any clipping site. The rules decide in an instant, clips get made and posted, and you get a reminder to submit each link.</p></header>
    <Panel title="Paste campaigns"><form className="paste" onSubmit={async (e) => { e.preventDefault(); try { const r = await post<{ status: string }[]>('campaigns', { text }), ok = r.filter((c) => c.status === 'accepted').length; setText(''); await act('settings', {}); say(`${r.length} read, ${ok} accepted`); } catch (x) { say((x as Error).message, true); } }}>
      <textarea aria-label="Campaign details" rows={7} required value={text} onChange={(e) => setText(e.target.value)} placeholder={'Campaign name on the first line\n$2.50 per 1,000 views\nYouTube Shorts, TikTok\nBudget left: $4,200\n---\nPut a line of dashes between campaigns'} /><button className="btn primary">Check campaigns</button></form></Panel>
    {open.length > 0 && <Panel title="Submissions"><ul className="lines tickets">{open.map((x) => <Ticket key={x.id} x={x} />)}</ul></Panel>}
    {groups.map(([title, status]) => { const list = s.campaigns.filter((c) => c.status === status); return list.length > 0 && <Panel key={status} title={title}><ul className="lines">{list.map((c) => <Row key={c.id} c={c} />)}</ul></Panel>; })}
    {!s.campaigns.length && <Panel><Empty>No campaigns yet. Paste one above to see how the rules judge it.</Empty></Panel>}
    <div className="cols"><Panel title="Your rules"><Rules /></Panel>{done.length > 0 && <Panel title="Settled"><ul className="lines tickets">{done.map((x) => <Ticket key={x.id} x={x} />)}</ul></Panel>}</div>
  </>;
}
