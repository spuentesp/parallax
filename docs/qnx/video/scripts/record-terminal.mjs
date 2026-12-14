// Plays an asciinema cast full-frame. Idle gaps are cut to IDLE seconds (default 1), and the last
// screen stays for HOLD seconds (default 2.5).
//   VIDEO_DIR=$PWD/docs/qnx/video PLAYER=/path/node_modules/asciinema-player \
//     node docs/qnx/video/scripts/record-terminal.mjs <scene> <file.cast>
import fs from 'node:fs';
import path from 'node:path';
import { sleep, startScene } from '../../../codegeist/video/scripts/lib.mjs';

const [scene, file] = process.argv.slice(2);
const player = process.env.PLAYER;
if (!scene || !file || !player) throw new Error('Usage: PLAYER=<asciinema-player package dir> record-terminal.mjs <scene> <file.cast>');
const cast = path.resolve(file);

const html = path.join(path.dirname(cast), `play-${scene}.html`);
fs.writeFileSync(
  html,
  `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="file://${player}/dist/bundle/asciinema-player.css">
<style>html,body{margin:0;width:1280px;height:720px;background:#0b0d10;overflow:hidden}
#p{width:1280px;height:720px}.ap-wrapper,.ap-player,.ap-terminal{background:#0b0d10 !important}</style></head>
<body><div id="p"></div>
<script src="file://${player}/dist/bundle/asciinema-player.min.js"></script>
<script>
  window.done = false;
  window.player = AsciinemaPlayer.create({ data: ${JSON.stringify(fs.readFileSync(cast, 'utf8')).replace(/</g, '\\u003c')} }, document.getElementById('p'), {
    fit: 'both', idleTimeLimit: ${Number(process.env.IDLE ?? 1)}, controls: false,
    autoPlay: false, preload: true, theme: 'asciinema', terminalFontFamily: 'ui-monospace, Menlo, monospace',
  });
  window.player.addEventListener('ended', () => { window.done = true; });
</script></body></html>`,
);

const s = await startScene(`scene-${scene}`);
const { page } = s;
await page.goto(`file://${html}`);
await sleep(2500);
s.mark('start');
await page.evaluate(() => window.player.play());
await page.waitForFunction(() => window.done === true, null, { timeout: 300_000, polling: 250 });
await sleep(Number(process.env.HOLD ?? 2.5) * 1000);
s.mark('end');
await s.finish();
