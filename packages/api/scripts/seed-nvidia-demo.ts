// Seed the Fly demo database with the three workspaces (Clusters A and B for NVIDIA, Cluster C for QNX).
// Runs at every boot: INSERT OR REPLACE, so it is idempotent and keeps the volume's other data.
//   DATABASE_PATH=/data/parallax.db LAIN_URL=http://127.0.0.1:9999/mcp tsx scripts/seed-nvidia-demo.ts

import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { runMigrations } from '../src/db/migrate.js';

const LAIN_URL = process.env.LAIN_URL ?? 'http://127.0.0.1:9999/mcp';
const CLUSTER_A_URL = process.env.CLUSTER_A_LAIN_URL ?? LAIN_URL;
const CLUSTER_B_URL = process.env.CLUSTER_B_LAIN_URL ?? LAIN_URL;
const CLUSTER_C_URL = process.env.CLUSTER_C_LAIN_URL ?? LAIN_URL;
const gh = (name: string) => `https://github.com/NVIDIA/${name}.git`;
const qnx = (name: string) => `https://gitlab.com/qnx/projects/${name}.git`;

interface SeedWorkspace {
  readonly id: string;
  readonly lainUrl: string;
  readonly name: string;
  readonly description: string;
  readonly repos: ReadonlyArray<readonly [name: string, sha: string, uri: string]>;
}

const WORKSPACES: readonly SeedWorkspace[] = [
  {
    id: 'ws_cluster_a',
    lainUrl: CLUSTER_A_URL,
    name: 'Cluster A: OpenShell RPC Stack',
    description:
      'OpenShell gRPC proto surface joined with the Python SDK and the NeMo-Fabric / NemoClaw consumers.',
    repos: [
      ['OpenShell', 'd4e32263eb4554c46c5bae702acada2f4af03eb0', gh('OpenShell')],
      ['NeMo-Fabric', '4fdf65a4b4c96024327501ae28243f2d206e7ec7', gh('NeMo-Fabric')],
      ['NemoClaw', '37f1e4cb9942a3dc05c0c76995f86624261bc7b1', gh('NemoClaw')],
    ],
  },
  {
    id: 'ws_cluster_b',
    lainUrl: CLUSTER_B_URL,
    name: 'Cluster B: NeMo Agent Toolkit HTTP Stack',
    description:
      'NeMo Agent Toolkit HTTP and WebSocket endpoints, the Next.js API routes and the UI reverse proxy.',
    repos: [
      [
        'NeMo-Agent-Toolkit',
        '3ec11d6f733f53ab0a0c3e7b3a7a3bb7cbf70db8',
        gh('NeMo-Agent-Toolkit'),
      ],
      [
        'NeMo-Agent-Toolkit-UI',
        '41cb8cf843091a24bd06d0a5f844a3cb824049d8',
        gh('NeMo-Agent-Toolkit-UI'),
      ],
      [
        'NeMo-Agent-Toolkit-Examples',
        'eadbb7573b9ba12c01a9df85c601a32a886d7b25',
        gh('NeMo-Agent-Toolkit-Examples'),
      ],
    ],
  },
  {
    id: 'ws_cluster_c',
    lainUrl: CLUSTER_C_URL,
    name: 'Cluster C: QNX Raspberry Pi Message Passing',
    description:
      'Public QNX 8.0 Raspberry Pi repositories: resource managers, client message layouts, and mkifs buildfiles.',
    repos: [
      ['rpi-gpio', '880d66fe20a3111e32a86eb8339e79bc43abbf36', qnx('rpi-gpio')],
      ['rpi-mailbox', 'dd9ed5928da2553f43350136244b38ba3857f95d', qnx('rpi-mailbox')],
      ['rpi-thermal', '20fee0c8111da21f638daaff30e0dcb48616ae40', qnx('rpi-thermal')],
      ['simple-terminal', '8d92de066f7420e062df174e885271387e374af6', qnx('simple-terminal')],
      ['trilobot', '7585f5b84872814e229019a593c380a1fa5044eb', qnx('trilobot')],
      [
        'hardware-component-samples',
        '6276447fac3bb2d251e2690ab627037b1990e509',
        qnx('hardware-component-samples'),
      ],
      [
        'raspberry-pi-4-qnx-8.0',
        'b6f3b35966ef26dcb9c601ce948218b3adcda877',
        'https://gitlab.com/qnx/custom-target-image-builds/raspberry-pi-4-qnx-8.0.git',
      ],
    ],
  },
];

const db = new Database(resolve(process.env.DATABASE_PATH ?? './data/parallax.db'));
runMigrations(db, resolve(process.cwd(), 'drizzle'));
const ids = WORKSPACES.map((w) => w.id);
const marks = ids.map(() => '?').join(',');
db.prepare(`DELETE FROM repo WHERE workspace_id NOT IN (${marks})`).run(...ids);
db.prepare(`DELETE FROM workspace WHERE id NOT IN (${marks})`).run(...ids);
const now = Date.now();
for (const ws of WORKSPACES) {
  db.prepare(
    'INSERT OR REPLACE INTO workspace (id, name, description, lain_url, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(ws.id, ws.name, ws.description, ws.lainUrl, now);
  for (const [name, sha, uri] of ws.repos) {
    db.prepare(
      'INSERT OR REPLACE INTO repo (id, workspace_id, uri, sha, local, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(name, ws.id, uri, sha, `/repos/${name}`, now);
  }
  console.log(`✓ ${ws.name}: ${ws.repos.length} repos`);
}
db.close();
