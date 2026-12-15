import type { QnxImpactResponse, QnxMapResponse } from '@parallax/shared/domain';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '../router.js';
import { server } from '../test/msw.js';
import { renderWithQuery } from '../test/render.js';

afterEach(() => {
  cleanup();
});

const QNX_MAP: QnxMapResponse = {
  paths: [
    {
      name: '/dev/gpio',
      service: 'rpi-gpio',
      servers: [
        {
          repo: 'rpi-gpio',
          path: 'resmgr/main.c',
          line: 699,
          call: 'resmgr_attach',
          directory: true,
          default_path: true,
        },
      ],
      clients: [
        {
          id: 'ev-shared-1',
          repo: 'rpi-gpio',
          path: 'lib/gpio.c',
          line: 42,
          site_kind: 'send',
          struct: 'rpi_gpio_msg_t',
          association: 'shared',
          binding: 'internal',
          confidence: 1,
        },
        {
          id: 'ev-copy-1',
          repo: 'hardware-component-samples',
          path: 'common/rpi_gpio/rpi_gpio.c',
          line: 164,
          site_kind: 'send',
          struct: 'rpi_gpio_msg_t',
          association: 'local_copy',
          binding: 'prefix',
          confidence: 0.7,
          opens: '/dev/gpio/msg',
        },
        {
          id: 'ev-unknown-1',
          repo: 'other-client',
          path: 'src/probe.c',
          line: 12,
          site_kind: 'send',
          struct: 'rpi_gpio_msg_t',
          association: 'unresolved',
          binding: 'exact',
          confidence: 1,
        },
      ],
      payload: [
        {
          schema: 'rpi_gpio_msg_t',
          defined_in: 'rpi-gpio/resmgr/public/sys/rpi_gpio.h',
          conditional: false,
          fields: [
            { path: 'hdr', type: '_io_msg' },
            { path: 'gpio', type: 'unsigned' },
            { path: 'value', type: 'unsigned' },
          ],
          copies: ['hardware-component-samples/common/system/gpio/sys/rpi_gpio.h'],
        },
      ],
      waitfor: [
        {
          binary: null,
          buildfile: 'snippets/rpi4/post_start.~10.hardware',
          line: 27,
          site: 'wait-gpio-27',
        },
      ],
      image: [
        {
          target: '/sbin/rpi-gpio',
          buildfile: 'rpi4.build',
          line: 88,
          site: 'img-gpio-88',
        },
      ],
    },
  ],
  unresolved: [
    {
      id: 'unres-1',
      repo: 'raspberry-pi-4-qnx-8.0',
      path: 'snippets/rpi4/post_start.~10.hardware',
      line: 14,
      reason: 'NoMatch',
    },
    {
      id: 'unres-2',
      repo: 'simple-terminal',
      path: 'src/term.c',
      line: 55,
      reason: 'DynamicTopic',
    },
  ],
  unresolved_calls: 2,
  complete: false,
  summary: '/dev/gpio: server rpi-gpio/resmgr/main.c:699 (service rpi-gpio).',
};

const QNX_IMPACT: QnxImpactResponse = {
  struct: 'rpi_gpio_msg_t',
  defined_in: 'rpi-gpio/resmgr/public/sys/rpi_gpio.h',
  fields: ['hdr _io_msg', 'gpio unsigned', 'value unsigned'],
  rebuild: Array.from({ length: 9 }, (_, i) => ({
    repo: 'rpi-gpio',
    file: 'lib/gpio.c',
    line: 10 + i,
    id: `ev-r-${i}`,
    path: '/dev/gpio',
    binding: 'internal',
    confidence: 1,
  })),
  edit_copy_then_rebuild: Array.from({ length: 6 }, (_, i) => ({
    repo: 'hardware-component-samples',
    file: 'common/rpi_gpio/rpi_gpio.c',
    line: 164 + i * 10,
    id: `ev-c-${i}`,
    path: '/dev/gpio',
    binding: 'prefix',
    confidence: 0.7,
    opens: '/dev/gpio/msg',
    headers_to_edit: ['hardware-component-samples/common/system/gpio/sys/rpi_gpio.h'],
  })),
  definition_unknown: [],
  paths: [
    {
      path: '/dev/gpio',
      service: 'rpi-gpio',
      servers: ['rpi-gpio/resmgr/main.c:699'],
      defined_in: 'rpi-gpio/resmgr/public/sys/rpi_gpio.h',
      conditional: false,
      own_copies: ['hardware-component-samples/common/system/gpio/sys/rpi_gpio.h'],
      rebuild: Array.from({ length: 9 }, (_, i) => ({
        repo: 'rpi-gpio',
        file: 'lib/gpio.c',
        line: 10 + i,
        id: `ev-r-${i}`,
        path: '/dev/gpio',
        binding: 'internal',
        confidence: 1,
      })),
      edit_copy_then_rebuild: Array.from({ length: 6 }, (_, i) => ({
        repo: 'hardware-component-samples',
        file: 'common/rpi_gpio/rpi_gpio.c',
        line: 164 + i * 10,
        id: `ev-c-${i}`,
        path: '/dev/gpio',
        binding: 'prefix',
        confidence: 0.7,
        opens: '/dev/gpio/msg',
        headers_to_edit: ['hardware-component-samples/common/system/gpio/sys/rpi_gpio.h'],
      })),
      definition_unknown: [],
    },
  ],
  unresolved_calls: 15,
  complete: false,
  summary: 'Summary from engine.',
};

