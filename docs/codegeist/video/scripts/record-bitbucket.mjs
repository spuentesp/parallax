// Scene 8 (shown after the Jira panel): the same change in code review. A Bitbucket mirror of the
// repository, the OSP-10 pull request, the comment Parallax for Bitbucket posted on it, the
// "Refresh Parallax review" action and the "Parallax: no proven breaking change" merge check
// (recommended, not required, so it never blocks the demo; never press the dialog's Merge).
//   ATL_STATE=/path/state.json node docs/codegeist/video/scripts/record-bitbucket.mjs
import { sleep, startScene, stateFromEnv } from './lib.mjs';

const PR = 'https://bitbucket.org/one-atlas-bhik/openshell/pull-requests/6';
const s = await startScene('scene-8', { storageState: stateFromEnv() });
const { page } = s;

await page.goto(PR, { waitUntil: 'domcontentloaded' });
await page.getByText('Parallax impact').first().waitFor({ timeout: 90_000 });
// Off camera: dismiss Bitbucket's promotion card and collapse the sidebar for a wider column.
await page.getByRole('button', { name: 'Not now' }).first().click().catch(() => {});
await page.getByRole('button', { name: 'Collapse sidebar' }).first().click().catch(() => {});
await sleep(3000);

// Scroll the page (or its main scroll container) so an element lands at a given height, smoothly.
const bringTo = async (locator, y, ms = 2400) => {
  const box = await locator.first().boundingBox();
  if (!box) return console.log('not found');
  const handle = await locator.first().elementHandle();
  await page.evaluate(
    async ([el, dy, dur]) => {
      // The element's own scrollable ancestor: Bitbucket scrolls the main column, not the window.
      let t = el.parentElement;
      while (t && !(t.scrollHeight > t.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(t).overflowY))) {
        t = t.parentElement;
      }
      const target = t ?? document.scrollingElement;
      const from = target.scrollTop;
      const t0 = performance.now();
      await new Promise((done) => {
        const step = (now) => {
          const k = Math.min(1, (now - t0) / dur);
          const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
          target.scrollTop = from + dy * e;
          k < 1 ? requestAnimationFrame(step) : done();
        };
        requestAnimationFrame(step);
      });
    },
    [handle, box.y - y, ms],
  );
};

s.mark('start');
// The pull request: OSP-10 in its title and branch.
const title = page.getByText(/OSP-10 Remove the ListSandboxTemplates RPC/).first();
const tb = await title.boundingBox();
if (tb) await s.move(tb.x + 30, tb.y + tb.height / 2, 900);
await sleep(3200);
// Parallax's comment, from its headline...
await bringTo(page.getByText('Parallax impact'), 150);
await s.move(560, 200, 900);
await sleep(5500);
// ...through what changed, what the description predicts, and what to do next.
await bringTo(page.getByText('What the description predicts'), 150, 2600);
await sleep(4200);
await bringTo(page.getByText('What to do next'), 150, 2000);
await sleep(4600);

// Back to the top: the pull request's ••• menu, "Refresh Parallax review".
await page.evaluate(async () => {
  const el = document.querySelector('[data-testid="checksPassedCountHeader"]') ?? document.body;
  let t = el.parentElement;
  while (t && !(t.scrollHeight > t.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(t).overflowY))) t = t.parentElement;
  (t ?? document.scrollingElement).scrollTo({ top: 0, behavior: 'smooth' });
  await new Promise((r) => setTimeout(r, 1500));
});
const moreBtn = page.getByRole('button', { name: 'More actions' }).first();
const mb = await moreBtn.boundingBox();
await s.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
const item = page.getByRole('menuitem', { name: 'Refresh Parallax review' });
await item.waitFor({ timeout: 10_000 });
await sleep(900);
const ib = await item.boundingBox();
await s.click(ib.x + ib.width / 2, ib.y + ib.height / 2);
await sleep(1200);
s.mark('cut1_from');
const updated = async () => {
  for (const f of page.frames()) {
    if (await f.getByText(/review (updated|refreshed)/).count().catch(() => 0)) return true;
  }
  return false;
};
for (let i = 0; i < 60 && !(await updated()); i++) await sleep(500);
s.mark('cut1_to');
await sleep(3000);
await page.keyboard.press('Escape');
await sleep(1200);

// The merge check, in the sidebar: run it now and read its verdict.
const rerun = page.getByText('Rerun', { exact: true }).first();
await rerun.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
await sleep(1500);
const rb = await rerun.boundingBox();
await s.click(rb.x + rb.width / 2, rb.y + rb.height / 2);
await sleep(800);
s.mark('cut2_from');
await page.getByText(/Parallax proved a breaking change/).first().waitFor({ timeout: 60_000 });
await page.getByText(/Parallax proved a breaking change/).first().evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
await sleep(800);
s.mark('cut2_to');
const vb = await page.getByText(/Parallax proved a breaking change/).first().boundingBox();
await s.move(vb.x + 40, vb.y + vb.height / 2, 900);
await sleep(7000);
s.mark('end');
await s.finish();
