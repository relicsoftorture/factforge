import { clock, nowPlaying, send } from './shared.js';
const $ = (id) => document.getElementById(id), say = (text, bad) => { $('status').textContent = text; $('status').className = bad ? 'bad' : ''; };
$('options').onclick = (e) => { e.preventDefault(); void chrome.runtime.openOptionsPage(); };
let spot;
try {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  spot = await nowPlaying(tab); $('go').textContent = `Mark ${clock(spot.at)}`; $('go').disabled = false;
} catch (e) { say(e.message, true); }
$('form').onsubmit = async (e) => {
  e.preventDefault(); $('go').disabled = true; say('Sending');
  try { const r = await send('/api/moments', { ...spot, note: $('note').value.trim() }); say(r.added ? `Marked in "${r.stream}".` : 'That moment was already marked.'); }
  catch (x) { say(x.message, true); $('go').disabled = false; }
};
