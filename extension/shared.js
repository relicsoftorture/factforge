export const DEFAULT_APP = 'http://localhost:4600';
export const settings = () => chrome.storage.local.get({ app: DEFAULT_APP, token: '' });

/** Send something to the app. Errors are written for the person reading them. */
export async function send(path, body) {
  const { app, token } = await settings();
  if (!token) throw new Error('Add your connection token in the extension options.');
  let r;
  try { r = await fetch(`${app}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); }
  catch { throw new Error(`Can't reach Master Control at ${app}. Is it running?`); }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error ?? `Master Control answered with status ${r.status}`);
  return out;
}

/** The address and time of the video on this tab. Runs only after you click or press the shortcut. */
export async function nowPlaying(tab) {
  if (!tab?.id || !isStream(tab.url)) throw new Error('Open a YouTube or Twitch stream first.');
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => { const v = [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth - a.clientWidth)[0]; return v ? { at: v.currentTime, live: !Number.isFinite(v.duration) } : null; },
  });
  if (!result) throw new Error('No video found on this page.');
  if (result.live) throw new Error('This is still live. Mark it once the stream is saved as a video.');
  return { url: tab.url, at: Math.floor(result.at) };
}
export function isStream(url = '') {
  try {
    const u = new URL(url), host = u.hostname.replace(/^(www|m)\./, '');
    return (host === 'youtube.com' && (u.pathname === '/watch' || u.pathname.startsWith('/live/'))) || (host === 'twitch.tv' && u.pathname.startsWith('/videos/'));
  } catch { return false; }
}
export const clock = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
