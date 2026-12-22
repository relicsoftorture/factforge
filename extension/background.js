import { nowPlaying, send } from './shared.js';

const flash = async (ok, title) => {
  await chrome.action.setBadgeBackgroundColor({ color: ok ? '#123a31' : '#d33a2a' });
  await chrome.action.setBadgeText({ text: ok ? '✓' : '!' });
  await chrome.action.setTitle({ title });
  setTimeout(() => { void chrome.action.setBadgeText({ text: '' }); }, 4000);
};
const attempt = async (work) => { try { await flash(true, await work()); } catch (e) { await flash(false, e.message); } };

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'stamps', title: 'Send these timestamps to Master Control', contexts: ['selection'], documentUrlPatterns: ['https://*.youtube.com/*', 'https://*.twitch.tv/*'] });
    chrome.contextMenus.create({ id: 'campaign', title: 'Send this campaign to Master Control', contexts: ['selection'] });
  });
});

/** The selection as the page shows it. The menu's own copy loses line breaks, which separate timestamps. */
async function selected(info, tab) {
  const [{ result } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => String(getSelection()) }).catch(() => []);
  return (result || info.selectionText || '').slice(0, 20000);
}
chrome.contextMenus.onClicked.addListener((info, tab) => attempt(async () => {
  const text = await selected(info, tab);
  if (info.menuItemId === 'stamps') { const r = await send('/api/moments', { url: tab.url, text }); return `${r.added} moments added to "${r.stream}"`; }
  const r = await send('/api/intake', { text }); const list = Array.isArray(r) ? r : r.campaigns ?? [];
  return `${list.length} sent, ${list.filter((c) => c.status === 'accepted').length} accepted`;
}));
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'mark') void attempt(async () => { const r = await send('/api/moments', { ...await nowPlaying(tab), note: '' }); return r.added ? `Marked in "${r.stream}"` : 'Already marked'; });
});
