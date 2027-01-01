// Checks the feed limit, ads and hidden extras on stand-ins for the two main feeds.
// The real ones need a signed-in account, so the page structure here is a copy:
// it cannot tell you whether YouTube or X has changed theirs.
import { readFileSync } from 'node:fs';
import { openWithExtension } from './chrome.mjs';

const { knowledge, slop } = JSON.parse(readFileSync('test/posts.json'));
const { show: videos, hide: unwanted } = JSON.parse(readFileSync('test/videos.json'))[0];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { browser, worker } = await openWithExtension({ headless: true, defaultViewport: { width: 1300, height: 900 } });
// Installing reloads open tabs, which would interrupt a page that is just opening.
await wait(1500);
// A short feed, because the model needs a moment for every post.
const LIMIT = 8;
await worker.evaluate((feedLimit) => chrome.storage.local.set({ feedLimit }), LIMIT);
const settled = (page) => page.waitForFunction(() => document.documentElement.hasAttribute('data-blockit-paused')
  || ![...document.querySelectorAll('ytd-rich-item-renderer, yt-lockup-view-model, [role="article"], article')].some((c) => !c.closest('[data-focus]') && c.getBoundingClientRect().top < innerHeight), { timeout: 20000, polling: 100 });

async function open(url, body, script) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', (request) => (request.isNavigationRequest()
    ? request.respond({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><body>${body}<script>${script}</script>` })
    : request.url().startsWith('https://i.ytimg.com') ? request.continue() : request.abort()));
  await page.goto(url);
  return page;
}
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`); if (!ok) process.exitCode = 1; };

// X loads more by how far down you are, YouTube when its loading element comes near.
const byPosition = '() => scrollY + innerHeight > document.body.scrollHeight - 900';
const byLoader = '() => { const e = document.querySelector("ytd-continuation-item-renderer"); return e.offsetHeight > 0 && e.getBoundingClientRect().top < innerHeight + 900; }';
const endless = (make, nearEnd) => `
  const list = document.getElementById('list'); let n = 0;
  const more = () => { for (let i = 0; i < 20; i++) list.insertAdjacentHTML('beforeend', (${make})(n++)); };
  more(); setInterval(() => { if (n < 600 && (${nearEnd})()) more(); }, 100);`;

const posts = Array.from({ length: Math.max(knowledge.length, slop.length) }, (_, i) => [knowledge[i % knowledge.length], slop[i % slop.length]]).flat();
const xPage = await open('https://x.com/home', `
  <div data-testid="sidebarColumn"><input id="search"><section id="trends">Trends</section><aside id="follow">Who to follow</aside></div>
  <a data-testid="AppTabBar_Explore_Link">Explore</a><div id="list"></div>`,
  `const posts = ${JSON.stringify(posts).replaceAll('<', '\\u003c')};` + endless(`(n) => {
    const article = '<article data-testid="tweet" style="display:flex;min-height:180px"><a href="/user' + n + '/status/' + (1000 + n) + '"><time>1h</time></a><div data-testid="tweetText"></div></article>';
    setTimeout(() => { const t = document.querySelector('a[href$="/' + (1000 + n) + '"]').parentElement.querySelector('[data-testid=tweetText]'); if (!t.textContent) t.textContent = posts[n % posts.length] + ' (' + n + ')'; });
    return '<div data-testid="cellInnerDiv">' + (n % 10 === 9 ? '<div data-testid="placementTracking">' + article + '</div>' : article) + '</div>'; }`, byPosition));

// The page X is moving to, copied from a public profile in January 2027.
const newX = await open('https://x.com/home', '<nav><a href="/explore" data-testid="AppTabBar_Explore_Link">Explore</a></nav><main><ul id="list"></ul></main><div><div><input id="search"></div><div><div><h2><span>Today’s News</span></h2><p>News</p></div></div><section id="trends"><div>What’s happening</div><p>Trend</p></section><div id="follow"><h2>Who to follow</h2></div></div>',
  `const posts = ${JSON.stringify(posts).replaceAll('<', '\\u003c')};` + endless(`(n) => {
    setTimeout(() => { const t = document.getElementById('p' + n + '-text'); if (!t.textContent) t.textContent = posts[n % posts.length] + ' (' + n + ')'; });
    return '<li><div role="article" data-href="/user' + n + '/status/' + (1000 + n) + '" style="min-height:180px"><article role="none"><a href="/user' + n + '/status/' + (1000 + n) + '">' + (n % 10 === 9 ? '</a><span class="ad">Ad</span>' : '1h</a>') + '<div dir="auto" lang="en"><span id="p' + n + '-text"></span></div></article></div></li>'; }`, byPosition));
const unknownX = await open('https://x.com/home', Array.from({ length: 5 }, (_, i) => `<p><a href="/a/status/${i}">A post in a page nobody has seen yet</a></p>`).join(''), '');

// Nothing on this page changes after loading, so every post is read exactly once.
const still = (card) => [0, 1, 2].map((i) => `<div>${card('Hiring lesson after 50 interviews: a paid two-day trial told us more than six rounds of talks', `/u/status/${i + 1}`)}</div>`).join('');
const stillPages = {
  'X': await open('https://x.com/home', still((t, a) => `<article data-testid="tweet"><a href="${a}"><time>1h</time></a><div data-testid="tweetText">${t}</div></article>`), ''),
  'New X': await open('https://x.com/home', still((t, a) => `<div role="article" data-href="${a}"><a href="${a}">1h</a><div lang="en">${t}</div></div>`), ''),
};

