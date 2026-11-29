// Scene 8 (shown after the Jira panel): the same change in code review. A Bitbucket mirror of the
// repository, the OSP-10 pull request, and the comment Parallax for Bitbucket posted on it.
//   ATL_STATE=/path/state.json node docs/codegeist/video/scripts/record-bitbucket.mjs
import { sleep, startScene, stateFromEnv } from './lib.mjs';

const PR = 'https://bitbucket.org/one-atlas-bhik/openshell/pull-requests/2';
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
s.mark('end');
await s.finish();
