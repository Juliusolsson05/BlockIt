// Scores the built extension on posts and videos with known answers, through the same
// messages the pages send. "fresh" rules were written before, and never used for, tuning.
//   npm run bench -- [tuned|fresh|videos]
import { readFileSync } from 'node:fs';
import { openWithExtension, ask } from './chrome.mjs';

const json = (name) => JSON.parse(readFileSync(`test/${name}.json`));
const sets = { ...json('rules'), videos: json('videos').map(({ rule, show, hide }) => ({ rule, posts: [...show.map((v) => [v.title, true]), ...hide.map((v) => [v.title, false])] })) };
const { browser, id } = await openWithExtension({ headless: true });
const page = await browser.newPage();
await page.goto(`chrome-extension://${id}/popup.html`);
const start = performance.now();
await ask(page, { type: 'status' });
console.log(`model ready after ${((performance.now() - start) / 1000).toFixed(1)}s`);
for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(sets)) {
  const began = performance.now();
  let total = 0, count = 0;
  for (const { rule, posts } of sets[name]) {
    const { verdicts } = await ask(page, { type: 'judge', rule, items: posts.map(([text], i) => ({ id: i, text })) });
    const good = posts.filter(([, keep]) => keep).length, bad = posts.length - good;
    const kept = posts.filter(([, keep], i) => keep && verdicts[i].ok).length, hid = posts.filter(([, keep], i) => !keep && !verdicts[i].ok).length;
    total += (kept / good + hid / bad) / 2; count += posts.length;
    console.log(`  kept ${kept}/${good}, hid ${hid}/${bad}  ${rule.slice(0, 80)}`);
    if (process.env.MISSES) posts.forEach(([text, keep], i) => { if (keep !== verdicts[i].ok) console.log(`      ${keep ? 'lost' : 'leaked'} [${verdicts[i].why}] ${text.slice(0, 80)}`); });
  }
  console.log(`${name}: ${(total / sets[name].length).toFixed(2)} of 1, ${((performance.now() - began) / count).toFixed(0)} ms each\n`);
}
await browser.close();