const ytPage = await open('https://www.youtube.com/', '<div id="list"></div><ytd-continuation-item-renderer>loading</ytd-continuation-item-renderer>',
  `const videos = ${JSON.stringify(videos).replaceAll('<', '\\u003c')};` + endless(`(n) => {
    const v = videos[n % videos.length], id = v.id;
    return '<ytd-rich-item-renderer style="display:block;height:180px"><a href="/watch?v=' + id + '&n=' + n + '"><span>' + (n % 5 === 4 ? '4:10' : '25:10') + '</span></a><h3>' + v.title.replaceAll('<', '') + ' ' + n + '</h3></ytd-rich-item-renderer>'; }`, byLoader));

for (const [name, page] of [['X', xPage], ['New X', newX], ['YouTube', ytPage]]) {
  await page.bringToFront();
  await wait(500);
  for (let i = 0; i < 12; i++) { await settled(page); await page.evaluate(() => scrollBy(0, 700)); await wait(150); }
  const look = () => page.evaluate(() => {
    const seen = (e) => e && e.offsetHeight > 0 && getComputedStyle(e).visibility === 'visible';
    const cards = [...document.querySelectorAll('[data-focus]')];
    return {
      shown: cards.filter(seen).length, short: cards.filter((c) => seen(c) && c.textContent.includes('4:10')).length,
      ads: cards.filter((c) => seen(c) && (c.closest('[data-testid=placementTracking]') || c.querySelector('.ad'))).length,
      trends: seen(document.getElementById('trends')) || seen(document.getElementById('follow')) || seen(document.querySelector('[data-testid=AppTabBar_Explore_Link]')),
      search: seen(document.getElementById('search')), total: document.querySelectorAll('#list > *').length, y: scrollY,
      notice: document.getElementById('blockit-notice')?.textContent,
    };
  });
  const end = await look();
  check(`${name} feed ends at ${LIMIT}`, end.shown === LIMIT, `${end.shown} shown, notice "${end.notice}"`);
  check(`${name} shows no ads or short videos`, end.ads + end.short === 0, `${end.ads} ads, ${end.short} short`);
  await wait(1500);
  const later = await look();
  check(`${name} stops loading more`, later.total === end.total && later.total < 600, `${end.total} then ${later.total} items loaded`);
  if (name !== 'YouTube') {
    check(`${name} hides trends, keeps search`, !end.trends && end.search, `trends ${end.trends}, search ${end.search}`);
    await page.evaluate(() => scrollTo(0, 0)); await wait(500);
    for (let i = 0; i < 24; i++) { await page.evaluate(() => scrollBy(0, 700)); await wait(60); }
    const again = await look();
    check(`${name} lets you scroll back to the same end`, Math.abs(again.y - end.y) < 50, `${end.y} then ${again.y}`);
  }
}

for (const [name, page] of Object.entries(stillPages)) {
  await page.bringToFront();
  await settled(page);
  const why = await page.evaluate(() => [...document.querySelectorAll('[data-focus]')].map((c) => `${c.dataset.focus} ${c.dataset.focusWhy}`));
  check(`${name} reads a post the first time`, why.length === 3 && why.every((w) => w.startsWith('show')), why.join(', '));
}

await unknownX.bringToFront();
await wait(7000);
const warning = await unknownX.evaluate(() => document.getElementById('blockit-notice')?.textContent);
check('Says so when a page is not recognised', /Nothing is filtered here/.test(warning), warning);

// Recommendations next to a video: gone by default, and filtered once allowed.
const mixed = [...videos.slice(0, 12), ...unwanted.slice(0, 12)];
const watch = await open('https://www.youtube.com/watch?v=abc', `<ytd-watch-flexy><div id="related">${mixed.map((v, i) => `
  <yt-lockup-view-model style="display:block;height:90px" data-wanted="${i < 12}"><a href="/watch?v=${v.id}"><span>${i === 0 ? '4:10' : '25:10'}</span></a><h3>${v.title.replaceAll('<', '')}</h3></yt-lockup-view-model>`).join('')}</div></ytd-watch-flexy>`, '');
await watch.bringToFront();
const related = () => watch.evaluate(() => {
  const seen = (e) => e.offsetHeight > 0 && getComputedStyle(e).visibility === 'visible';
  const count = (wanted) => [...document.querySelectorAll(`[data-wanted=${wanted}]`)].filter(seen).length;
  return { wanted: count(true), unwanted: count(false), short: seen(document.querySelector('[data-wanted]')) };
});
await settled(watch).catch(() => {});
const before = await related();
check('Recommendations are hidden by default', before.wanted + before.unwanted === 0, `${before.wanted + before.unwanted} shown`);
await worker.evaluate(() => chrome.storage.local.set({ showRelated: true }));
await wait(1000);
await settled(watch);
const after = await related();
check('Recommendations are filtered when allowed', after.wanted >= 4 && after.unwanted <= 2 && !after.short, `${after.wanted}/11 wanted shown, ${after.unwanted}/12 unwanted shown, short one shown: ${after.short}`);
await browser.close();
