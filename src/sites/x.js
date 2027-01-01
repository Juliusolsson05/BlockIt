// Places where you went for something specific, or where a hidden post would be a
// message you miss.
const UNFILTERED = /^\/(notifications|messages|settings|compose|jobs|i\/(bookmarks|chat|grok))/;
const STATUS = /^\/([^/]+)\/status\/(\d+)/;

const isHome = () => location.pathname === '/home' || location.pathname === '/';
// The new page has no mark for ads other than the word itself.
const AD = /^(Ad|Promoted|Annons|Reklam|Anzeige|Gesponsert|Sponsorisé|Promocionado)$/;
const isAd = (card) => card.closest('[data-testid="placementTracking"]')
  || (card.dataset.href && [...card.querySelectorAll('span, div')].some((e) => !e.children.length && !e.closest('[lang]') && AD.test(e.textContent.trim())));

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
    const text = [...card.querySelectorAll(card.dataset.href ? 'div[lang]' : '[data-testid="tweetText"]')].map((part) => part.innerText).join('\n').trim();
    if (!text) return { hide: 'no text' };
    return { id, text: text.replace(/https?:\/\/\S+/g, '').trim() };
  },

  start() {},
  onPage() {},
};
