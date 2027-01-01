import { guardLeaving } from '../leave.js';

const CARDS = 'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, yt-lockup-view-model';

// Length is found by its shape (12:34) and not by class name: YouTube renames
// its classes often, but the badge text always looks like this.
function findSeconds(card) {
  for (const part of card.querySelectorAll('a[href*="/watch"], ytd-thumbnail, yt-thumbnail-view-model')) {
    const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.data.trim();
      // Danish, Finnish and others write 12.34.
      if (/^\d{1,3}([:.]\d{2}){1,2}$/.test(text)) return text.split(/[:.]/).reduce((total, n) => total * 60 + Number(n), 0);
    }
  }
  return null;
}

// YouTube takes the badge away while a preview plays on hover. Without memory
// the video would then count as a live stream and be judged again.
const lengths = new Map();
const firstSeen = new WeakMap();

function readSeconds(card, id) {
  const seconds = findSeconds(card);
  if (seconds !== null) lengths.set(id, seconds);
  return seconds ?? lengths.get(id) ?? null;
}

export const youtube = {
  kind: 'video',
  cards: CARDS,
  rule: (settings) => settings.rule,
  filters: () => true,
  isMainFeed: () => location.pathname === '/',
  // The list next to a video is a feed too, and would also go on forever.
  isLimited: () => location.pathname === '/' || location.pathname === '/watch',

  isBlind: () => location.pathname === '/' && !document.querySelector(CARDS) && document.querySelectorAll('a[href^="/watch"]').length > 5,

  // Returns { skip } to leave a card alone, { hide } for a reason that needs no
  // model, { wait } when the card is still loading, or the video to judge.
  read(card, settings) {
    const link = card.querySelector('a[href*="/watch?v="]');
    if (!link) {
      if (card.querySelector('ytd-ad-slot-renderer')) return { hide: 'ad' };
      return card.querySelector('a[href*="list="], a[href^="/@"]') ? { skip: true } : { wait: true };
    }
    const url = new URL(link.href);
    const id = url.searchParams.get('v');
    const heading = card.querySelector('#video-title, h3 a, h3');
    const text = (heading?.getAttribute('title') || heading?.textContent || '').trim();
    if (!text) return { wait: true };
    // Mixes are endless playlists that YouTube puts together.
    if (settings.hideExtras && url.searchParams.get('list')?.startsWith('RD')) return { hide: 'mix' };
    const seconds = readSeconds(card, id);
    if (seconds === null) {
      // The badge can arrive after the title. A video that still has none after
      // a moment is a live stream, which has no length to compare.
      const seen = firstSeen.get(card);
      if (seen?.id !== id) firstSeen.set(card, { id, at: Date.now() });
      if (seen?.id !== id || Date.now() - seen.at < 2000) return { wait: true };
    }
    if (seconds !== null && seconds < settings.minMinutes * 60) return { hide: 'too short' };
    return { id, text };
  },

  start(getSettings) { guardLeaving(getSettings); },
  onPage(settings) {
    if (settings.enabled && location.pathname.startsWith('/shorts')) location.replace('/');
  },
};
