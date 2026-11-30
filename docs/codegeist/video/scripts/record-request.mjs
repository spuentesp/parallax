// Scene 9 (shown after the Jira panel): a ticket links a pull request nobody has analysed yet.
// The panel offers "Analyse this pull request"; the server fetches it and analyses it (about three
// minutes, cut), then the panel shows the result. Starts a real analysis: run it once per take, on a
// ticket whose pull request has not been analysed.
//   ATL_STATE=/path/state.json ISSUE=OSP-11 node docs/codegeist/video/scripts/record-request.mjs
import { SITE, sleep, startScene, stateFromEnv } from './lib.mjs';

const ISSUE = process.env.ISSUE || 'OSP-11';
const s = await startScene('scene-9', { storageState: stateFromEnv() });
const { page } = s;

await page.goto(`${SITE}/browse/${ISSUE}`, { waitUntil: 'domcontentloaded' });
await page.getByRole('heading', { name: /WatchSandbox/i }).first().waitFor({ timeout: 60_000 });
await page.getByRole('button', { name: 'Collapse sidebar' }).click().catch(() => {});
const more = page.getByRole('button', { name: /More actions for Parallax/i });
if (await more.count()) {
  await more.first().click();
  await sleep(800);
  await page.getByRole('menuitem', { name: /remove|close|hide/i }).first().click().catch(() => {});
  await sleep(1500);
}
await page.mouse.move(640, 360);
await sleep(2000);
s.mark('start');

// On camera: the ticket, then open the panel.
await sleep(3000);
for (let attempt = 1; ; attempt++) {
  const apps = page.getByRole('button', { name: 'View app actions' }).first();
  const b = await apps.boundingBox();
  await s.click(b.x + b.width / 2, b.y + b.height / 2);
  const item = page.getByRole('menuitem', { name: /Parallax impact/i }).first();
  try {
    await item.waitFor({ state: 'visible', timeout: 6000 });
  } catch (e) {
    if (attempt >= 3) throw e;
    await page.keyboard.press('Escape');
    await sleep(1500);
    continue;
  }
  await sleep(700);
  const c = await item.boundingBox();
  await s.click(c.x + c.width / 2, c.y + c.height / 2);
  break;
}
await sleep(900);
s.mark('cut1_from');
const panel = page.frameLocator('iframe[src*="cdn.prod.atl"], iframe[src*="atl-paas"]').first();
const button = panel.getByRole('button', { name: 'Analyse this pull request' });
await button.waitFor({ timeout: 90_000 });
s.mark('cut1_to');

const bringTo = async (locator, y, ms = 2200) => {
  const box = await locator.first().boundingBox();
  if (!box) return;
  await page.evaluate(async ([dy, dur]) => {
    let el = document.querySelector('iframe[src*="cdn.prod.atl"], iframe[src*="atl-paas"]');
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    const target = el || document.scrollingElement;
    const from = target.scrollTop, t0 = performance.now();
    await new Promise((done) => {
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        target.scrollTop = from + dy * e;
        k < 1 ? requestAnimationFrame(step) : done();
      };
      requestAnimationFrame(step);
    });
  }, [box.y - y, ms]);
};

// The prediction, briefly, then the linked pull request and its button.
await sleep(2500);
await bringTo(panel.getByText('Linked pull request'), 260);
await sleep(1500);
const bb = await button.boundingBox();
await s.move(bb.x + bb.width / 2, bb.y + bb.height / 2, 900);
await sleep(2500);
await s.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
await panel.getByText(/Analysis is running|already available/).waitFor({ timeout: 60_000 });
await sleep(4000);

// Off camera: refresh the panel until the analysis is stored (OpenShell takes about 3 minutes).
s.mark('cut2_from');
const done = panel.getByText('What the pull request actually changed');
const deadline = Date.now() + 15 * 60_000;
while (!(await done.count())) {
  if (Date.now() > deadline) throw new Error('analysis did not finish in 15 minutes');
  await sleep(30_000);
  await panel.getByRole('button', { name: 'Refresh' }).first().click().catch(() => {});
  await sleep(8000);
}
await done.first().waitFor();
await sleep(1500);
await bringTo(done, 130, 10);
await sleep(1500);
s.mark('cut2_to');

// The result: headline, then what to do next.
await s.move(520, 230, 800);
await sleep(14_000);
await bringTo(panel.getByText(/what to do next/i), 170, 2000);
await sleep(7_000);
s.mark('end');
await s.finish();
