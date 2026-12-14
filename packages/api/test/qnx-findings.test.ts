// Los cambios QNX llegan del motor con un objeto `qnx` (diff_contracts). Parallax lo muestra tal
// cual y no toca la clase.

import { readFileSync } from 'node:fs';
import { AssessmentFindingSchema } from '@parallax/shared/domain';
import { describe, expect, it } from 'vitest';
import { classifyQuestion, playbookFor } from '../src/agent/playbooks.js';
import { buildFindings, renderFindingsBlock } from '../src/agent/pr-explain.js';
import { buildCommentPreview } from '../src/github/comment-preview.js';

// Salida real del motor: la mitad diff_contracts de tests/fixtures/qnx/golden.json en Lain.
const CHANGES = JSON.parse(
  readFileSync(new URL('./fixtures/lain-diff-qnx.json', import.meta.url), 'utf8'),
) as Array<Record<string, unknown> & { qnx: { change: string } }>;
const change = (kind: string) => {
  const found = CHANGES.find((c) => c.qnx.change === kind);
  if (!found) throw new Error(`no ${kind} in the fixture`);
  return found;
};
const CHANGE = change('LayoutChanged');

describe('QNX findings', () => {
  it('gives the explainer the struct, the field order and the send sites', () => {
    const block = renderFindingsBlock(buildFindings([CHANGE]), { complete: true });
    expect(block).toContain('LayoutChanged: sensor_msg_t (msg-contracts/include/sensor_msg.h)');
    expect(block).toContain('field order before: hdr.type, hdr.subtype, value');
    expect(block).toContain('field order after: hdr.type, hdr.subtype, flags, value');
    expect(block).toContain('send sites: brake-client/src/main.c:18');
    expect(block).toContain('so rebuilding them fixes them');
    // "shared" leía como memoria compartida en la explicación.
    expect(block).not.toContain('(shared)');
    expect(block).toContain('raw memory');
    expect(block).toContain('engine class: NeedsInvestigation');
  });

  it('keeps the two kinds apart: a rebuild, or a local copy that is wrong', () => {
    const block = renderFindingsBlock(buildFindings(CHANGES), { complete: true });
    expect(block).toContain('DefinitionMismatch: sensor_msg_t');
    expect(block).toContain('send sites: telemetry-client/src/main.c:16');
    expect(block).toContain('rebuilding does NOT fix them');
    expect(block).toContain('engine class: Verified');
  });

  it('survives the report schema the web reads', () => {
    for (const raw of CHANGES) {
      expect(AssessmentFindingSchema.parse(raw).qnx).toEqual(raw.qnx);
    }
  });

  it('adds nothing to a finding that is not about QNX', () => {
    const { qnx: _qnx, ...plain } = CHANGE;
    expect(renderFindingsBlock(buildFindings([plain]), { complete: true })).not.toContain(
      'raw memory',
    );
  });

  it('gives no meaning to a kind of change it does not know', () => {
    const newer = { ...CHANGE, qnx: { ...CHANGE.qnx, change: 'PathRenamed' } };
    const block = renderFindingsBlock(buildFindings([newer]), { complete: true });
    expect(block).toContain('PathRenamed: sensor_msg_t');
    expect(block).not.toContain('undefined');
  });

  it('ignores a malformed qnx object instead of failing the report', () => {
    const block = renderFindingsBlock(buildFindings([{ ...CHANGE, qnx: { change: 3 } }]), {});
    expect(block).toContain('FieldTypeChanged');
    expect(block).not.toContain('raw memory');
  });

  it('names the struct and the sites in the PR comment, next to the engine class', () => {
    const { markdown } = buildCommentPreview({
      id: 'a_1',
      baseId: 'b',
      headId: 'h',
      findings: [CHANGE],
      coverage: { complete: true },
      evidence: [],
      explanation: { status: 'skipped', revision: 0, model: 'none' },
    } as never);
    expect(markdown).toContain('LayoutChanged');
    expect(markdown).toContain('`sensor_msg_t`');
    expect(markdown).toContain('`brake-client/src/main.c:18`');
    expect(markdown).toContain('**NeedsInvestigation**');
  });
});

describe('QNX playbook', () => {
  it.each([
    'What breaks if we add a field to the /dev/sensor message?',
    'Who calls MsgSend on the brake channel?',
    'Which QNX resource managers do we have?',
  ])('%s -> qnx', (q) => {
    expect(classifyQuestion(q)).toBe('qnx');
    const { text } = playbookFor(q);
    expect(text).toMatch(/field order/i);
    expect(text).toMatch(/waitfor/);
    expect(text).toMatch(/MUST carry the "claims" array/);
    expect((text ?? '').length).toBeLessThanOrEqual(1400);
  });

  it('leaves ordinary questions alone', () => {
    expect(classifyQuestion('Where is the sensor dashboard implemented?')).toBe('locate');
    expect(classifyQuestion('What breaks if we rename Order.total?')).toBe('blast');
  });
});
