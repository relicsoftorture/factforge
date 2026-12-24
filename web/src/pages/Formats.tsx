import {useState} from 'react';
import {post,useDesk,num,type State} from '../api.ts';
import {Act,Panel,Empty} from '../ui.tsx';
import {formats,type FormatId} from '../../../server/formats.ts';

function PreviewCard({p}:{p:State['previews'][number]}){
 const {s,act}=useDesk(),[channel,setChannel]=useState(0),[visibility,setVisibility]=useState('private'),[kids,setKids]=useState(false),[synthetic,setSynthetic]=useState(false),[busy,setBusy]=useState(false);
 const available=s.channels.filter(c=>c.linked&&!c.export_only&&c.mode!=='paused'&&!c.problem);
 const target=available.find(c=>c.id===channel),posted=s.videos.find(v=>v.id===p.video_id&&v.status==='published');
 return <article className="review format-review">
 {['review','approved','assigned','rejected'].includes(p.status)&&p.report?<video controls playsInline preload="metadata" src={'/preview/'+p.id} aria-label={p.title}/>:<div className="no-video">{p.status==='rendering'?'Rendering…':p.status}</div>}
 <div><h3>{p.title}</h3><span className="tag">{p.status==='assigned'?(p.release?.status??'Assigned'):p.status}</span>
 <p>{p.hook}<br/>{p.payoff}</p>{p.category==='clips'&&<p className="soft">Streamer moment</p>}{p.category==='screen'&&<p className="soft">Screen commentary</p>}{!p.asset_id&&!p.moment_id&&<p className="soft">Original block-world demo.</p>}
 {p.report?.visual&&<p>Local vision · {p.report.visual}</p>}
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
 {posted&&<p className="soft">Published: {num(posted.views)} views · {num(posted.likes)} likes{posted.engaged_views!=null&&<> · {num(posted.engaged_views)} engaged views</>}{posted.avg_seconds!=null&&<> · {posted.avg_seconds.toFixed(1)} s average</>}{posted.shares!=null&&<> · {num(posted.shares)} shares</>} · {posted.avg_pct===null?'Retention unavailable':posted.avg_pct.toFixed(1)+'% average viewed'} · {num(posted.subs_gained)} subscribers gained</p>}
 {p.status==='failed'&&<Act path={'format/'+p.id+'/decision'} body={{action:'retry'}}>Retry</Act>}
 {p.report&&<a href={'/preview/'+p.id} download={'FactForge-'+p.id+'.mp4'}>Download MP4</a>}</div>
 </article>
}
export function Formats(){
 const {s,act,say}=useDesk(),[category,setCategory]=useState<'memes'|'screen'>('memes'),[format,setFormat]=useState<FormatId>('pov-twist'),[asset,setAsset]=useState(0),[hook,setHook]=useState(''),[payoff,setPayoff]=useState(''),[title,setTitle]=useState(''),[length,number]=useState(12),[start,setStart]=useState(''),[mute,setMute]=useState(true),[rights,setRights]=useState(''),[uploading,up]=useState(false),[query,setQuery]=useState('Roblox funny moments #shorts'),[searching,search]=useState(false),[scan,setScan]=useState<State['radar'][number]|null>(null),[scene,setScene]=useState(''),[writing,setWriting]=useState(false);
 const [audience,setAudience]=useState(0),[why,setWhy]=useState(''),[seeing,setSeeing]=useState(false);
 async function analyze(render:boolean){
  if(seeing||writing)return;
  const from=Number(start||0);
  setSeeing(true);
  try{
   const choice=render?await post<{format:FormatId;reason:string}>('format/recommend',{category,channel:audience||undefined}):{format,reason:why};
   const r=await post<{scene:string;title:string;hook:string;payoff:string}>('format/vision',{asset,start:from,length,category,format:choice.format});
   setFormat(choice.format);setWhy(choice.reason);setStart(String(from));setScene(r.scene);setHook(r.hook);setPayoff(r.payoff);setTitle(r.title);
   if(render)await act('format/generate',{category,format:choice.format,asset,hook:r.hook,payoff:r.payoff,title:r.title,length,mute,start:from},'Rendering an unassigned preview');
   else say('Check the draft against the footage before approving.');
  }catch(e){say((e as Error).message,true)}finally{setSeeing(false)}
 }
 const found=scan?.results??s.radar.find(r=>r.query===query.trim().toLowerCase())?.results??null;
 const active=s.previews.some(p=>['queued','rendering'].includes(p.status)),recipe=formats.find(f=>f.id===format)!;
 return <>
 <header className="top"><h1>Format Lab</h1><p>Generate first. Watch the preview. Decide where it goes.</p></header>
 <Panel title="Find viral formats"><form className="row" onSubmit={async e=>{e.preventDefault();search(true);try{const r=await post<State['radar'][number]>('format/search',{query});setScan(r)}catch(e){say((e as Error).message,true)}finally{search(false)}}}>
 <input aria-label="Search formats" value={query} onChange={e=>{setQuery(e.target.value);setScan(null)}} required minLength={3} maxLength={120}/><button className="btn" disabled={searching||!s.settings.googleApiKey}>{searching?'Searching…':'Find examples'}</button>
 </form>{!s.settings.googleApiKey&&<p className="soft">Add a free Google API key in Settings for recent YouTube title matches. Templates work offline.</p>}
 {s.radar.length>0&&<div className="row"><label>Recent radar searches <select value={query.toLowerCase()} onChange={e=>{setQuery(e.target.value);setScan(null)}}><option value={query.toLowerCase()}>{query}</option>{s.radar.filter(r=>r.query!==query.toLowerCase()).map(r=><option key={r.query} value={r.query}>{r.query} · {new Date(r.observed).toLocaleString()}</option>)}</select></label></div>}
 <p className="soft">Radar rotates searches every six hours with autopilot on. These are short-duration video title matches, not a global trending chart. Compare raw observations; inspect the actual formats.</p>
 {found?.map(f=><div key={f.id+f.name}><h3>{f.name}</h3><p className="soft">{f.examples.length} matching titles in the recent search sample. Inspect references for actual audio and editing.</p><ul>{f.examples.slice(0,3).map(v=><li key={v.id}><a href={'https://www.youtube.com/watch?v='+v.id} target="_blank" rel="noreferrer">{v.title}</a> · {num(v.views)} views{v.previous&&<> · previously {num(v.previous.views)} ({new Date(v.previous.observed).toLocaleString()})</>}</li>)}</ul><button className="btn" onClick={()=>setFormat(f.id)}>Use format</button></div>)}
 {found?.length===0&&<Empty>No recognized format titles in this search. Try another query.</Empty>}
 </Panel>
 <Panel title="Generate video"><form className="grid-form" onSubmit={async e=>{e.preventDefault();await act('format/generate',{category,format,asset:asset||null,hook,payoff,title,length,mute,start:asset&&start.trim()!==''?Number(start):null},'Rendering an unassigned preview')}}>
 <div className="field wide"><label>Learn from<select value={audience} onChange={e=>{setAudience(+e.target.value);setWhy('')}}><option value={0}>My preview decisions</option>{s.channels.filter(c=>c.linked).map(c=><option key={c.id} value={c.id}>{c.name} · audience history</option>)}</select></label>
 <button className="btn" type="button" onClick={async()=>{try{const r=await post<{format:FormatId;reason:string}>('format/recommend',{category,channel:audience||undefined});setFormat(r.format);setWhy(r.reason)}catch(e){say((e as Error).message,true)}}}>Suggest a format</button>
 <small>{why||'This only chooses a reference audience. Choose the upload account after approval.'}</small></div>
 <fieldset disabled={seeing} style={{display:'contents'}}><label className="field">Content category<select value={category} onChange={e=>{setCategory(e.target.value as 'memes'|'screen');setWhy('')}}><option value="memes">Original meme</option><option value="screen">Licensed film/TV commentary</option></select></label>
 {category==='screen'&&<p className="notice">Use only authorized footage and add substantive original commentary. Captions alone may not qualify for monetization.</p>}
 <label className="field">Format<select value={format} onChange={e=>setFormat(e.target.value as FormatId)}>{formats.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select><small>{recipe.description}</small></label>
 <label className="field">Footage<select value={asset} disabled={seeing} onChange={e=>{setAsset(+e.target.value);setScene('');setHook('');setPayoff('');setTitle('');setStart('')}}><option value={0}>Original animated demo (no footage)</option>{s.previewAssets.map(a=><option key={a.id} value={a.id}>{a.name} · {Math.round(a.duration)}s</option>)}</select></label>
 {!!asset&&<div className="field wide"><div className="row">
 <button className="btn" type="button" disabled={seeing||writing} onClick={()=>void analyze(false)}>{seeing?'Reading frames…':'Analyze footage and draft captions'}</button>
 <button className="btn primary" type="button" disabled={seeing||writing||active||uploading} onClick={()=>void analyze(true)}>Suggest format and render preview</button></div>
 <small>Uses four stills from the chosen interval, starting at zero if blank. Requires a local Ollama vision model. Replaces draft text.</small></div>}
 {!!asset&&<div className="field wide"><label>Describe the actual moment for AI captions (optional)<textarea value={scene} maxLength={1000} rows={2} placeholder="What happens in your footage, including the payoff?" onChange={e=>setScene(e.target.value)}/></label><button className="btn" type="button" disabled={writing||scene.trim().length<12} onClick={async()=>{setWriting(true);try{const r=await post<{hook:string;payoff:string;title:string}>('format/copy',{format,scene});setHook(r.hook);setPayoff(r.payoff);setTitle(r.title);say('Original captions drafted. Review before rendering.')}catch(e){say((e as Error).message,true)}finally{setWriting(false)}}}>{writing?'Writing…':'Draft captions with Ollama'}</button></div>}
 <label className="field wide">Setup caption<input maxLength={85} value={hook} required={!!asset} placeholder={recipe.hook} onChange={e=>setHook(e.target.value)}/></label>
 <label className="field wide">Payoff caption<input maxLength={85} value={payoff} required={!!asset} placeholder={recipe.payoff} onChange={e=>setPayoff(e.target.value)}/></label>
 <label className="field">Video title (optional)<input maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label>
 {!!asset&&<><label className="field">Duration (seconds)<input type="number" min={6} max={25} value={length} onChange={e=>number(+e.target.value)}/></label><label className="field">Start seconds (optional)<input type="number" min={0} step={0.1} value={start} onChange={e=>setStart(e.target.value)} placeholder="Auto"/></label><label className="inline"><input type="checkbox" checked={mute} onChange={e=>setMute(e.target.checked)}/> Replace source sound with original sound effects</label></>}
 </fieldset><div className="form-end"><button className="btn primary" disabled={seeing||writing||active||uploading||(category==='screen'&&!asset)}>{active?'Rendering…':'Generate preview'}</button></div>
 </form><div className="grid-form"><label className="field wide">Commercial-use rights<input value={rights} minLength={15} maxLength={500} placeholder="I recorded this gameplay; game publisher permits monetized videos." onChange={e=>setRights(e.target.value)}/></label>
 <label className="field">Add your own or authorized recording<input type="file" accept="video/*,.mkv" disabled={seeing||rights.trim().length<15||uploading} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;up(true);try{const r=await post<{id:number}>('format/assets?'+new URLSearchParams({name:f.name,rights: rights.trim()}),f);setAsset(r.id);say('Recording added')}catch(err){say((err as Error).message,true)}finally{up(false);e.target.value=''}}}/></label><p className="soft">File limit 512 MB. You must have the right to edit and monetize all footage and sound. No external video downloads.</p></div>
 </Panel>
 <Panel title="Preview inbox" side={<Act path="format/moment" done="Rendering best available streamer moment">Generate best streamer clip</Act>}>{s.previews.length?<div className="reviews">{s.previews.map(p=><PreviewCard key={p.id} p={p}/>)}</div>:<Empty>No previews yet. Generate one above; no account or model required.</Empty>}</Panel>
 </>
}
