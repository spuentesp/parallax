// Scenes 0, 1, 2, 3 and 6. Scenes 2 and 3 use the running demo (`pnpm demo:qnx`).
//   VIDEO_DIR=$PWD/docs/qnx/video DEMO_LOG=/path/demo.log node docs/qnx/video/scripts/record.mjs [scenes]
// DEMO_LOG is the demo's output: the links are read from it.
import fs from 'node:fs';
import path from 'node:path';
import { sleep, startScene } from '../../../codegeist/video/scripts/lib.mjs';

const slide = (name) => `file://${path.resolve(import.meta.dirname, '../slides', name)}`;
const links = () =>
  [...fs.readFileSync(process.env.DEMO_LOG, 'utf8').matchAll(/(?:contracts|assessment)\s+(http\S+)/g)].map((m) => m[1]);

async function open(page, url) {
  await page.goto(url, { waitUntil: 'networkidle' });
  // The floating button covers the last finding.
  await page.addStyleTag({ content: 'button[class*="fixed"]{display:none!important}' }).catch(() => {});
}
async function pointAt(s, locator, ms = 900) {
  const b = await locator.first().boundingBox();
  if (b) await s.move(b.x + Math.min(b.width, 260), b.y + b.height / 2, ms);
}

const scenes = {
  async 0() {
    const s = await startScene('scene-0');
    await s.page.goto(slide('intro.html'));
    await sleep(800);
    s.mark('start');
    // Each step lands where the voice names it.
    for (const [n, ms] of [[1, 2400], [2, 6200], [3, 9800], [4, 4400]]) {
      await sleep(ms);
      await s.page.evaluate((n) => window.step(n), n);
    }
    await sleep(2400);
    s.mark('end');
    await s.finish();
  },
  async 1() {
    const s = await startScene('scene-1');
    await s.page.goto(slide('break.html'));
    await sleep(800);
    s.mark('start');
    await sleep(5500);
    await s.page.evaluate(() => window.step(1));
    await sleep(8000);
    await s.page.evaluate(() => window.step(2));
    await sleep(3500);
    await s.page.evaluate(() => window.step(3));
    await sleep(7000);
    s.mark('end');
    await s.finish();
  },
  async 2() {
    const s = await startScene('scene-2');
    const { page } = s;
    const [, , contracts] = links();
    const org = contracts.replace(/\/contracts\?.*/, '');
    await open(page, contracts);
    await open(page, org);
    await sleep(3000);
    // Give the map the whole width and zoom in until its labels can be read.
    await page.getByRole('button', { name: /structure/i }).last().click().catch(() => {});
    await page.getByRole('button', { name: /zoom in/i }).click();
    await sleep(1500);
    s.mark('start');
    await s.move(700, 320, 1200);
    await s.move(900, 330, 1800);
    await s.move(1080, 390, 1500);
    await sleep(4500);
    s.mark('cut1_from');
    await open(page, `${org}/contracts/detail?key=${encodeURIComponent('topic:qnx//dev/gpio')}&service=rpi-gpio`);
    await page.getByText('Message layout').waitFor();
    await sleep(600);
    s.mark('cut1_to');
    await pointAt(s, page.getByText('resmgr/main.c:699'));
    await sleep(2200);
    await pointAt(s, page.getByText('rpi_gpio_msg_t'));
    await sleep(2600);
    await pointAt(s, page.getByText(/Copied in/).nth(1));
    await sleep(3200);
    await s.scroll(900, 2500);
    await sleep(4000);
    s.mark('end');
    await s.finish();
  },
  async 3() {
    const s = await startScene('scene-3');
    const { page } = s;
    await open(page, links()[1]);
    await page.getByText('DefinitionMismatch').first().waitFor();
    await sleep(800);
    s.mark('start');
    await sleep(1500);
    await pointAt(s, page.getByText('hdr.type, hdr.subtype, flags, value'));
    await sleep(5000);
    await pointAt(s, page.getByText(/5 of 5 repos/));
    await sleep(3000);
    await pointAt(s, page.getByText('brake-client/src/main.c:18'));
    await sleep(2500);
    await pointAt(s, page.getByText('NeedsInvestigation', { exact: true }));
    await sleep(4000);
    await pointAt(s, page.getByText('telemetry-client/src/main.c:16'));
    await sleep(2500);
    await pointAt(s, page.getByText('Verified', { exact: true }));
    await sleep(3000);
    s.mark('end');
    await s.finish();
  },
  async 6() {
    const s = await startScene('scene-6');
    await s.page.goto(slide('close.html'));
    await sleep(800);
    s.mark('start');
    await sleep(1800);
    await s.page.evaluate(() => window.step(1));
    await sleep(8000);
    s.mark('end');
    await s.finish();
  },
};
for (const n of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(scenes)) await scenes[n]();