function renderAt(initialEntry: string) {
  const router = createMemoryRouter(routes, { initialEntries: [initialEntry] });
  return { router, ...renderWithQuery(<RouterProvider router={router} />) };
}

describe('QNX Message paths page and navigation', () => {
  it('shows "Message paths" in the sidebar only when the workspace has QNX paths', async () => {
    server.use(http.get('/api/workspaces/ws_qnx/qnx/map', () => HttpResponse.json(QNX_MAP)));
    renderAt('/orgs/ws_qnx');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const link = await within(nav).findByRole('link', { name: 'Message paths' });
    expect(link.getAttribute('href')).toBe('/orgs/ws_qnx/qnx');

    cleanup();

    server.use(
      http.get('/api/workspaces/ws_plain/qnx/map', () =>
        HttpResponse.json(
          { code: 'QnxNotSupported', message: 'QNX message map is not supported by this engine' },
          { status: 501 },
        ),
      ),
    );
    renderAt('/orgs/ws_plain');
    await waitFor(() => {
      expect(
        within(screen.getByRole('navigation', { name: 'Main' })).queryByRole('link', {
          name: 'Message paths',
        }),
      ).toBeNull();
    });
  });

  it('renders paths grouped by repo, text labels, prefix inference, startup order, contract link, impact panel, and unresolved section', async () => {
    server.use(
      http.get('/api/workspaces/ws_qnx/qnx/map', () => HttpResponse.json(QNX_MAP)),
      http.get('/api/workspaces/ws_qnx/qnx/impact', ({ request }) => {
        const struct = new URL(request.url).searchParams.get('struct');
        if (struct === 'rpi_gpio_msg_t') return HttpResponse.json(QNX_IMPACT);
        return HttpResponse.json(
          { code: 'QnxStructNotFound', message: 'not in map' },
          { status: 404 },
        );
      }),
    );

    renderAt('/orgs/ws_qnx/qnx');

    // Path heading links to the existing contract detail page.
    const pathLink = await screen.findByRole('link', { name: '/dev/gpio' });
    expect(pathLink.getAttribute('href')).toBe(
      '/orgs/ws_qnx/contracts/detail?key=topic%3Aqnx%2F%2Fdev%2Fgpio&service=rpi-gpio',
    );

    // Text labels for client header association (never colour alone) and prefix inference.
    expect(screen.getByText(/shared header/i)).toBeTruthy();
    expect(screen.getByText(/own copy/i)).toBeTruthy();
    expect(screen.getByText(/\bunknown\b/i)).toBeTruthy();
    expect(screen.getByText(/inferred.*prefix.*0\.7/i)).toBeTruthy();

    // Startup order (waitfor and image entries).
    expect(screen.getByText(/snippets\/rpi4\/post_start\.~10\.hardware:27/)).toBeTruthy();
    expect(screen.getByText(/\/sbin\/rpi-gpio/)).toBeTruthy();

    // Dedicated unresolved calls section with reasons.
    const unresolvedSection = screen.getByRole('region', { name: /unresolved calls/i });
    expect(within(unresolvedSection).getByText('NoMatch')).toBeTruthy();
    expect(within(unresolvedSection).getByText('DynamicTopic')).toBeTruthy();

    // Choosing a struct shows the impact answer from /qnx/impact.
    fireEvent.click(screen.getByRole('button', { name: /rpi_gpio_msg_t/i }));
    const impactRegion = await screen.findByRole('region', { name: /struct impact/i });
    expect(within(impactRegion).getByText(/9 sites need a rebuild/i)).toBeTruthy();
    expect(within(impactRegion).getByText(/6 need their copy edited first/i)).toBeTruthy();
    expect(
      within(impactRegion).getByText(
        /hardware-component-samples\/common\/system\/gpio\/sys\/rpi_gpio\.h/,
      ),
    ).toBeTruthy();
    expect(within(impactRegion).getByText(/Only C/i)).toBeTruthy();
    expect(impactRegion.textContent).not.toMatch(/\bsafe\b|nothing breaks/i);
  });

  it('shows a clear unsupported message when the workspace engine lacks QNX support', async () => {
    server.use(
      http.get('/api/workspaces/ws_old/qnx/map', () =>
        HttpResponse.json(
          { code: 'QnxNotSupported', message: 'QNX message map is not supported by this engine' },
          { status: 501 },
        ),
      ),
    );
    renderAt('/orgs/ws_old/qnx');
    expect(await screen.findByText(/not supported by this engine/i)).toBeTruthy();
  });

  it('exports a versionable JSON snapshot and a Mermaid diagram from the page', async () => {
    server.use(
      http.get('/api/workspaces/ws_qnx/qnx/map', () => HttpResponse.json(QNX_MAP)),
      http.get('/api/workspaces/ws_qnx/qnx/export', ({ request }) => {
        const format = new URL(request.url).searchParams.get('format') ?? 'json';
        if (format === 'mermaid') {
          return HttpResponse.json({
            format: 'mermaid',
            mermaid: 'flowchart LR\n  svc_rpi_gpio("server: rpi-gpio") --> path_gpio["/dev/gpio"]',
            unresolved_calls: 2,
            complete: false,
          });
        }
        return HttpResponse.json({
          schema_version: 1,
          workspace: { id: 'ws_qnx', name: 'Demo' },
          repos: [],
          paths: [],
          copied_headers: [],
          unresolved: [],
          unresolved_calls: 2,
          complete: false,
          caveats: [],
        });
      }),
    );

    renderAt('/orgs/ws_qnx/qnx');
    await screen.findByRole('link', { name: '/dev/gpio' });

    fireEvent.click(screen.getByRole('button', { name: /export snapshot/i }));
    const exportRegion = await screen.findByRole('region', { name: /contract export/i });
    expect(await within(exportRegion).findByText(/"schema_version": 1/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /mermaid diagram/i }));
    expect(await within(exportRegion).findByText(/flowchart LR/)).toBeTruthy();
  });

  it('compares a pasted baseline JSON snapshot against the live engine via POST /qnx/diff', async () => {
    server.use(
      http.get('/api/workspaces/ws_qnx/qnx/map', () => HttpResponse.json(QNX_MAP)),
      http.post('/api/workspaces/ws_qnx/qnx/diff', async ({ request }) => {
        const body = (await request.json()) as { baseline: { schema_version: number } };
        expect(body.baseline.schema_version).toBe(1);
        return HttpResponse.json({
          added_paths: ['/dev/extra'],
          removed_paths: [],
          layout_changes: [
            {
              path: '/dev/gpio',
              struct: 'rpi_gpio_msg_t',
              defined_in: 'rpi-gpio/resmgr/public/sys/rpi_gpio.h',
              old_hash: 'aaaa1111aaaa1111',
              new_hash: 'bbbb2222bbbb2222',
              fields_old: ['hdr _io_msg', 'gpio unsigned', 'value unsigned'],
              fields_new: ['hdr _io_msg', 'flags unsigned', 'gpio unsigned', 'value unsigned'],
              own_copies: ['hardware-component-samples/common/system/gpio/sys/rpi_gpio.h'],
            },
          ],
          added_structs: [],
          removed_structs: [],
          added_copies: [],
          removed_copies: [],
          unresolved_before: 15,
          unresolved_after: 15,
          complete: false,
          summary:
            '1 struct layout change detected. 1 added path(s), 0 removed path(s). Unresolved calls: 15 before, 15 now (coverage is incomplete). Only C sources are read, not C++.',
        });
      }),
    );

    renderAt('/orgs/ws_qnx/qnx');
    await screen.findByRole('link', { name: '/dev/gpio' });

    fireEvent.click(screen.getByRole('button', { name: /compare baseline/i }));
    const diffRegion = await screen.findByRole('region', { name: /compare baseline snapshot/i });
    const textarea = within(diffRegion).getByLabelText(/baseline snapshot json/i);
    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify({
          schema_version: 1,
          workspace: { id: 'ws_qnx', name: 'Demo' },
          repos: [],
          paths: [],
          copied_headers: [],
          unresolved: [],
          unresolved_calls: 15,
          complete: false,
          caveats: [],
        }),
      },
    });
    fireEvent.click(within(diffRegion).getByRole('button', { name: /compare with live/i }));

    expect(await within(diffRegion).findByText(/1 struct layout change detected/i)).toBeTruthy();
    expect(within(diffRegion).getByText(/aaaa1111aaaa1111/)).toBeTruthy();
    expect(within(diffRegion).getByText(/bbbb2222bbbb2222/)).toBeTruthy();
    expect(within(diffRegion).getByText(/\+\s*\/dev\/extra/)).toBeTruthy();
  });
});
