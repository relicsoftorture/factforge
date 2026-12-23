import {useState} from 'react';
import {post,useDesk,num,type State} from '../api.ts';
import {Act,Panel,Empty} from '../ui.tsx';
import {formats,type FormatId} from '../../../server/formats.ts';

type Candidate={id:FormatId;name:string;description:string;examples:{id:string;title:string;channel:string;views:number;publishedAt:string}[]};
function PreviewCard({p}:{p:State['previews'][number]}){
 const {s,act}=useDesk(),[channel,setChannel]=useState(0),[visibility,setVisibility]=useState('private'),[kids,setKids]=useState(false),[synthetic,setSynthetic]=useState(false),[busy,setBusy]=useState(false);
 const available=s.channels.filter(c=>c.linked&&!c.export_only&&c.mode!=='paused'&&!c.problem);
 const target=available.find(c=>c.id===channel);
 return <article className="review format-review">
 {['review','approved','assigned','rejected'].includes(p.status)&&p.report?<video controls playsInline preload="metadata" src={'/preview/'+p.id} aria-label={p.title}/>:<div className="no-video">{p.status==='rendering'?'Rendering…':p.status}</div>}
 <div><h3>{p.title}</h3><span className="tag">{p.status==='assigned'?(p.release?.status??'Assigned'):p.status}</span>
 <p>{p.hook}<br/>{p.payoff}</p>{!p.asset_id&&<p className="soft">Original block-world demo.</p>}
 {p.note&&<p className="notice">{p.note}</p>}{p.report&&<p className="soft">{p.report.width} × {p.report.height} · {p.report.duration.toFixed(1)} s {p.report.warnings.length?'· '+p.report.warnings.join(', '):'· QC passed'}</p>}
 {p.status==='review'&&<div className="row"><Act kind="primary" path={'format/'+p.id+'/decision'} body={{action:'approve'}} done="Approved. Choose an account.">Approve</Act><Act path={'format/'+p.id+'/decision'} body={{action:'reject'}}>Reject</Act></div>}
 {p.status==='approved'&&<><label>Destination account<select value={channel} onChange={e=>setChannel(+e.target.value)}><option value={0}>Choose an account</option>{available.map(c=><option key={c.id} value={c.id}>{c.name} {c.handle??''}</option>)}</select></label>
 {!available.length&&<p><a href="#channels">Link a YouTube account</a> and disable Local export only.</p>}
 <label>Visibility<select value={visibility} onChange={e=>setVisibility(e.target.value)}>{['private','unlisted','public'].map(v=><option key={v}>{v}</option>)}</select></label>
 <label className="inline"><input type="checkbox" checked={kids} onChange={e=>setKids(e.target.checked)}/> Made for kids</label>
 <label className="inline"><input type="checkbox" checked={synthetic} onChange={e=>setSynthetic(e.target.checked)}/> Realistic altered or synthetic media</label>
 <p className="soft">{s.settings.autopilot?'The release worker will upload when due.':'The upload will wait until you enable autopilot.'}</p>
 <div className="row"><button className="btn primary" disabled={!target||busy} onClick={async()=>{if(!window.confirm('Queue '+visibility+' upload to '+target?.name+'?'))return;setBusy(true);await act('format/'+p.id+'/assign',{channel,visibility,kids,synthetic},'Assigned to '+target?.name);setBusy(false)}}>Queue upload</button><Act path={'format/'+p.id+'/decision'} body={{action:'reject'}}>Reject</Act></div></>}
 {p.status==='assigned'&&<p>Selected account: {s.channels.find(c=>c.id===p.release?.channel_id)?.name??'Removed profile'}. <a href="#queue">View queue</a></p>}
 {p.status==='failed'&&<Act path={'format/'+p.id+'/decision'} body={{action:'retry'}}>Retry</Act>}
 {p.report&&<a href={'/preview/'+p.id} download={'FactForge-'+p.id+'.mp4'}>Download MP4</a>}</div>
 </article>
}
export function Formats(){
 const {s,act,say}=useDesk(),[format,setFormat]=useState<FormatId>('pov-twist'),[asset,setAsset]=useState(0),[hook,setHook]=useState(''),[payoff,setPayoff]=useState(''),[title,setTitle]=useState(''),[length,number]=useState(12),[start,setStart]=useState(''),[mute,setMute]=useState(true),[rights,setRights]=useState(''),[uploading,up]=useState(false),[query,setQuery]=useState('Roblox funny moments #shorts'),[searching,search]=useState(false),[found,setFound]=useState<Candidate[]|null>(null),[scene,setScene]=useState(''),[writing,setWriting]=useState(false);
 const active=s.previews.some(p=>['queued','rendering'].includes(p.status)),recipe=formats.find(f=>f.id===format)!;
 return <>
 <header className="top"><h1>Format Lab</h1><p>Generate first. Watch the preview. Decide where it goes.</p></header>
 <Panel title="Find viral formats"><form className="row" onSubmit={async e=>{e.preventDefault();search(true);try{const r=await post<{results:Candidate[]}>('format/search',{query});setFound(r.results)}catch(e){say((e as Error).message,true)}finally{search(false)}}}>
 <input aria-label="Search formats" value={query} onChange={e=>setQuery(e.target.value)} required minLength={3} maxLength={120}/><button className="btn" disabled={searching||!s.settings.googleApiKey}>{searching?'Searching…':'Find examples'}</button>
 </form>{!s.settings.googleApiKey&&<p className="soft">Add a free Google API key in Settings for recent YouTube title matches. Templates work offline.</p>}
 {found?.map(f=><div key={f.id+f.name}><h3>{f.name}</h3><p className="soft">{f.examples.length} matching titles in the recent search sample. Inspect references for actual audio and editing.</p><ul>{f.examples.slice(0,3).map(v=><li key={v.id}><a href={'https://www.youtube.com/watch?v='+v.id} target="_blank" rel="noreferrer">{v.title}</a> · {num(v.views)} views</li>)}</ul><button className="btn" onClick={()=>setFormat(f.id)}>Use format</button></div>)}
 {found?.length===0&&<Empty>No recognized format titles in this search. Try another query.</Empty>}
 </Panel>
 <Panel title="Generate video"><form className="grid-form" onSubmit={async e=>{e.preventDefault();await act('format/generate',{format,asset:asset||null,hook,payoff,title,length,mute,start:asset&&start.trim()!==''?Number(start):null},'Rendering an unassigned preview')}}>
 <label className="field">Format<select value={format} onChange={e=>setFormat(e.target.value as FormatId)}>{formats.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select><small>{recipe.description}</small></label>
 <label className="field">Footage<select value={asset} onChange={e=>setAsset(+e.target.value)}><option value={0}>Original animated demo (no footage)</option>{s.previewAssets.map(a=><option key={a.id} value={a.id}>{a.name} · {Math.round(a.duration)}s</option>)}</select></label>
 {!!asset&&<div className="field wide"><label>Describe the actual moment for AI captions (optional)<textarea value={scene} maxLength={1000} rows={2} placeholder="What happens in your footage, including the payoff?" onChange={e=>setScene(e.target.value)}/></label><button className="btn" type="button" disabled={writing||scene.trim().length<12} onClick={async()=>{setWriting(true);try{const r=await post<{hook:string;payoff:string;title:string}>('format/copy',{format,scene});setHook(r.hook);setPayoff(r.payoff);setTitle(r.title);say('Original captions drafted. Review before rendering.')}catch(e){say((e as Error).message,true)}finally{setWriting(false)}}}>{writing?'Writing…':'Draft captions with Ollama'}</button></div>}
 <label className="field wide">Setup caption<input maxLength={85} value={hook} required={!!asset} placeholder={recipe.hook} onChange={e=>setHook(e.target.value)}/></label>
 <label className="field wide">Payoff caption<input maxLength={85} value={payoff} required={!!asset} placeholder={recipe.payoff} onChange={e=>setPayoff(e.target.value)}/></label>
 <label className="field">Video title (optional)<input maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label>
 {!!asset&&<><label className="field">Duration (seconds)<input type="number" min={6} max={25} value={length} onChange={e=>number(+e.target.value)}/></label><label className="field">Start seconds (optional)<input type="number" min={0} step={0.1} value={start} onChange={e=>setStart(e.target.value)} placeholder="Auto"/></label><label className="inline"><input type="checkbox" checked={mute} onChange={e=>setMute(e.target.checked)}/> Replace source sound with original sound effects</label></>}
 <div className="form-end"><button className="btn primary" disabled={active||uploading}>{active?'Rendering…':'Generate preview'}</button></div>
 </form><div className="grid-form"><label className="field wide">Commercial-use rights<input value={rights} minLength={15} maxLength={500} placeholder="I recorded this gameplay; game publisher permits monetized videos." onChange={e=>setRights(e.target.value)}/></label>
 <label className="field">Add your own or authorized recording<input type="file" accept="video/*,.mkv" disabled={rights.trim().length<15||uploading} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;up(true);try{const r=await post<{id:number}>('format/assets?'+new URLSearchParams({name:f.name,rights: rights.trim()}),f);setAsset(r.id);say('Recording added')}catch(err){say((err as Error).message,true)}finally{up(false);e.target.value=''}}}/></label><p className="soft">File limit 512 MB. You must have the right to edit and monetize all footage and sound. No external video downloads.</p></div>
 </Panel>
 <Panel title="Preview inbox">{s.previews.length?<div className="reviews">{s.previews.map(p=><PreviewCard key={p.id} p={p}/>)}</div>:<Empty>No previews yet. Generate one above; no account or model required.</Empty>}</Panel>
 </>
}
