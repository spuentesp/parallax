// Migrations 0015 and 0016 translate coverage summaries (and explanations that embed them) that production stored in Spanish before the
// English-only change. A migration test is the one place a legacy row must be a fixture: the code
// that wrote it no longer exists. The row is shaped like production's (summary text verbatim).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

const DIR = join(import.meta.dirname, '..', 'drizzle');
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const TARGET = '0015_english_coverage_summary.sql';
const TARGET16 = '0016_english_explanation_text.sql';

describe('migration 0015: English coverage summaries', () => {
  let tmp: string;
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  function legacyDb(target = TARGET) {
    tmp = mkdtempSync(join(tmpdir(), 'parallax-mig15-'));
    const db = new Database(join(tmp, 'p.db'));
    for (const f of files.filter((f) => f < target)) db.exec(readFileSync(join(DIR, f), 'utf8'));
    const cols = db
      .prepare('SELECT name, type, "notnull" AS nn FROM pragma_table_info(\'assessment\')')
      .all() as Array<{ name: string; type: string; nn: number }>;
    const row: Record<string, unknown> = {};
    for (const c of cols) if (c.nn) row[c.name] = /INT/i.test(c.type) ? 1 : `x_${c.name}`;
    row.id = 'a_legacy';
    // Infrastructure the row points at (allowed seeding): its workspace.
    const wsCols = db
      .prepare('SELECT name, type, "notnull" AS nn FROM pragma_table_info(\'workspace\')')
      .all() as Array<{ name: string; type: string; nn: number }>;
    const ws: Record<string, unknown> = {};
    for (const c of wsCols) if (c.nn) ws[c.name] = /INT/i.test(c.type) ? 1 : `x_${c.name}`;
    ws.id = row.org_id;
    const wk = Object.keys(ws);
    db.prepare(
      `INSERT INTO workspace (${wk.join(',')}) VALUES (${wk.map(() => '?').join(',')})`,
    ).run(...wk.map((k) => ws[k]));
    return { db, row };
  }

  const insert = (db: Database.Database, row: Record<string, unknown>) => {
    const full = { ...row, input_digest: `digest_${String(row.id)}` };
    const keys = Object.keys(full);
    db.prepare(
      `INSERT INTO assessment (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    ).run(...keys.map((k) => full[k as keyof typeof full]));
  };
  const summaryOf = (db: Database.Database, id: string) =>
    (
      db
        .prepare(
          "SELECT json_extract(coverage_json, '$.summary') AS s FROM assessment WHERE id = ?",
        )
        .get(id) as { s: string | null }
    ).s;

  it('translates the stored Spanish summary and keeps the rest of the record', () => {
    const { db, row } = legacyDb();
    insert(db, {
      ...row,
      coverage_json: JSON.stringify({
        complete: false,
        summary:
          'revisados: NeMo-Fabric, NemoClaw, OpenShell · no revisados: openshell-sdk (unreviewed) · la cobertura está incompleta: un resultado vacío no autoriza a concluir ausencia de impacto',
        raw: { kept: true },
      }),
    });
    insert(db, {
      ...row,
      id: 'a_none',
      coverage_json: JSON.stringify({
        complete: true,
        summary: 'revisados: (ninguno) · cobertura completa',
      }),
    });
    db.exec(readFileSync(join(DIR, TARGET), 'utf8'));
    expect(summaryOf(db, 'a_legacy')).toBe(
      'reviewed: NeMo-Fabric, NemoClaw, OpenShell · not reviewed: openshell-sdk (unreviewed) · coverage is incomplete: an empty result does not prove there is no impact',
    );
    expect(summaryOf(db, 'a_none')).toBe('reviewed: (none) · coverage is complete');
    const raw = db
      .prepare(
        "SELECT json_extract(coverage_json, '$.raw.kept') AS k FROM assessment WHERE id = 'a_legacy'",
      )
      .get() as { k: number };
    expect(raw.k).toBe(1);
    db.close();
  });

  it('leaves English summaries and rows without coverage untouched', () => {
    const { db, row } = legacyDb();
    const english = 'reviewed: OpenShell · coverage is complete';
    insert(db, { ...row, coverage_json: JSON.stringify({ summary: english }) });
    insert(db, { ...row, id: 'a_null', coverage_json: null });
    db.exec(readFileSync(join(DIR, TARGET), 'utf8'));
    expect(summaryOf(db, 'a_legacy')).toBe(english);
    expect(summaryOf(db, 'a_null')).toBeNull();
    db.close();
  });

  it('0016 translates the coverage line embedded in a stored explanation, and nothing else', () => {
    const { db, row } = legacyDb(TARGET16);
    insert(db, { ...row, coverage_json: null });
    const narrative =
      'The engine compared two snapshots.\n\nCoverage: INCOMPLETE — revisados: NeMo-Fabric, NemoClaw, OpenShell · la cobertura está incompleta: un resultado vacío no autoriza a concluir ausencia de impacto. Absence of an impact is not evidence of no impact.';
    db.prepare(
      'INSERT INTO explanation (id, assessment_id, revision, model, status, payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      'ex_legacy',
      'a_legacy',
      0,
      'm',
      'available',
      JSON.stringify({ narrative, kept: 'yes' }),
      1,
    );
    db.exec(readFileSync(join(DIR, TARGET16), 'utf8'));
    const p = JSON.parse(
      (
        db.prepare("SELECT payload FROM explanation WHERE id = 'ex_legacy'").get() as {
          payload: string;
        }
      ).payload,
    ) as { narrative: string; kept: string };
    expect(p.narrative).toBe(
      'The engine compared two snapshots.\n\nCoverage: INCOMPLETE — reviewed: NeMo-Fabric, NemoClaw, OpenShell · coverage is incomplete: an empty result does not prove there is no impact. Absence of an impact is not evidence of no impact.',
    );
    expect(p.kept).toBe('yes');
    db.close();
  });
});
