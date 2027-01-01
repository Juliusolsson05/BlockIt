import { DEFAULTS } from './settings.js';
import { makeBar } from './bar.js';
import { youtube } from './sites/youtube.js';
import { x } from './sites/x.js';

const site = location.hostname.endsWith('youtube.com') ? youtube : x;
const MAX_HIDDEN_IN_A_ROW = 150;

const root = document.documentElement;
let settings = null;
let hiddenInARow = 0;

// Set before settings arrive, so nothing flashes on screen in the meantime.
root.dataset.blockit = 'on';

function decide(card, state, why = '') {
  if (card.dataset.focus !== state) {
    if (state === 'hide') hiddenInARow++;
    if (state === 'show') hiddenInARow = 0;
  }
  card.dataset.focus = state;
  card.dataset.focusWhy = why;
}

const waiting = new Map(); // card -> item
const shownInFeed = new Set();
let page = location.href;

function scan() {
  if (!settings?.enabled) return;
  if (page !== location.href) { page = location.href; hiddenInARow = 0; shownInFeed.clear(); }
  site.onPage(settings);
  root.dataset.blockit = site.filters() ? 'on' : 'off';
  if (!site.filters()) return report();
  warnIfBlind();
  let unfinished = false;
  for (const card of document.querySelectorAll(site.cards)) {
    if (card.parentElement.closest(site.cards)) continue;
    const item = site.read(card, settings);
    if (item.wait) { delete card.dataset.focus; delete card.dataset.focusKey; waiting.delete(card); unfinished = true; continue; }
    // Both sites reuse an element for something else while you scroll.
    const key = JSON.stringify([item, site.rule(settings)]);
    if (card.dataset.focusKey === key) continue;
    card.dataset.focusKey = key;
    waiting.delete(card);
    if (item.skip) decide(card, 'show', 'not judged');
    else if (item.hide) decide(card, 'hide', item.hide);
    else { delete card.dataset.focus; waiting.set(card, item); }
  }
  if (unfinished) schedule(500);
  stopFeed();
  report();
  ask();
}

// When a site redesigns its page the filter finds nothing, which looks the same as
// having nothing to hide. Saying so is better than failing in silence.
let blindSince = 0;
function warnIfBlind() {
  if (!site.isBlind()) {
    if (blindSince && said.startsWith(BLIND)) notice('');
    blindSince = 0;
    return;
  }
  blindSince ||= Date.now();
  if (Date.now() - blindSince > 5000) notice(BLIND, 'This site changed its page, so BlockIt needs an update.');
  else schedule(1000);
}
const BLIND = 'Nothing is filtered here';

// A feed with nothing in it looks broken, so say that the rule did it.
const STRICT = 'Your rule hides everything so far';
function warnIfStrict() {
  if (root.hasAttribute('data-blockit-paused')) return;
  if (site.isLimited() && hiddenInARow >= 25 && !shownInFeed.size) notice(STRICT, 'Click the BlockIt icon to loosen it.');
  else if (said.startsWith(STRICT)) notice('');
}

// Ends the feed after a set number of items. It also stops when nothing fits for
// a long time: hidden items never fill the screen, so the site would load forever.
function stopFeed() {
  let last = null;
  if (site.isLimited() && settings.feedLimit > 0) {
    for (const card of document.querySelectorAll('[data-focus="show"]')) {
      const id = card.dataset.focusKey;
      if (shownInFeed.has(id)) { last = card; continue; }
      if (shownInFeed.size < settings.feedLimit) { shownInFeed.add(id); last = card; } else decide(card, 'hide', 'feed limit');
    }
  }
  const full = shownInFeed.size >= settings.feedLimit && settings.feedLimit > 0 && site.isLimited();
  const nothing = hiddenInARow >= MAX_HIDDEN_IN_A_ROW;
  const wasPaused = root.hasAttribute('data-blockit-paused');
  root.toggleAttribute('data-blockit-paused', full || nothing);
  // Only the final allowed post sets the floor: X removes posts far from the
  // screen, so after scrolling up the last one present is a much earlier one.
  const final = [...shownInFeed].at(-1);
  if (full && last?.dataset.focusKey === final) floor = last.getBoundingClientRect().bottom + scrollY;
  else if (!full && !nothing) floor = Infinity;
  else if (nothing && floor === Infinity) floor = scrollY + innerHeight;
  // Beside a video the list just stops: a message there would sit on the player.
  if ((full || nothing) !== wasPaused && location.pathname !== '/watch') notice(full ? `That was your ${settings.feedLimit}` : nothing ? 'Nothing more fits your rule' : '', full ? 'The feed ends here. Search if you need something.' : `The last ${MAX_HIDDEN_IN_A_ROW} were all hidden.`);
}

