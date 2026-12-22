import { useState, type ReactNode } from 'react';
import { money, useDesk, type State } from '../api.ts';
import { Field, Panel } from '../ui.tsx';

const usesClaude = (s: State) => !s.settings.zeroCost && s.settings.anthropicKey;
const writes = (s: State) => usesClaude(s) || s.local.ready;

export function missing(s: State): string[] {
  const out: string[] = [];
  if (!s.channels.some(c=>c.export_only) && (!s.settings.googleClientId || !s.settings.googleClientSecret)) out.push('Google client');
  if (!writes(s)) out.push('the free writer');
  if (!s.channels.some((c) => c.linked || c.export_only)) out.push('a linked channel');
  return out;
}

type SecretKey = 'googleClientId' | 'googleClientSecret' | 'anthropicKey' | 'elevenLabsKey' | 'pexelsKey' | 'pixabayKey' | 'googleApiKey' | 'twitchClientId' | 'twitchClientSecret' | 'notifyUrl' | 'intakeToken';
function Secret({ k, label, hint }: { k: SecretKey; label: string; hint?: string }) {
  const { s, act } = useDesk(), [v, set] = useState(''), saved = s.settings[k];
  return <form className="secret" onSubmit={async (e) => { e.preventDefault(); if (await act('settings', { [k]: v.trim() }, `${label} saved`)) set(''); }}>
    <Field label={label} hint={hint}>{(id) => <div className="row"><input id={id} type="password" autoComplete="off" value={v} placeholder={saved ? 'Saved. Paste to replace' : 'Not set'} onChange={(e) => set(e.target.value)} /><button className="btn" disabled={!v.trim()}>Save</button>{saved && <button type="button" className="btn quiet" onClick={() => act('settings', { [k]: '' }, `${label} removed`)}>Remove</button>}</div>}</Field></form>;
}

function Limits() {
  const { s, act } = useDesk(), x = s.settings, [d, set] = useState({ rpm: x.rpm, subValue: x.subValue, longRpm: x.longRpm, longPerWeek: x.longPerWeek, maxPostsPerDay: x.maxPostsPerDay, submitWithinMinutes: x.submitWithinMinutes }), [topics, setTopics] = useState(x.blockedTopics.join(', '));
  const n = (k: keyof typeof d, label: string, hint: string, step = 1, max?: number) => <Field label={label} hint={hint}>{(id) => <input id={id} type="number" required min={k === 'rpm' || k === 'longRpm' ? 0.001 : 0} max={max} step={step} value={d[k]} onChange={(e) => set({ ...d, [k]: Number(e.target.value) })} />}</Field>;
  return <form className="grid-form" onSubmit={(e) => { e.preventDefault(); void act('settings', { ...d, blockedTopics: topics.split(',').map((t) => t.trim()).filter(Boolean) }, 'Limits saved'); }}>
    {n('maxPostsPerDay', 'Posts per day, all channels', `${s.today.uploads} today. Google allows 100 per project.`)}
    {n('longPerWeek', 'Long videos per channel per week', 'Each takes about an hour on a computer without a graphics card.', 1, 3)}
    {n('rpm', 'Assumed ad pay per 1,000 Shorts views ($)', 'A guess until a channel earns. Real revenue replaces it.', 0.001)}
    {n('longRpm', 'Assumed ad pay per 1,000 long video views ($)', 'Also a guess, and it varies a lot by niche and country.', 0.01)}
    {n('subValue', 'Value of a new subscriber ($)', 'Used only for scoring videos.', 0.01)}
    {n('submitWithinMinutes', 'Submit campaign links within (minutes)', 'Clipping guides often say 30. Check each campaign.')}
    <Field label="Topics to avoid" hint="Separate with commas.">{(id) => <textarea id={id} rows={2} value={topics} onChange={(e) => setTopics(e.target.value)} />}</Field>
    <div className="form-end"><button className="btn primary">Save limits</button></div></form>;
}

