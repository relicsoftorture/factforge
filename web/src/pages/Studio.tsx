import {useState} from 'react';
import {useDesk,when,type State} from '../api.ts';
import {Act,Panel} from '../ui.tsx';

const names:Record<string,string>={sync:'Account sync',trends:'Discover topics',games:'Rank trending PC games',radar:'Discover meme formats',clip_preview:'Preview best streamer moment',plan:'Fill queue',reflect:'Review results',local:'Check local model',produce:'Render next video',publish:'Release approved videos',tidy:'Clean old jobs',watch:'Scan sources',folder:'Check recordings',dig:'Find moments'};
function Task({job:j}:{job:State['automations'][number]}){
  const {s}=useDesk(), [minutes,set]=useState(j.minutes);
  return <tr><td><b>{names[j.name]??j.name}</b><small>{j.error??(j.ended?'Finished '+when(j.ended,s.now):'No completed run')}</small></td>
    <td>{s.running.includes(j.name)?'Running':!j.enabled?'Paused':!j.next?'Due':when(new Date(j.next).toISOString(),s.now)}</td>
    <td><input aria-label={j.name+' interval'} style={{width:85}} type="number" min={1} max={10080} value={minutes} onChange={e=>set(+e.target.value)}/></td>
    <td><div className="row"><Act path="automation" body={{name:j.name,minutes,enabled:!j.enabled}}>{j.enabled?'Pause':'Resume'}</Act>
    {minutes!==j.minutes&&<Act path="automation" body={{name:j.name,minutes,enabled:j.enabled}}>Save</Act>}
    {j.enabled&&<Act path={'run/'+j.name} done="Run requested" confirm={j.name==='publish'?'Release due videos on linked channels?':undefined}>Run now</Act>}</div></td></tr>
}
export function Studio(){
  const {s,act}=useDesk(),[busy,set]=useState(false);
  return <>
    <header className="top"><h1>Studio</h1><p>Produce a Short locally or let the scheduler fill your queue.</p></header>
    <Panel title="Sourced draft">
    {!s.channels.length?<p><a href="#channels">Create a local channel</a> first. No Google connection required.</p>:<form className="grid-form" onSubmit={async e=>{
      e.preventDefault(); const f=e.currentTarget, values=Object.fromEntries(new FormData(f)); set(true);
      if(await act('brief',{...values,channel:Number(values.channel)},'Queued for local review')){f.reset();location.hash='queue'}set(false);
    }}>
    <label className="field">Channel<select name="channel">{s.channels.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label className="field">Topic<input name="topic" required maxLength={150}/></label>
    <label className="field">Original angle<input name="angle" maxLength={400}/></label>
    <label className="field">Source URL<input name="source" placeholder="https://" type="url" required/></label>
    <label className="field wide">Verified notes<textarea name="evidence" required minLength={30} maxLength={3500} rows={4} placeholder="Summarize the source in your own words. Include enough detail to support each claim."/></label>
    <label className="field wide">Optional finished script<textarea name="script" maxLength={2500} rows={4} placeholder="Leave blank for Ollama. Or supply your own narration, one scene per line, to render without a writing model. Check facts yourself."/></label>
    <div className="form-end"><button className="btn primary" disabled={busy||!s.settings.autopilot}>Queue local draft</button></div>
    </form>}
    <p className="soft">Drafts stay local. {s.settings.autopilot?'':'Enable autopilot to process the queue. '}{!s.local.ready&&s.settings.zeroCost&&<a href="#settings">Set up Ollama in Settings.</a>}</p>
    </Panel>
    <Panel title="Automations"><p className="soft">Intervals in minutes. Pausing stops future starts. The master switch controls production and release. A run can finish with no eligible work.</p>
    <div className="scroll"><table><thead><tr><th>Task</th><th>Next check</th><th>Minutes</th><th>Controls</th></tr></thead><tbody>{s.automations.map(j=><Task key={j.name} job={j}/>)}</tbody></table></div></Panel>
  </>
}
