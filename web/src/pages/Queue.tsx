import { useState } from 'react';
import { clock, day, money, num, useDesk, when, type Video } from '../api.ts';
import { Act, ChannelName, Empty, Panel } from '../ui.tsx';

function Review({ v }: { v: Video }) {
  const { s } = useDesk(), [title, setTitle] = useState(v.title), [description, setDescription] = useState(v.description);
  const [visibility,visibilitySet]=useState('private'),[kids,kidsSet]=useState(false),[synthetic,syntheticSet]=useState(Boolean(v.synthetic));
  const local=Boolean(v.local_only||s.channels.find(c=>c.id===v.channel_id)?.export_only);
  return <article className={v.category === 'long' ? 'review wide-video' : 'review'}>
    {v.has_file ? <video src={`/media/${v.id}`} controls preload="metadata" playsInline aria-label={v.title} /> : <div className="no-video">Preview is still rendering</div>}
    <div><ChannelName id={v.channel_id} />
      <label>Title<input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Description<textarea readOnly={Boolean(v.offer_id||v.campaign_id)} value={description} rows={3} onChange={(e) => setDescription(e.target.value)} /></label>
      <p className="soft">{v.category === 'long' ? 'Long video' : Object.entries(v.choices).filter(([k]) => k !== 'clipStart').map(([, x]) => x).join(', ')}. Planned for {v.publish_at && clock(v.publish_at)}, {when(v.publish_at, s.now)}.</p>
      {!local && <fieldset><legend>YouTube release</legend>
        <label>Visibility<select value={visibility} onChange={e=>visibilitySet(e.target.value)}>{['private','unlisted','public'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label><input type="checkbox" checked={kids} onChange={e=>kidsSet(e.target.checked)}/> Made for kids</label>
        <label><input type="checkbox" checked={synthetic} onChange={e=>syntheticSet(e.target.checked)}/> Realistic altered or synthetic media</label>
      </fieldset>}
      <div className="row"><a className="btn" href={`/media/${v.id}`} download>MP4</a><a href={`/api/export/${v.id}`} download>Evidence & metadata</a><Act kind="primary" path={`videos/${v.id}/approve`} body={{ title, description, visibility, kids, synthetic }} done="Approved">{local?"Save export":"Approve for release"}</Act><Act path={`videos/${v.id}/reject`} done="Rejected">Reject</Act></div></div>
  </article>;
}
const STATUS: Record<string, string> = { planned: 'Planned', working: 'Being made', ready: 'Ready', uploading: 'Uploading', needs_check: 'Check Studio · upload held', failed: 'Failed' };

export function Queue() {
  const { s } = useDesk(), [channel, setChannel] = useState(0), [sort, setSort] = useState<'published_at' | 'views' | 'revenue'>('published_at'), [all, setAll] = useState(false);
  const videos = s.videos.filter((v) => !channel || v.channel_id === channel), review = videos.filter((v) => v.status === 'review');
  const next = videos.filter((v) => STATUS[v.status] && v.status !== 'failed'), failed = videos.filter((v) => v.status === 'failed');
  const posted = videos.filter((v) => v.status === 'published').sort((a, b) => (sort === 'published_at' ? b.published_at!.localeCompare(a.published_at!) : (b[sort] ?? -1) - (a[sort] ?? -1)));
  return <>
    <header className="top with-action"><h1>Queue</h1><div className="row"><label className="inline">Show <select value={channel} onChange={(e) => setChannel(Number(e.target.value))}><option value={0}>all channels</option>{s.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><Act path="run/plan" done="Planning the next videos">Plan more</Act></div></header>
    {review.length > 0 && <Panel title="Waiting for your review"><div className="reviews">{review.map((v) => <Review key={v.id} v={v} />)}</div></Panel>}
    {videos.some(v=>v.status==='exported')&&<Panel title="Local exports">{videos.filter(v=>v.status==='exported').map(v=><p className="row" key={v.id}><ChannelName id={v.channel_id}/><b>{v.title}</b><a href={`/media/${v.id}`} download>MP4</a><a href={`/api/export/${v.id}`} download>Report</a></p>)}</Panel>}
    {videos.some(v=>v.status==='uploaded')&&<Panel title="Uploads awaiting public visibility">{videos.filter(v=>v.status==='uploaded').map(v=><p key={v.id}><ChannelName id={v.channel_id}/> <a href={`https://studio.youtube.com/video/${v.yt_video_id}/edit`}>{v.title}</a> {v.note}</p>)}</Panel>}
    <Panel title="Coming up">{next.length ? <ul className="lines">{next.map((v) => <li key={v.id}><time>{v.publish_at && clock(v.publish_at)}</time><span><b>{v.title}</b><ChannelName id={v.channel_id} /></span><span className="tag">{STATUS[v.status]}{v.explore ? ', experiment' : ''}{v.moment_id ? ', clip' : ''}{v.category === 'long' ? ', long video' : ''}{v.campaign_id ? ', paid' : ''}</span>{v.status==='needs_check'?<Act path={'hold/'+v.id} confirm="Check Studio first. Close this attempt without retrying?">Close hold</Act>:['planned', 'ready'].includes(v.status) ? <Act kind="quiet" path={`videos/${v.id}/reject`} done="Removed from the queue">Remove</Act> : <span />}</li>)}</ul> : <Empty>Nothing planned. With autopilot on, the next two days fill up on their own.</Empty>}</Panel>
    {failed.length > 0 && <Panel title="Did not go out"><ul className="lines">{failed.map((v) => <li key={v.id}><time>{v.publish_at && day(v.publish_at)}</time><span><b>{v.title}</b><small>{v.note}</small><a href={`/api/export/${v.id}`} download>Report</a></span><ChannelName id={v.channel_id} /><span className="row"><Act kind="quiet" path={`videos/${v.id}/retry`} done="Back in the queue">Try again</Act><Act kind="quiet" path={`videos/${v.id}/reject`} done="Cleared">Clear</Act></span></li>)}</ul></Panel>}
    <Panel title="Posted" side={<div className="seg" role="group" aria-label="Sort by">{([['published_at', 'Newest'], ['views', 'Most views'], ['revenue', 'Most earned']] as const).map(([k, l]) => <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>{l}</button>)}</div>}>
      {posted.length ? <div className="scroll"><table><thead><tr><th>Video</th><th>Channel</th><th className="n">Views</th><th className="n">Watched</th><th className="n">New subs</th><th className="n">Ads</th><th>Posted</th></tr></thead>
        <tbody>{posted.slice(0, all ? undefined : 15).map((v) => <tr key={v.id}><td>{v.yt_video_id && !s.demo ? <a href={`https://youtube.com/${v.category === 'long' ? 'watch?v=' : 'shorts/'}${v.yt_video_id}`} target="_blank" rel="noreferrer">{v.title}</a> : v.title}{v.note && <small>{v.note}</small>}</td><td><ChannelName id={v.channel_id} /></td><td className="n">{num(v.views)}</td><td className="n">{v.avg_pct === null ? '' : `${Math.round(v.avg_pct)}%`}</td><td className="n">{num(v.subs_gained)}</td><td className="n">{v.revenue === null ? '' : money(v.revenue)}</td><td>{when(v.published_at, s.now)}</td></tr>)}</tbody></table>{!all && posted.length > 15 && <button className="btn quiet" onClick={() => setAll(true)}>Show {posted.length - 15} more</button>}</div> : <Empty>No posts yet.</Empty>}
    </Panel>
  </>;
}
