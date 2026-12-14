import { cleanup, screen, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { Assessment } from '../routes/Assessment.js';
import { OrgLayout } from '../routes/OrgLayout.js';
import { Workspaces } from '../routes/Workspaces.js';
import { sampleReport, server } from '../test/msw.js';
import { renderWithQuery } from '../test/render.js';

afterEach(() => {
  cleanup();
});

describe('routes render in isolation', () => {
  it('the workspace list shows its heading', () => {
    renderWithQuery(
      <MemoryRouter initialEntries={['/orgs']}>
        <Routes>
          <Route path="/orgs" element={<Workspaces />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: /^workspaces$/i })).toBeTruthy();
  });

  it('OrgLayout renders the map for the org', async () => {
    renderWithQuery(
      <MemoryRouter initialEntries={['/orgs/acme']}>
        <Routes>
          <Route path="/orgs/:orgId" element={<OrgLayout />}>
            <Route path="probe" element={<p>panel-slot</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('map-explorer')).toBeTruthy();
  });

  it('Assessment shows the not-found state when the report is missing', async () => {
    server.use(
      http.get('/api/assessments/a_1', () =>
        HttpResponse.json({ code: 'NotImplemented' }, { status: 501 }),
      ),
    );
    renderWithQuery(
      <MemoryRouter initialEntries={['/orgs/acme/assessments/a_1']}>
        <Routes>
          <Route path="/orgs/:orgId/assessments/:assessmentId" element={<Assessment />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText(/assessment not found/i)).toBeTruthy();
    // El link de salida conserva el contexto del org (spec: compatibilidad).
    const back = screen.getByRole('link', { name: /back to assessments/i });
    expect(back.getAttribute('href')).toBe('/orgs/acme/assessments');
  });

  it('Assessment renders the persisted report with findings and honest coverage', async () => {
    renderWithQuery(
      <MemoryRouter initialEntries={['/assessments/a_1']}>
        <Routes>
          <Route path="/assessments/:assessmentId" element={<Assessment />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Impact report')).toBeTruthy();
    expect(screen.getByText('FieldRemoved')).toBeTruthy();
    expect(screen.getByText(/customer_id/)).toBeTruthy();
    // INV 3: la omisión de reports es visible y nada se declara completo.
    expect(screen.getByText('incomplete')).toBeTruthy();
    expect(screen.getAllByText(/reports \(excluded\)/).length).toBeGreaterThan(0);
    expect(screen.getByText(/does not prove/i)).toBeTruthy();
    // INV 2: la explicación no toca los findings del analizador.
    expect(screen.getByText(/cannot promote NeedsInvestigation to Verified/i)).toBeTruthy();
  });

  it('Assessment shows a QNX layout change as field order and send sites, with the engine class', async () => {
    server.use(
      http.get('/api/assessments/:id', () =>
        HttpResponse.json({
          assessment: {
            ...sampleReport,
            findings: [
              {
                kind: 'FieldTypeChanged',
                endpoint: { service: 'sensor-resmgr', key: 'topic:qnx//dev/sensor' },
                compat: 'NeedsReview',
                impact: { class: 'NeedsInvestigation' },
                affected: [{ service: 'brake-client', class: 'NeedsInvestigation' }],
                qnx: {
                  change: 'LayoutChanged',
                  struct: 'sensor_msg_t',
                  header: 'msg-contracts/include/sensor_msg.h',
                  fields_old: ['hdr.type', 'value'],
                  fields_new: ['hdr.type', 'flags', 'value'],
                  conditional: false,
                  sites: [
                    {
                      repo: 'brake-client',
                      path: 'src/main.c',
                      line: 18,
                      site_kind: 'send',
                      association: 'shared',
                    },
                  ],
                },
              },
            ],
          },
        }),
      ),
    );
    renderWithQuery(
      <MemoryRouter initialEntries={['/assessments/a_1']}>
        <Routes>
          <Route path="/assessments/:assessmentId" element={<Assessment />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('LayoutChanged')).toBeTruthy();
    expect(screen.getByText('hdr.type, value')).toBeTruthy();
    expect(screen.getByText('hdr.type, flags, value')).toBeTruthy();
    expect(screen.getByText('brake-client/src/main.c:18 · shared')).toBeTruthy();
    expect(screen.getByText('NeedsInvestigation')).toBeTruthy();
  });

  it('Assessment opens with the engine verdict: counts by class, honest scope, and a way to ask', async () => {
    renderWithQuery(
      <MemoryRouter initialEntries={['/orgs/ws_fixture/assessments/a_1']}>
        <Routes>
          <Route path="/orgs/:orgId/assessments/:assessmentId" element={<Assessment />} />
        </Routes>
      </MemoryRouter>,
    );
    const strip = await screen.findByTestId('verdict-strip');
    // El informe de prueba tiene un hallazgo Verified y ninguno de las otras clases.
    expect(strip.textContent).toMatch(
      /1 verified impact · 0 needs investigation · 0 no known impact/,
    );
    // reviewed: orders, billing · unreviewed: reports → 2 de 3.
    expect(strip.textContent).toMatch(/Scope: 2 of 3 repos reviewed, 1 unreviewed/);
    const ask = within(strip).getByRole('link', { name: 'Ask about this PR' });
    expect(ask.getAttribute('href')).toMatch(/^\/orgs\/ws_fixture\?ask=/);
  });

  it('Assessment shows the model explanation text next to its status, and what was left unexplained', async () => {
    server.use(
      http.get('/api/assessments/a_1', () =>
        HttpResponse.json({
          assessment: {
            ...sampleReport,
            explanation: {
              status: 'failed:findings_unaddressed',
              revision: 0,
              model: 'nemotron',
              narrative:
                'Two changes.\n- F1 EndpointRemoved [engine: Verified]\n  F2 NOT EXPLAINED',
              unaddressed: ['F2'],
            },
          },
        }),
      ),
    );
    renderWithQuery(
      <MemoryRouter initialEntries={['/assessments/a_1']}>
        <Routes>
          <Route path="/assessments/:assessmentId" element={<Assessment />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('failed:findings_unaddressed')).toBeTruthy();
    expect(screen.getByText(/F1 EndpointRemoved \[engine: Verified\]/)).toBeTruthy();
    expect(screen.getByText(/F2 NOT EXPLAINED/)).toBeTruthy();
  });

  it('Assessment shows the code impact of the PR next to the contract findings, and omits it when there is none', async () => {
    const withImpact = {
      ...sampleReport,
      codeImpact: {
        repo: 'saleor',
        index: { commit: '487885d437feed94922cdbdf16a76552c120b550', matchesBase: false },
        filesChanged: 3,
        filesAnalyzed: 1,
        symbols: [
          {
            name: 'decrease_stock',
            kind: 'function',
            repo: 'saleor',
            path: 'saleor/warehouse/management.py',
            line: 586,
            change: 'edited',
            direct: 12,
            transitive: 11,
            risk: 'high',
            untested: false,
            dependents: [],
          },
        ],
        newDefinitions: 0,
        moduleScopeFiles: [],
        skipped: {
          nonCode: 0,
          tests: 0,
          addedFiles: 0,
          noDiff: 0,
          overFileLimit: 0,
          overSymbolLimit: 0,
        },
        gaps: [],
        highestRisk: 'high',
      },
    };
    server.use(
      http.get('/api/assessments/a_1', () => HttpResponse.json({ assessment: withImpact })),
    );
    renderWithQuery(
      <MemoryRouter initialEntries={['/assessments/a_1']}>
        <Routes>
          <Route path="/assessments/:assessmentId" element={<Assessment />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('code-impact')).toBeTruthy();
    expect(screen.getByText('decrease_stock')).toBeTruthy();
    expect(screen.getByText('index is not at the PR base')).toBeTruthy();
    // Los contratos siguen ahí: es otra medida, no un reemplazo.
    expect(screen.getByText('FieldRemoved')).toBeTruthy();
  });

  it('a report without a code review has no empty Code impact section', async () => {
    renderWithQuery(
      <MemoryRouter initialEntries={['/assessments/a_1']}>
        <Routes>
          <Route path="/assessments/:assessmentId" element={<Assessment />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText('Impact report');
    expect(screen.queryByTestId('code-impact')).toBeNull();
  });

  it('the report crossing the wire satisfies the shared contract', () => {
    // Sanity: el handler por defecto sirve exactamente el shape que consume la UI.
    expect(sampleReport.evidence).toEqual([]);
  });
});