// X loads more based on how far down you are and has no element to switch off,
// so the page itself must not go further down than the last allowed post.
let floor = Infinity;
addEventListener('scroll', () => {
  const lowest = Math.max(0, floor - innerHeight * 0.6);
  if (settings?.enabled && site === x && scrollY > lowest) scrollTo({ top: lowest, behavior: 'instant' });
}, { passive: true });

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
      const rule = site.rule(settings);
      const answer = await chrome.runtime.sendMessage({ to: 'background', type: 'judge', kind: site.kind, rule, items: batch.map(([, item]) => item) });
      if (answer?.error) { notice('BlockIt could not start', `Nothing is shown until it works. ${answer.error}`, 'Try again', () => location.reload()); break; }
      if (!answer?.verdicts) { notice('Starting BlockIt', 'This takes a few seconds.'); await new Promise((r) => setTimeout(r, 400)); continue; }
      if (!root.hasAttribute('data-blockit-paused') && !said.startsWith(STRICT)) notice('');
      batch.forEach(([card, item], i) => {
        if (waiting.get(card) !== item) return; // changed while we were asking
        waiting.delete(card);
        if (rule === site.rule(settings)) decide(card, answer.verdicts[i].ok ? 'show' : 'hide', `score ${answer.verdicts[i].score.toFixed(1)}`);
      });
      stopFeed();
      warnIfStrict();
    }
  } catch {
    // Happens in tabs left open while the extension is updated.
    notice('BlockIt was updated', 'This page still runs the old version.', 'Reload', () => location.reload());
  } finally { asking = false; schedule(); }
}

let said = '';
function notice(title, detail, button, onClick) {
  const text = `${title}${detail}`;
  if (text === said || !document.body) return;
  said = text;
  document.getElementById('blockit-notice')?.remove();
  if (title) makeBar('blockit-notice', { title, detail, button, onClick });
}

let timer, due = Infinity;
function schedule(delay = 100) {
  const at = Date.now() + delay;
  if (at >= due) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(() => { due = Infinity; scan(); }, delay);
}

function apply(next) {
  settings = next;
  root.dataset.blockit = next.enabled ? 'on' : 'off';
  root.toggleAttribute('data-blockit-no-extras', next.enabled && next.hideExtras);
  root.toggleAttribute('data-blockit-no-related', next.enabled && !next.showRelated);
  hiddenInARow = 0;
  shownInFeed.clear();
  floor = Infinity;
  // Items cut off by the old limit or rule get a new chance.
  for (const card of document.querySelectorAll('[data-focus-key]')) delete card.dataset.focusKey;
  if (!next.enabled) { waiting.clear(); notice(''); root.removeAttribute('data-blockit-paused'); }
  site.onPage(next);
  report();
  schedule(0);
}

site.start(() => settings);
chrome.storage.local.get(DEFAULTS).then(apply);
chrome.storage.onChanged.addListener(() => chrome.storage.local.get(DEFAULTS).then(apply));
new MutationObserver(() => schedule()).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'title'] });
document.addEventListener('yt-navigate-finish', () => schedule(0));
