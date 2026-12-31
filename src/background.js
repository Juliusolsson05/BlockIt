import { HOLD_MS, DEFAULTS } from './settings.js';

let creating;
async function ensureModel() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: 'offscreen.html', reasons: ['WORKERS'], justification: 'Runs the video filter model on the GPU',
  }).finally(() => { creating = null; });
  await creating;
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.set({ ...DEFAULTS, ...(await chrome.storage.local.get()) });
  ensureModel();
  // Chrome does not add an extension to pages that are already open, so an open
  // tab would look as if the filter did nothing.
  for (const tab of await chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://x.com/*'] })) chrome.tabs.reload(tab.id);
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.to !== 'icon' || !sender.tab) return;
  chrome.action.setBadgeBackgroundColor({ color: message.enabled ? '#17633f' : '#a3341f' });
  chrome.action.setBadgeText({ tabId: sender.tab.id, text: message.enabled ? String(message.count) : 'off' });
});

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.to !== 'background') return;
  ensureModel()
    .then(() => chrome.runtime.sendMessage({ ...message, to: 'model' }))
    // The document exists slightly before its script listens; the page retries.
    .then((answer) => reply(answer || { loading: true }), () => reply({ loading: true }));
  return true;
});

// The 20 seconds are counted here and not in the popup, so letting go, closing
// the popup or clicking elsewhere all cut the connection and start over.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'hold-to-turn-off') return;
  const timer = setTimeout(() => chrome.storage.local.set({ enabled: false }), HOLD_MS);
  port.onDisconnect.addListener(() => clearTimeout(timer));
});
