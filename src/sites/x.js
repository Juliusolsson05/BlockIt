import { keepsMost } from '../rule.js';

// Places where you went for something specific, or where a hidden post would be a
// message you miss.
const UNFILTERED = /^\/(notifications|messages|settings|compose|jobs|i\/(bookmarks|chat|grok))/;
const STATUS = /^\/([^/]+)\/status\/(\d+)/;

const isHome = () => location.pathname === '/home' || location.pathname === '/';
// The new page has no mark for ads other than the word itself.
const AD = /^(Ad|Promoted|Annons|Reklam|Anzeige|Gesponsert|Sponsorisé|Promocionado)$/;
const isAd = (card) => card.closest('[data-testid="placementTracking"]')
  || (card.dataset.href && [...card.querySelectorAll('span, div')].some((e) => !e.children.length && !e.closest('[lang]') && AD.test(e.textContent.trim())));

// X's new page does not mark the boxes beside the feed, so they are found by their
// titles. English and Swedish; X names them in the language of the account.
const BOXES = /^(Today[’']s News|What[’']s happening|Trends for you|Who to follow|You might like|Live on X|Dagens nyheter|Vad händer|Det här händer|Trender för dig|Vem du kan följa|Vilka ska du följa|Du kanske gillar)$/;
let boxesChecked = 0;
function markBoxes() {
  if (Date.now() - boxesChecked < 500) return;
  boxesChecked = Date.now();
  const titles = [];
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { data, parentElement } = texts.currentNode;
    if (data.length < 30 && BOXES.test(data.trim()) && !parentElement.closest(`${x.cards}, nav, [data-blockit-box]`)) titles.push(parentElement);
  }
  for (const title of titles) {
    // The box is the largest element around the title that holds nothing else of value.
    let box = title;
    const tooMuch = (e) => e === document.body || e.matches('main') || e.querySelector(`input, textarea, nav, main, [role="article"], article, [data-blockit-box]`) || titles.some((t) => t !== title && e.contains(t));
    while (box.parentElement && !tooMuch(box.parentElement)) box = box.parentElement;
    box.dataset.blockitBox = '';
  }
}

export const x = {
  kind: 'post',
  // X is replacing its site: the old page marks a post with a test id, the new one
  // (first seen January 2027) with a role and the post's address. Both are in use.
  cards: 'article[data-testid="tweet"], [role="article"][data-href*="/status/"]',
  rule: (settings) => settings.postRule,
  filters: () => !UNFILTERED.test(location.pathname),
  isMainFeed: () => isHome(),
  isLimited: () => isHome(),
  // Links to posts but no posts found: the page has changed again.
  isBlind: () => isHome() && !document.querySelector(x.cards) && document.querySelectorAll('a[href*="/status/"]').length > 2,

  read(card, settings) {
    // The time stamp links to the post itself; other links can go to a quoted post.
    const address = card.dataset.href || card.querySelector('a[href*="/status/"]:has(time)')?.getAttribute('href');
    const [, author, id] = address?.match(STATUS) || [];
    if (isAd(card)) return { hide: 'ad' };
    if (!id) return { wait: true };
    const open = location.pathname.match(STATUS);
    // On the page of one post: that post, and the thread its author wrote.
    if (open && (id === open[2] || author.toLowerCase() === open[1].toLowerCase())) return { skip: true };
    // Not innerText: that is empty while the post is invisible, which it is until judged.
    const text = [...card.querySelectorAll(card.dataset.href ? 'div[lang]' : '[data-testid="tweetText"]')].map((part) => part.textContent).join('\n').trim();
    // A picture alone cannot be judged, so it follows what the rule does by default.
    if (!text) return keepsMost(settings.postRule) ? { skip: true } : { hide: 'no text' };
    return { id, text: text.replace(/https?:\/\/\S+/g, '').trim() };
  },

  start() {},
  onPage() { if (document.body && isHome()) markBoxes(); },
};
