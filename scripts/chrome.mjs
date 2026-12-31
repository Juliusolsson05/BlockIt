import path from 'node:path';
import puppeteer from 'puppeteer-core';

// A throwaway profile, so tests never touch the user's own Chrome.
export async function openWithExtension(options = {}) {
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    pipe: true, enableExtensions: [path.resolve('extension')], args: ['--lang=en-US'], protocolTimeout: 60000, ...options,
  });
  const worker = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('background.js'), { timeout: 15000 });
  return { browser, worker: await worker.worker(), id: new URL(worker.url()).host };
}

export async function ask(page, message) {
  for (;;) {
    const answer = await page.evaluate((m) => chrome.runtime.sendMessage({ to: 'background', ...m }), message);
    if (answer?.error) throw new Error(answer.error);
    if (!answer?.loading) return answer;
    await new Promise((r) => setTimeout(r, 100));
  }
}
