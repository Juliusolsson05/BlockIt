// Really holds the button: 15 seconds must do nothing, 20 must turn the filter off.
import { openWithExtension } from './chrome.mjs';
const { browser, id } = await openWithExtension({ headless: true, defaultViewport: { width: 360, height: 600 } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await browser.newPage();
await page.goto(`chrome-extension://${id}/popup.html`);
await page.waitForSelector('#off:not([hidden])');
const on = () => page.evaluate(async () => (await chrome.storage.local.get('enabled')).enabled);
const box = await (await page.$('#off')).boundingBox();
// Chrome never makes a popup taller than 600 pixels.
if (box.y + box.height > 600) throw new Error('The off button is below the visible part of the popup');
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/popup.png` });
await page.mouse.move(box.x + 50, box.y + 20);
await page.mouse.down(); await wait(15000);
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/popup-hold.png` });
await page.mouse.up(); await wait(6000);
console.log('released after 15s, still on 6s later:', await on());
const t = Date.now(); await page.mouse.down();
while (await on() && Date.now() - t < 25000) await wait(50);
await page.mouse.up();
console.log(`turned off after ${((Date.now() - t) / 1000).toFixed(1)}s, on = ${await on()}`);
await page.click('#on'); await wait(200);
console.log('one click turns it back on:', await on());
await browser.close();
