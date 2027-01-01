// Scores the built extension on hand-labelled real videos, through the same
// messages the YouTube page sends. Run after changing a model, rule.js or a cutoff.
import fs from 'node:fs';
import { openWithExtension, ask } from './chrome.mjs';

const { browser, id } = await openWithExtension({ headless: true });
const page = await browser.newPage();
await page.goto(`chrome-extension://${id}/popup.html`);
let t = performance.now();
await ask(page, { type: 'status' });
console.log(`model ready ${((performance.now() - t) / 1000).toFixed(1)}s`);
const all = [];
for (const set of JSON.parse(fs.readFileSync('test/videos.json'))) {
  const videos = [...set.show, ...set.hide], scores = [], oks = [];
  t = performance.now();
  for (let i = 0; i < videos.length; i += 12) {
    const { verdicts } = await ask(page, { type: 'judge', kind: 'video', rule: set.rule, items: videos.slice(i, i + 12).map((v) => ({ id: v.id, text: v.title })) });
    for (const v of verdicts) { scores.push(v.score); oks.push(v.ok); }
  }
  const ms = (performance.now() - t) / videos.length, n = set.show.length;
  const show = oks.slice(0, n).filter(Boolean).length, hide = oks.slice(n).filter((x) => !x).length;
  console.log(`${set.name.padEnd(10)} showed ${show}/${n} wanted, hid ${hide}/${set.hide.length} unwanted, ${ms.toFixed(0)}ms per video`);
  videos.forEach((v, i) => { if (oks[i] !== (i < n)) console.log(`   ${i < n ? 'lost  ' : 'leaked'} ${scores[i].toFixed(1).padStart(6)}  ${v.title.slice(0, 80)}`); });
  all.push({ name: set.name, show: scores.slice(0, n), hide: scores.slice(n) });
}
// "Keep most" on posts that were never trained on.
const posts = JSON.parse(fs.readFileSync('test/keep-most.json'));
for (const [kind, texts] of Object.entries(posts)) {
  const { verdicts } = await ask(page, { type: 'judge', kind: 'post', rule: 'Keep most posts, but remove engagement bait, dopamine slop and negativity', items: texts.map((text, i) => ({ id: kind + i, text })) });
  console.log(`keep most: ${verdicts.filter((v) => v.ok).length}/${texts.length} ${kind} posts shown`);
}
if (process.env.SWEEP) for (const c of [-6, -4, -3, -2, -1, 0, 1, 1.5, 2, 3, 4]) console.log(c, all.map((s) => { const up = s.name.includes('excl') ? (x) => x <= c : (x) => x > c; return `${s.name}: ${s.show.filter(up).length}/${s.show.length} ${s.hide.filter((x) => !up(x)).length}/${s.hide.length}`; }).join(' | '));
await browser.close();
