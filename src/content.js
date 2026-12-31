import { DEFAULTS } from './settings.js';
import { guardLeaving } from './leave.js';

const CARDS = ['ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer', 'ytd-grid-video-renderer', 'yt-lockup-view-model'];
const CARD = CARDS.join(',');
const MAX_HIDDEN_IN_A_ROW = 150;

const root = document.documentElement;
let settings = null;
let hiddenInARow = 0;
let timer;

// Set before settings arrive, so nothing flashes on screen in the meantime.
root.dataset.focusFilter = 'on';

function leaveShorts() {
  if (settings?.enabled !== false && location.pathname.startsWith('/shorts')) location.replace('/');
}

function readCard(card) {
  const link = card.querySelector('a[href*="/watch?v="]');
  const id = link && new URL(link.href).searchParams.get('v');
  const heading = card.querySelector('#video-title, h3 a, h3');
  const title = (heading?.getAttribute('title') || heading?.textContent || '').trim();
  return id && title ? { id, title } : null;
}

// Length is found by its shape (12:34) and not by class name: YouTube renames
// its classes often, but the badge text always looks like this.
function findSeconds(card) {
  for (const a of card.querySelectorAll('a[href*="/watch"], ytd-thumbnail, yt-thumbnail-view-model')) {
    const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.data.trim();
      // Danish, Finnish and others write 12.34.
      if (/^\d{1,3}([:.]\d{2}){1,2}$/.test(text)) return text.split(/[:.]/).reduce((total, part) => total * 60 + Number(part), 0);
    }
  }
  return null;
}

// YouTube takes the badge away while a preview plays on hover. Without memory
// the video would then count as a live stream and be judged again.
const lengths = new Map();
function readSeconds(card, id) {
  const seconds = findSeconds(card);
  if (seconds !== null) lengths.set(id, seconds);
  return seconds ?? lengths.get(id) ?? null;
}

function decide(card, state, why = '') {
  if (card.dataset.focus !== state) {
    if (state === 'hide') hiddenInARow++;
    if (state === 'show') hiddenInARow = 0;
  }
  card.dataset.focus = state;
  card.dataset.focusWhy = why;
}

const waiting = new Map(); // card -> video
const firstSeen = new WeakMap();

function scan() {
  if (!settings?.enabled) return;
  leaveShorts();
  for (const card of document.querySelectorAll(CARD)) {
    if (card.parentElement.closest(CARD)) continue;
    const video = readCard(card);
    if (!video) {
      // Playlists, channels and ads have no single video to judge. Ads go; the rest stay.
      if (card.querySelector('ytd-ad-slot-renderer')) decide(card, 'hide', 'ad');
      else if (card.querySelector('a[href*="list="], a[href^="/@"]')) decide(card, 'show', 'not a video');
      continue;
    }
    const seconds = readSeconds(card, video.id);
    // YouTube reuses the same element for another video while you scroll.
    const key = `${video.id}|${video.title}|${seconds}|${settings.rule}|${settings.minMinutes}`;
    if (card.dataset.focusKey === key) continue;
    if (seconds === null) {
      // The badge can arrive after the title. Give it a moment; a video that
      // still has none is a live stream, which has no length to compare.
      const seen = firstSeen.get(card);
      if (seen?.id !== video.id) firstSeen.set(card, { id: video.id, at: Date.now() });
      if (seen?.id !== video.id || Date.now() - seen.at < 2000) { delete card.dataset.focus; schedule(500); continue; }
    }
    card.dataset.focusKey = key;
    if (seconds !== null && seconds < settings.minMinutes * 60) { waiting.delete(card); decide(card, 'hide', 'too short'); continue; }
    delete card.dataset.focus;
    waiting.set(card, video);
  }
  // With a strict rule YouTube would keep loading new videos forever, because
  // the hidden ones never fill the screen.
  const wasPaused = root.hasAttribute('data-focus-paused');
  const paused = hiddenInARow >= MAX_HIDDEN_IN_A_ROW;
  root.toggleAttribute('data-focus-paused', paused);
  if (paused !== wasPaused) notice(paused ? 'Nothing more on this page fits your rule.' : '');
  report();
  ask();
}

// The number on the icon is the only sign that the filter works when what it
// does is make things disappear.
let reported;
function report() {
  const count = settings.enabled ? document.querySelectorAll('[data-focus="hide"]').length : 0;
  const state = `${settings.enabled}${count}`;
  if (state === reported) return;
  reported = state;
  chrome.runtime.sendMessage({ to: 'icon', enabled: settings.enabled, count }).catch(() => {});
}

let asking = false;
async function ask() {
  if (asking || !waiting.size) return;
  asking = true;
  try {
    while (waiting.size && settings.enabled) {
      const batch = [...waiting].slice(0, 12);
      const { rule } = settings;
      const answer = await chrome.runtime.sendMessage({ to: 'background', type: 'judge', rule, videos: batch.map(([, v]) => v) });
      if (answer?.error) { notice(`The filter could not start: ${answer.error}. Videos stay hidden.`); break; }
      if (!answer?.verdicts) { notice('Starting the filter…'); await new Promise((r) => setTimeout(r, 400)); continue; }
      if (!root.hasAttribute('data-focus-paused')) notice('');
      batch.forEach(([card, video], i) => {
        if (waiting.get(card) !== video) return; // changed while we were asking
        waiting.delete(card);
        if (rule === settings.rule) decide(card, answer.verdicts[i].ok ? 'show' : 'hide', `score ${answer.verdicts[i].score.toFixed(1)}`);
      });
    }
  } catch (e) {
    // Happens in tabs left open while the extension is updated.
    notice('The filter was updated. Reload this page.');
  } finally { asking = false; schedule(); }
}

function notice(text) {
  let bar = document.getElementById('focus-filter-notice');
  if (!text) return bar?.remove();
  if (!bar) { bar = document.createElement('div'); bar.id = 'focus-filter-notice'; document.body?.append(bar); }
  bar.textContent = text;
}

let due = Infinity;
function schedule(delay = 100) {
  const at = Date.now() + delay;
  if (at >= due) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(() => { due = Infinity; scan(); }, delay);
}

function apply(next) {
  settings = next;
  root.dataset.focusFilter = next.enabled ? 'on' : 'off';
  root.toggleAttribute('data-focus-no-suggestions', next.enabled && next.hideSuggestions);
  if (!next.enabled) { waiting.clear(); notice(''); root.removeAttribute('data-focus-paused'); }
  hiddenInARow = 0;
  leaveShorts();
  report();
  schedule(0);
}

guardLeaving(() => settings);
chrome.storage.local.get(DEFAULTS).then(apply);
chrome.storage.onChanged.addListener(() => chrome.storage.local.get(DEFAULTS).then(apply));
new MutationObserver(() => schedule()).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'title'] });
document.addEventListener('yt-navigate-start', () => { hiddenInARow = 0; });
document.addEventListener('yt-navigate-finish', () => { leaveShorts(); schedule(0); });
