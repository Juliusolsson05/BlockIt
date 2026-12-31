// Opens live YouTube with the extension and lists what it shows and hides.
import { openWithExtension } from './chrome.mjs';
const { browser } = await openWithExtension({ headless: true, defaultViewport: { width: 1400, height: 1300 } });
// SOCS=CAI is YouTube's own "reject all cookies" answer; without it some pages stop at the consent form.
await browser.setCookie({ name: 'SOCS', value: 'CAI', domain: '.youtube.com', path: '/', secure: true });
const only = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const look = async (name, url) => {
  if (only.length && !only.includes(name)) return;
  const page = await browser.newPage();
  page.on('pageerror', (e) => /focus|chrome/.test(e.stack) && console.log('ERROR', e.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await wait(9000);
  const r = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-focus]')].map((c) => ({ state: c.dataset.focus, why: c.dataset.focusWhy, title: (c.querySelector('#video-title, h3')?.textContent || '').trim().slice(0, 60), seen: !!c.offsetHeight && getComputedStyle(c).visibility === 'visible' }));
    const visible = (q) => [...document.querySelectorAll(q)].filter((e) => e.offsetHeight && getComputedStyle(e).visibility !== 'hidden').length;
    return { url: location.pathname, cards, shorts: visible('a[href^="/shorts/"], a[title="Shorts"], ytm-shorts-lockup-view-model'), unjudged: visible(':is(ytd-rich-item-renderer,ytd-video-renderer,yt-lockup-view-model):not([data-focus],[data-focus] *)'), blank: document.querySelectorAll(':is(ytd-rich-item-renderer,ytd-video-renderer,yt-lockup-view-model):not([data-focus],[data-focus] *)').length, notice: document.getElementById('focus-filter-notice')?.textContent };
  });
  console.log(`\n## ${name} -> ${r.url} | ${r.cards.length} judged, visible Shorts: ${r.shorts}, still blank: ${r.blank}, notice: ${r.notice || 'none'}`);
  for (const c of r.cards.slice(0, 14)) console.log(`  ${c.state}${c.state === 'show' !== c.seen ? ' (MISMATCH)' : ''} [${c.why}] ${c.title}`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
await Promise.all([
  look('search-business', 'https://www.youtube.com/results?hl=en&search_query=startup+advice'),
  look('search-junk', 'https://www.youtube.com/results?hl=en&search_query=mrbeast'),
  look('watch', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&hl=en'),
  look('shorts', 'https://www.youtube.com/shorts/aqz-KE-bpKQ'),
  look('channel', 'https://www.youtube.com/@ycombinator/videos?hl=en'),
]);
await browser.close();
