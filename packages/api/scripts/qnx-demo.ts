// QNX demo on this machine: no Docker, no root, no GitHub token.
//
//   LAIN_REPO=/path/to/lain pnpm demo:qnx
//
// LAIN_REPO is a Lain checkout with `cargo build --release --bin lain` done (or set LAIN_BIN).
// It prepares two workspaces, one Lain each, starts Parallax and assesses one struct change in each:
//   ws_qnx_fixture  Lain's QNX fixture: `flags` is inserted into sensor_msg_t
//   ws_qnx_rpi      QNX's public Raspberry Pi repositories: `flags` is inserted into rpi_gpio_msg_t
// NEBIUS_TOKEN is optional; without it the findings come without the written explanation.

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { runMigrations } from '../src/db/migrate.js';
import { createLainClient } from '../src/lain-adapter/client.js';
import { waitForIndexedRepos } from './lain-readiness.js';

const API_DIR = resolve(import.meta.dirname, '..');
const ROOT = resolve(API_DIR, '../..');
if (!process.env.LAIN_REPO) throw new Error('Set LAIN_REPO to a Lain checkout');
// pnpm runs this from packages/api; relative paths are from where the command was typed.
const fromShell = (path: string) => resolve(process.env.INIT_CWD ?? process.cwd(), path);
const LAIN_REPO = fromShell(process.env.LAIN_REPO);
const LAIN_BIN = fromShell(process.env.LAIN_BIN ?? join(LAIN_REPO, 'target/release/lain'));
if (!existsSync(LAIN_BIN)) {
  throw new Error(`${LAIN_BIN} not found: run cargo build --release --bin lain in ${LAIN_REPO}`);
}
const WEB = join(ROOT, 'packages/web/dist');
if (!existsSync(join(WEB, 'index.html'))) throw new Error('No web bundle: run pnpm build first');
const WORK = fromShell(process.env.QNX_DEMO_DIR ?? join(ROOT, '.tmp/qnx-demo'));
const PORT = Number(process.env.PORT ?? 8080);

const QNX = 'https://gitlab.com/qnx/projects';
const RPI_REPOS = [
  ['rpi-gpio', `${QNX}/rpi-gpio.git`, '880d66fe20a3111e32a86eb8339e79bc43abbf36'],
  ['rpi-mailbox', `${QNX}/rpi-mailbox.git`, 'dd9ed5928da2553f43350136244b38ba3857f95d'],
  ['rpi-thermal', `${QNX}/rpi-thermal.git`, '20fee0c8111da21f638daaff30e0dcb48616ae40'],
  ['simple-terminal', `${QNX}/simple-terminal.git`, '8d92de066f7420e062df174e885271387e374af6'],
  ['trilobot', `${QNX}/trilobot.git`, '7585f5b84872814e229019a593c380a1fa5044eb'],
  [
    'hardware-component-samples',
    `${QNX}/hardware-component-samples.git`,
    '6276447fac3bb2d251e2690ab627037b1990e509',
  ],
  [
    'raspberry-pi-4-qnx-8.0',
    'https://gitlab.com/qnx/custom-target-image-builds/raspberry-pi-4-qnx-8.0.git',
    'b6f3b35966ef26dcb9c601ce948218b3adcda877',
  ],
] as const;
const FIXTURE_REPOS = [
  'msg-contracts',
  'sensor-resmgr',
  'brake-client',
  'telemetry-client',
  'negative-cases',
];

interface DemoRepo {
  id: string;
  uri: string;
  sha: string;
  local: string;
}

interface DemoWorkspace {
  id: string;
  name: string;
  description: string;
  port: number;
  repos: DemoRepo[];
  change: { repo: string; base: string; head: string };
}

function git(repo: string, ...args: string[]): string {
  const identity = ['-c', 'user.name=QNX demo', '-c', 'user.email=demo@localhost'];
  return execFileSync('git', ['-C', repo, ...identity, '-c', 'commit.gpgsign=false', ...args], {
    encoding: 'utf8',
  }).trim();
}

/** Commits an edit on a branch and goes back, so the live map keeps showing the base. */
function commitChange(repo: string, message: string, edit: () => void): string {
  const base = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '-q', '-B', 'add-flags');
  edit();
  git(repo, 'commit', '-qam', message);
  const head = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '-q', '--detach', base);
  return head;
}

function fixtureWorkspace(): DemoWorkspace {
  const fixture = join(LAIN_REPO as string, 'tests/fixtures/qnx');
  const dir = join(WORK, 'fixture');
  const repos = FIXTURE_REPOS.map((id) => {
    const local = join(dir, id);
    cpSync(join(fixture, id), local, { recursive: true });
    git(local, 'init', '-q');
    git(local, 'add', '-A');
    git(local, 'commit', '-qm', 'base');
    return { id, uri: `fixture://qnx/${id}`, sha: git(local, 'rev-parse', 'HEAD'), local };
  });
  const contracts = repos[0] as DemoRepo;
  const head = commitChange(contracts.local, 'Add flags to sensor_msg_t', () => {
    cpSync(join(fixture, 'scenarios/insert-flags/msg-contracts'), contracts.local, {
      recursive: true,
    });
  });
  return {
    id: 'ws_qnx_fixture',
    name: 'QNX fixture',
    description: 'A sensor server and its clients. Runs on QNX 8.0 in QEMU.',
    port: 9971,
    repos,
    change: { repo: contracts.id, base: contracts.sha, head },
  };
}

