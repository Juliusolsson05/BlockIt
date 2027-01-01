// Places where you went for something specific, or where a hidden post would be a
// message you miss.
const UNFILTERED = /^\/(notifications|messages|settings|compose|jobs|i\/(bookmarks|chat|grok))/;
const STATUS = /^\/([^/]+)\/status\/(\d+)/;

export const x = {
  kind: 'post',
  cards: 'article[data-testid="tweet"]',
  rule: (settings) => settings.postRule,
  filters: () => !UNFILTERED.test(location.pathname),
  isMainFeed: () => location.pathname === '/home',
  isLimited: () => location.pathname === '/home',

  read(card, settings) {
    // The time stamp links to the post itself; other links can go to a quoted post.
    const link = card.querySelector('a[href*="/status/"]:has(time)');
    const [, author, id] = link?.getAttribute('href').match(STATUS) || [];
    if (!id) return card.closest('[data-testid="placementTracking"]') ? { hide: 'ad' } : { wait: true };
    if (card.closest('[data-testid="placementTracking"]')) return { hide: 'ad' };
    const open = location.pathname.match(STATUS);
    // On the page of one post: that post, and the thread its author wrote.
    if (open && (id === open[2] || author.toLowerCase() === open[1].toLowerCase())) return { skip: true };
    const text = [...card.querySelectorAll('[data-testid="tweetText"]')].map((part) => part.innerText).join('\n').trim();
    if (!text) return { hide: 'no text' };
    return { id, text: text.replace(/https?:\/\/\S+/g, '').trim() };
  },

  start() {},
  onPage() {},
};
