// Scenes 1, 2, 3 and 6 for the QNX demo video.
//
// Usage (against live Fly or local preview):
//   VIDEO_DIR=$PWD/docs/qnx/video CHROMIUM=/usr/bin/chromium \
//     BASE_URL=http://127.0.0.1:8095 TOKEN=qnx-preview-local ORG_ID=ws_cluster_c \
//     node docs/qnx/video/scripts/record.mjs 2
//
// Or against `pnpm demo:qnx` output (DEMO_LOG):
//   VIDEO_DIR=$PWD/docs/qnx/video CHROMIUM=/usr/bin/chromium DEMO_LOG=/path/demo.log \
//     node docs/qnx/video/scripts/record.mjs
import fs from 'node:fs';
import path from 'node:path';
import { sleep, startScene } from '../../../codegeist/video/scripts/lib.mjs';

const slide = (name) => `file://${path.resolve(import.meta.dirname, '../slides', name)}`;

function demoLinks() {
  if (!process.env.DEMO_LOG) return [];
  return [
    ...fs
      .readFileSync(process.env.DEMO_LOG, 'utf8')
      .matchAll(/(?:contracts|assessment)\s+(http\S+)/g),
  ].map((m) => m[1]);
}

function qnxPageUrl() {
  if (process.env.BASE_URL) {
    const base = process.env.BASE_URL.replace(/\/$/, '');
    const orgId = process.env.ORG_ID ?? 'ws_cluster_c';
    const token = process.env.TOKEN ? `?token=${encodeURIComponent(process.env.TOKEN)}` : '';
    return `${base}/orgs/${orgId}/qnx${token}`;
  }
  const [, , contracts] = demoLinks();
  if (!contracts) throw new Error('Set BASE_URL (and TOKEN) or DEMO_LOG');
  return contracts.replace('/contracts', '/qnx');
}

function assessmentUrl() {
  if (process.env.ASSESSMENT_URL) return process.env.ASSESSMENT_URL;
  const links = demoLinks();
  if (links[1]) return links[1];
  throw new Error('Set ASSESSMENT_URL or DEMO_LOG for scene 3');
}

async function open(page, url) {
  await page.goto(url, { waitUntil: 'networkidle' });
  // Hide floating assistant dock toggle so findings and panels stay unobstructed.
  await page
    .addStyleTag({ content: 'button[class*="fixed"]{display:none!important}' })
    .catch(() => {});
}

async function pointAt(s, locator, ms = 850) {
  const b = await locator.first().boundingBox();
  if (b) await s.move(b.x + Math.min(b.width * 0.5, 220), b.y + b.height / 2, ms);
}

const scenes = {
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
    await open(page, qnxPageUrl());
    await page.getByRole('link', { name: '/dev/gpio' }).waitFor({ timeout: 20_000 });
    await sleep(800);

    s.mark('start');
    // 1. Show the Message paths overview (all 4 paths, labels, startup waitfor).
    await pointAt(s, page.getByRole('link', { name: '/dev/gpio' }));
    await sleep(1600);
    await pointAt(s, page.getByText(/own copy/i).first());
    await sleep(1800);
    await pointAt(s, page.getByText(/inferred \(prefix/i).first());
    await sleep(1600);

    // 2. Click rpi_gpio_msg_t for pre-edit struct impact (9 rebuild, 6 own copy).
    const structBtn = page.getByRole('button', { name: 'rpi_gpio_msg_t' });
    await pointAt(s, structBtn, 800);
    await structBtn.click();
    await page.getByText(/9 sites need a rebuild/i).waitFor({ timeout: 15_000 });
    await sleep(800);
    await pointAt(s, page.getByText(/9 sites need a rebuild/i));
    await sleep(2600);
    await pointAt(s, page.getByText(/hardware-component-samples\/common\/system\/gpio\/sys\/rpi_gpio\.h/i));
    await sleep(2400);

    // Clear selection so export panel sits cleanly at the top.
    const clearBtn = page.getByRole('button', { name: /clear selection/i });
    await pointAt(s, clearBtn, 600);
    await clearBtn.click();
    await sleep(400);

    // 3. Open versionable JSON snapshot export, then Mermaid diagram.
    const exportBtn = page.getByRole('button', { name: /export snapshot/i });
    await pointAt(s, exportBtn, 700);
    await exportBtn.click();
    await page.getByText(/"schema_version": 1/).waitFor({ timeout: 15_000 });
    await sleep(2400);

    const mermaidBtn = page.getByRole('button', { name: /mermaid diagram/i });
    await pointAt(s, mermaidBtn, 700);
    await mermaidBtn.click();
    await page.getByText(/flowchart LR/).waitFor({ timeout: 15_000 });
    await sleep(2400);

    // Close export panel and scroll briefly to show startup waitfor + Unresolved calls.
    const closeBtn = page.getByRole('button', { name: 'Close' });
    await pointAt(s, closeBtn, 500);
    await closeBtn.click();
    await sleep(300);
    await s.scroll(900, 1800);
    await sleep(1800);

    s.mark('end');
    await s.finish();
  },

  async 3() {
    const s = await startScene('scene-3');
    const { page } = s;
    await open(page, assessmentUrl());
    await page.getByText('DefinitionMismatch').first().waitFor({ timeout: 20_000 });
    await sleep(800);
    s.mark('start');
    await sleep(1500);
    await pointAt(s, page.getByText('hdr.type, hdr.subtype, flags, value').or(page.getByText(/flags/i)));
    await sleep(5000);
    await pointAt(s, page.getByText(/of \d+ repos/));
    await sleep(3000);
    await pointAt(s, page.getByText(/NeedsInvestigation/, { exact: true }));
    await sleep(4000);
    await pointAt(s, page.getByText(/Verified/, { exact: true }));
    await sleep(3500);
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

for (const n of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(scenes)) {
  await scenes[n]();
}