function rpiWorkspace(): DemoWorkspace {
  const dir = join(WORK, 'rpi');
  mkdirSync(dir, { recursive: true });
  const repos = RPI_REPOS.map(([id, uri, sha]) => {
    const local = join(dir, id);
    console.log(`Cloning ${id}`);
    execFileSync('git', ['init', '-q', local]);
    git(local, 'fetch', '-q', '--depth', '1', uri, sha);
    git(local, 'checkout', '-q', '--detach', sha);
    return { id, uri, sha, local };
  });
  const gpio = repos[0] as DemoRepo;
  const head = commitChange(gpio.local, 'Add flags to rpi_gpio_msg_t', () => {
    const header = join(gpio.local, 'resmgr/public/sys/rpi_gpio.h');
    const before = readFileSync(header, 'utf8');
    const after = before.replace(/^(\s*unsigned\s+)gpio;/m, '$1flags;\n$&');
    if (after === before) throw new Error(`${header}: rpi_gpio_msg_t not found`);
    writeFileSync(header, after);
  });
  return {
    id: 'ws_qnx_rpi',
    name: 'QNX Raspberry Pi',
    description: 'The public repositories behind the QNX 8.0 Raspberry Pi image.',
    port: 9972,
    repos,
    change: { repo: gpio.id, base: gpio.sha, head },
  };
}

const children: ChildProcess[] = [];
function stop(): void {
  for (const child of children) child.kill('SIGTERM');
}
process.on('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0));

async function startLain(ws: DemoWorkspace): Promise<string> {
  const config = join(WORK, `${ws.id}.yaml`);
  // JSON is valid YAML, and it quotes the paths.
  writeFileSync(
    config,
    JSON.stringify({
      data_dir: join(WORK, `${ws.id}.lain`),
      share: false,
      repos: ws.repos.map((r) => ({
        id: r.id,
        source: { type: 'workspace_dir', path: r.local },
      })),
      // A service name allows no dots.
      services: ws.repos.map((r) => ({ name: r.id.replaceAll('.', '-'), repo: r.id })),
    }),
  );
  const log = join(WORK, `${ws.id}.log`);
  const child = spawn(
    LAIN_BIN,
    ['server', '--config', config, '--transport', 'http', '--port', String(ws.port)],
    { stdio: ['ignore', 'ignore', openSync(log, 'w')] },
  );
  children.push(child);
  const lainUrl = `http://127.0.0.1:${ws.port}/mcp`;
  for (let attempt = 0; attempt < 300; attempt++) {
    if (child.exitCode !== null) throw new Error(`lain stopped:\n${readFileSync(log, 'utf8')}`);
    try {
      const lain = await createLainClient({ lainUrl, apiVersion: '1', maxRetries: 0 });
      await waitForIndexedRepos(
        lain,
        ws.repos.map((r) => r.id),
      );
      return lainUrl;
    } catch (e) {
      if (attempt === 299) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error('unreachable');
}

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });
const workspaces = [fixtureWorkspace(), rpiWorkspace()];
const urls = await Promise.all(workspaces.map(startLain));

const databasePath = join(WORK, 'parallax.db');
const db = new Database(databasePath);
runMigrations(db, join(API_DIR, 'drizzle'));
const now = Date.now();
workspaces.forEach((ws, i) => {
  db.prepare(
    'INSERT INTO workspace (id, name, description, lain_url, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(ws.id, ws.name, ws.description, urls[i], now);
  for (const r of ws.repos) {
    db.prepare(
      'INSERT INTO repo (id, workspace_id, uri, sha, local, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(r.id, ws.id, r.uri, r.sha, r.local, now);
  }
});
db.close();

const token = process.env.QNX_DEMO_TOKEN ?? randomBytes(16).toString('hex');
const api = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
  cwd: API_DIR,
  stdio: ['ignore', 'ignore', 'inherit'],
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(PORT),
    DATABASE_PATH: databasePath,
    LAIN_ADAPTER: 'real',
    LAIN_URL: urls[0],
    WEB_BUNDLE_PATH: WEB,
    PARALLAX_TOKENS: JSON.stringify([
      { token, orgId: 'ws_qnx_fixture', scopes: ['read', 'write'] },
    ]),
  },
});
children.push(api);

const base = `http://127.0.0.1:${PORT}`;
async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}
for (let attempt = 0; ; attempt++) {
  try {
    await call('/api/health');
    break;
  } catch (e) {
    if (attempt === 100 || api.exitCode !== null) throw e;
    await new Promise((r) => setTimeout(r, 300));
  }
}

const links: string[] = [];
for (const ws of workspaces) {
  const { assessment } = await call<{ assessment: { id: string } }>('/api/assessments', {
    ...ws.change,
    orgId: ws.id,
  });
  let status = '';
  // PARTIAL: the findings are there, the written explanation is not (no NEBIUS_TOKEN).
  while (status !== 'READY' && status !== 'PARTIAL') {
    await new Promise((r) => setTimeout(r, 1000));
    const report = await call<{ assessment: { status: string } }>(
      `/api/assessments/${assessment.id}`,
    );
    status = report.assessment.status;
    if (status === 'FAILED' || status === 'CANCELLED') throw new Error(`${ws.id}: assessment ${status}`);
  }
  links.push(
    `${ws.name}`,
    `  contracts   ${base}/orgs/${ws.id}/contracts?token=${token}`,
    `  assessment  ${base}/orgs/${ws.id}/assessments/${assessment.id}?token=${token}`,
    `  engine      ${urls[workspaces.indexOf(ws)]}`,
  );
}
console.log(`\n${links.join('\n')}\n\nCtrl-C stops everything. Files: ${WORK}`);