function Writer() {
  const { s, act } = useDesk(), l = s.local, models = ['qwen3.5:2b', 'qwen3.5:4b', 'qwen3.5:9b'], own = s.settings.localModel;
  return <div className="prose">
    <p>Scripts are written on this computer by {l.model}, an open model run by a free program called Ollama. Nothing is sent anywhere and there is no bill.</p>
    {l.ready ? <p><b>Ready.</b></p> : l.pulling !== null ? <><p><b>Downloading, {Math.floor(l.pulling * 100)}%.</b> This happens once.</p><div className="meter-bar" role="progressbar" aria-label="Download" aria-valuenow={Math.floor(l.pulling * 100)}><div style={{ width: `${l.pulling * 100}%`, background: 'var(--ch0)' }} /></div></>
      : l.running ? <div className="row"><button className="btn primary" onClick={() => void act('local/pull', {}, 'Downloading the writer')}>Download the writer{l.size ? ` (${l.size})` : ''}</button></div>
        : <><p>Ollama isn't running yet. Install it, open it once, then check again.</p><div className="row"><a className="btn primary" href="https://ollama.com/download" target="_blank" rel="noreferrer">Get Ollama</a><button className="btn" onClick={() => void act('local/check')}>Check again</button></div></>}
    {l.problem && <p className="notice bad">The download stopped: {l.problem}</p>}
    <Field label="Model" hint="Bigger writes better and slower. Automatic goes by this computer's memory.">{(id) => <select id={id} value={own} onChange={(e) => void act('settings', { localModel: e.target.value }, 'Model changed').then(() => act('local/check'))}><option value="">Automatic</option>{[...new Set([...models, own].filter(Boolean))].map((m) => <option key={m}>{m}</option>)}</select>}</Field>
  </div>;
}

function Paid() {
  const { s, act } = useDesk(), x = s.settings, [d, set] = useState({ claudeDailyBudget: x.claudeDailyBudget, voiceId: x.voiceId });
  return <>
    <label className="check"><input type="checkbox" checked={x.zeroCost} onChange={(e) => void act('settings', { zeroCost: e.target.checked }, e.target.checked ? 'Paid services are blocked' : 'Paid services with a saved key will be used')} /> <span><b>Never use a paid service</b><small>Turn this off to add a Claude or ElevenLabs key. While it's on, saved keys are ignored.</small></span></label>
    {!x.zeroCost && <><Secret k="anthropicKey" label="Claude API key" hint="Better scripts than the free writer. From platform.claude.com, billed separately from a Claude subscription." /><Secret k="elevenLabsKey" label="ElevenLabs API key" hint="A paid plan is needed. The free plan doesn't allow videos that earn money." />
      <form className="grid-form" onSubmit={(e) => { e.preventDefault(); void act('settings', d, 'Saved'); }}><Field label="Claude budget per day ($)" hint={`${money(s.today.claude)} used today. Writing stops at the limit.`}>{(id) => <input id={id} type="number" required min={0} step={0.5} value={d.claudeDailyBudget} onChange={(e) => set({ ...d, claudeDailyBudget: Number(e.target.value) })} />}</Field>
        <Field label="ElevenLabs voice ID">{(id) => <input id={id} value={d.voiceId} onChange={(e) => set({ ...d, voiceId: e.target.value })} />}</Field><div className="form-end"><button className="btn">Save</button></div></form></>}
  </>;
}

function Step({ ok, optional, title, children }: { ok: boolean; optional?: boolean; title: string; children: ReactNode }) {
  return <li className={ok ? 'ok' : ''}><h3>{title} <span>{ok ? 'Done' : optional ? 'Optional' : 'Needed'}</span></h3>{children}</li>;
}

export function Settings() {
  const { s, act } = useDesk(), x = s.settings, linked = s.channels.some((c) => c.linked || c.export_only);
  return <>
    <header className="top"><h1>Settings</h1><p>Keys are encrypted and stay on this computer. The app has to stay running for autopilot to work.</p></header>
    <Panel title="Set up"><ol className="steps">
      <Step ok={x.googleClientId && x.googleClientSecret} title="Tell Google about this app"><div className="prose"><p>In <a href="https://console.cloud.google.com/apis/library" target="_blank" rel="noreferrer">Google Cloud</a>, make one project and turn on <b>YouTube Data API v3</b> and <b>YouTube Analytics API</b>. Create an OAuth client of type <b>Web application</b> with this redirect address:</p><p><code>{s.redirect}</code></p><p>Then publish the app under Audience, so its status is <b>In production</b>. Left in Testing, Google signs every channel out after seven days.</p></div>
        <Secret k="googleClientId" label="Google client ID" /><Secret k="googleClientSecret" label="Google client secret" /></Step>
      <Step ok={writes(s)} title="Get the free writer"><Writer /></Step>
      <Step ok={linked} title="Link your channels"><p><a href="#channels">Go to Channels</a> and start with the lab.</p></Step>
      <Step ok={x.pixabayKey || x.pexelsKey} title="Add free footage"><Secret k="pixabayKey" label="Pixabay API key" hint="Free. Sign up at pixabay.com, and the key is shown on pixabay.com/api/docs." /><Secret k="pexelsKey" label="Pexels API key" hint="Also free, and tried first when you have it. Pexels has paused new keys for now. Without either key, Shorts show captions over moving colour and no long videos are made." /></Step>
      <Step ok={s.local.voice} optional title="A voice"><p className="prose">{s.local.voice ? 'Built in. It speaks on this computer and downloads itself the first time it is used. The same goes for listening to streams.' : 'The free voice is not installed. Close the app, run npm install in its folder, and start it again.'}</p></Step>
      <Step ok={x.googleApiKey || (x.twitchClientId && x.twitchClientSecret)} optional title="Streamer clips"><Secret k="googleApiKey" label="Google API key" hint="Same Google project as step 1: Credentials, Create credentials, API key. Reads public streams, comments and chapters." /><Secret k="twitchClientId" label="Twitch client ID" hint="Only for Twitch streamers. Register an app at dev.twitch.tv/console." /><Secret k="twitchClientSecret" label="Twitch client secret" /></Step>
      <Step ok={x.notifyUrl} optional title="Reminders on your phone"><Secret k="notifyUrl" label="Discord webhook or ntfy address" hint="Sends to-dos such as campaign links to submit, and problems." /></Step>
      <Step ok={x.intakeToken} optional title="The browser extension"><Secret k="intakeToken" label="Connection token" hint="Make up a long password and paste the same one into the extension." /><div className="prose"><p>In Chrome, open chrome://extensions, turn on Developer mode, choose Load unpacked and pick the <b>extension</b> folder inside this app. It marks moments while you watch a stream, sends timestamps from other clip-finder extensions, and sends campaigns from any site.</p></div></Step>
    </ol></Panel>
    <Panel title="Paid upgrades"><Paid /></Panel>
    <Panel title="Limits"><label className="check long-check"><input type="checkbox" checked={x.autoShorts} onChange={e=>void act('settings',{autoShorts:e.target.checked},'Shorts release policy saved')}/> Allow public posting without review for checked trend Shorts on linked Autopilot channels. Only enable for general audiences. Automated checks can miss errors.</label><label className="check long-check"><input type="checkbox" checked={x.reviewLong} onChange={(e) => void act('settings', { reviewLong: e.target.checked }, e.target.checked ? 'Long videos will wait for you' : 'Long videos will post by themselves')} /> <span><b>Check long videos before they post</b><small>Even on autopilot channels. The free writer still gets facts wrong, and a long video has room for many.</small></span></label><Limits /></Panel>
  </>;
}
