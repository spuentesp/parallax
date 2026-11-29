import { useCallback, useEffect, useState } from 'react';
import { isMock, loadReview } from './bridge.js';
import { expectedLine } from './format.js';
import Graph from './Graph.jsx';
import PullRequest from './PullRequest.jsx';

function Loading() {
  return (
    <div className="state" role="status" aria-live="polite">
      <div className="skeleton wide" />
      <div className="skeleton" />
      <div className="skeleton graph-skeleton" />
      <p className="muted">Reading the ticket and asking Parallax…</p>
    </div>
  );
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="state error" role="alert">
      <strong>Parallax could not be read.</strong>
      <p>{message}</p>
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function Expected({ expected }) {
  const hasGraph = expected.graph?.nodes?.length > 0;
  return (
    <section className="card">
      <h2>What the ticket predicts</h2>
      <p className="lead">{expectedLine(expected.summary)}</p>
      {hasGraph && (
        <>
          <Graph graph={expected.graph} />
          <p className="legend">
            <span className="swatch proven" /> proven by code
            <span className="swatch inferred" /> inferred, needs checking
            <span className="swatch dot" /> criticality
          </p>
        </>
      )}
      {!hasGraph && (
        <p className="muted">
          Name a service or endpoint in the ticket, for example a method like
          <code> CreateSandbox</code> or a route like <code>POST /v1/chat/completions</code>.
        </p>
      )}
      {expected.unmatchedTerms?.length > 0 && (
        <p className="muted small">
          Not found in the architecture:{' '}
          {expected.unmatchedTerms.map((t) => (
            <code key={t}>{t}</code>
          ))}
        </p>
      )}
    </section>
  );
}

function Steps({ steps }) {
  if (!steps?.length) return null;
  return (
    <div className="steps">
      <h3>What to do next</h3>
      <ol>
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </div>
  );
}

function Contacts({ contacts }) {
  if (!contacts?.length) return null;
  return (
    <p className="contacts">
      <strong>Talk to:</strong>{' '}
      {contacts.map((c) => (
        <span className="chip owner" key={c.service}>
          {c.owner} <span className="muted">· {c.service}</span>
          {c.criticality && <span className="muted"> · {c.criticality}</span>}
        </span>
      ))}
    </p>
  );
}

export default function App() {
  const [state, setState] = useState({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const data = await loadReview();
      setState(data?.error ? { status: 'error', message: data.error } : { status: 'ready', data });
    } catch (e) {
      setState({ status: 'error', message: String(e?.message ?? e) });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.status === 'loading') return <Loading />;
  if (state.status === 'error') return <ErrorState message={state.message} onRetry={load} />;

  const { data } = state;
  return (
    <main className="panel">
      <header className="bar">
        <h1>
          Parallax <span className="muted">impact{data.issueKey ? ` · ${data.issueKey}` : ''}</span>
        </h1>
        <button type="button" className="quiet" onClick={load} aria-label="Refresh">
          Refresh
        </button>
      </header>

      <Contacts contacts={data.contacts} />
      <Expected expected={data.expected} />
      {data.pullRequests.map((pr) => (
        <PullRequest key={pr.url} pr={pr} refresh={load} />
      ))}
      {data.nextSteps && (
        <section className="card">
          <Steps steps={data.nextSteps} />
        </section>
      )}

      <footer className="muted small">
        The prediction comes from the ticket's words; the evidence comes from the code graph.
        {isMock() ? ' (mock data)' : ''}
      </footer>
    </main>
  );
}
