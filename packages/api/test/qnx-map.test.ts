// La herramienta QNX del asistente: quién envía cada struct y qué arregla una recompilación.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDispatcher } from '../src/agent/dispatcher.js';
import { investigate } from '../src/agent/investigator.js';
import type { NemotronResponse, ToolCall } from '../src/agent/nemotron.js';
import { classifyQuestion } from '../src/agent/playbooks.js';
import { qnxArgsIn } from '../src/agent/qnx-map.js';
import { createLainMock } from '../src/lain-adapter/mock.js';
import type { LainAdapter } from '../src/lain-adapter/types.js';

const MAP = JSON.parse(
  readFileSync(new URL('./fixtures/lain-qnx-ipc-map.json', import.meta.url), 'utf8'),
) as { hubs: Array<{ name: string }> };
const lain: LainAdapter = {
  ...createLainMock(),
  // El motor filtra por prefijo.
  getQnxIpcMap: async ({ path_prefix = '' }) => ({
    hubs: MAP.hubs.filter((h) => h.name.startsWith(path_prefix)),
  }),
};
const call = (args: unknown): ToolCall => ({
  id: 't1',
  type: 'function',
  function: { name: 'qnx_message_map', arguments: JSON.stringify(args) },
});

describe('qnx_message_map', () => {
  it('separates the clients a rebuild fixes from those with their own copy', async () => {
    const d = createDispatcher({ lain, view: 'live', qnx: true });
    const r = await d.execute(call({ struct: 'sensor_msg_t' }));
    if (!r.ok) throw new Error(r.message);
    const { paths } = r.data as { paths: Array<Record<string, unknown>> };
    const brake = paths.find((p) => p.path === '/dev/name/local/brake');
    const sensor = paths.find((p) => p.path === '/dev/sensor');
    expect(sensor).toMatchObject({
      service: 'sensor-resmgr',
      messages: [
        {
          struct: 'sensor_msg_t',
          header: 'msg-contracts/include/sensor_msg.h',
          fields: ['hdr.type uint16_t', 'hdr.subtype uint16_t', 'value uint32_t'],
          rebuild_fixes: [{ repo: 'brake-client', path: 'src/main.c', lines: [18] }],
          rebuild_does_not_fix: [],
        },
      ],
    });
    expect(brake).toMatchObject({
      messages: [
        {
          own_copies: ['telemetry-client/include/telemetry_msg.h'],
          rebuild_fixes: [],
          rebuild_does_not_fix: [{ repo: 'telemetry-client', path: 'src/main.c', lines: [16] }],
        },
      ],
    });
    // Los ids que entrega se pueden citar.
    expect(d.deliveredEvidence()).toContain(
      'telemetry-client:Function:src/main.c:topic-read%3Asrc/main.c%3A16:16',
    );
  });

  it('says so when no path carries the struct', async () => {
    const d = createDispatcher({ lain, view: 'live', qnx: true });
    const r = await d.execute(call({ struct: 'other_t' }));
    expect(r.ok && r.data).toMatchObject({ paths: [], note: expect.stringMatching(/no path/i) });
  });

  it('answers the question before the model starts, with citable ids', async () => {
    const d = createDispatcher({ lain, view: 'live', qnx: true });
    const text = await d.qnxFor('What breaks if I add a field to sensor_msg_t?');
    expect(text).toContain('sensor_msg_t on /dev/sensor');
    expect(text).toMatch(/A rebuild fixes 1 send site: brake-client\/src\/main\.c:18/);
    expect(text).toMatch(/does NOT fix 1 send site: telemetry-client\/src\/main\.c:16/);
    expect(text).toContain('telemetry-client/include/telemetry_msg.h');
    // Cada grupo en su propia viñeta, y una sola línea por tipo de sitio y path (aquí, dos).
    expect(text).toMatch(/^ {2}- A rebuild fixes/m);
    expect(text.match(/Only opens the path/g)).toHaveLength(2);
    expect(d.deliveredEvidence().length).toBeGreaterThan(0);
    expect(d.toolUsed('qnx_message_map')).toBe(true);
  });

  const ask = (answer: string) =>
    investigate({
      question: 'What breaks if I add a field to sensor_msg_t?',
      lain,
      model: {
        complete: async (): Promise<NemotronResponse> => ({
          content: null,
          finishReason: 'tool_calls',
          usage: { promptTokens: 1, completionTokens: 1 },
          model: 'f',
          latencyMs: 1,
          toolCalls: [
            {
              id: 's',
              type: 'function',
              function: { name: 'submit_answer', arguments: JSON.stringify({ answer }) },
            },
          ],
        }),
      },
      view: 'live',
      budget: { maxToolCalls: 8, maxModelMs: 30_000 },
    });

  // Medido: la misma pregunta daba una respuesta completa, una a medias o una sin citas.
  it('shows the engine facts first, whatever the model writes, and cites them', async () => {
    const result = await ask('The telemetry client keeps its own copy of the struct.');
    expect(result.answer).toMatch(/^\*\*What the engine found\*\*\n/);
    expect(result.answer).toContain('telemetry-client/src/main.c:16');
    expect(result.answer).toMatch(/\*\*Explanation\*\*\n\nThe telemetry client/);
    expect(result.answer).not.toContain('[ev:');
    expect(result.citations.accepted.length).toBeGreaterThan(0);
    expect(result.explanationStatus).toBe('available');
  });

  it('leaves out filler such as "Not ready"', async () => {
    const result = await ask('Not ready');
    expect(result.answer).toContain('telemetry-client/src/main.c:16');
    expect(result.answer).not.toMatch(/Explanation|Not ready/);
  });

  it('keeps to the path the question names', async () => {
    const d = createDispatcher({ lain, view: 'live', qnx: true });
    const text = await d.qnxFor('Who talks to /dev/sensor?');
    expect(text).toContain('/dev/sensor');
    expect(text).not.toContain('/dev/name/local/brake');
  });

  it('adds nothing to other questions, or when the engine has no QNX map', async () => {
    expect(await createDispatcher({ lain, view: 'live' }).qnxFor('sensor_msg_t')).toBe('');
    const old = { ...lain, getQnxIpcMap: () => Promise.reject(new Error('unknown tool')) };
    const d = createDispatcher({ lain: old, view: 'live', qnx: true });
    expect(await d.qnxFor('sensor_msg_t')).toBe('');
  });

  it('is offered only for QNX questions', async () => {
    const d = createDispatcher({ lain, view: 'live' });
    expect(d.toolSpecs().map((s) => s.function.name)).not.toContain('qnx_message_map');
    const r = await d.execute(call({}));
    expect(r.ok).toBe(false);
  });
});

it.each(['What breaks if I add a field to rpi_gpio_msg_t?', 'who sends sensor_msg_t'])(
  '%s is a QNX question',
  (q) => expect(classifyQuestion(q)).toBe('qnx'),
);

it.each([
  [
    'Which clients of topic:qnx//dev/gpio break if its message struct changes?',
    { path_prefix: '/dev/gpio' },
  ],
  ['What if I change struct sensor_msg?', { struct: 'sensor_msg' }],
  [
    'Does sensor_msg_t on /dev/sensor. matter?',
    { struct: 'sensor_msg_t', path_prefix: '/dev/sensor' },
  ],
])('reads the struct and the path in "%s"', (q, args) => expect(qnxArgsIn(q)).toEqual(args));
