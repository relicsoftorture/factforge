import { settings } from './shared.js';
const $ = (id) => document.getElementById(id), saved = await settings();
$('app').value = saved.app; $('token').value = saved.token;
$('form').onsubmit = async (e) => {
  e.preventDefault();
  const u = new URL($('app').value), local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (!local && u.protocol !== 'https:') { $('status').textContent = 'Use https for an app on another computer, so the token stays private.'; $('status').className = 'bad'; return; }
  if (!local && !await chrome.permissions.request({ origins: [`${u.origin}/*`] })) { $('status').textContent = 'Chrome needs your permission to reach that address.'; $('status').className = 'bad'; return; }
  await chrome.storage.local.set({ app: u.origin, token: $('token').value.trim() });
  $('status').textContent = 'Saved.'; $('status').className = '';
};
