import { useState } from 'react';
import { openUrl, requestAnalysis } from './bridge.js';
import { countsLine, driftTone, prUrl, reachLine, statusLabel } from './format.js';
import { shortLabel } from './layout.js';

const MAX_UNNAMED_SHOWN = 5;

function Link({ href, children }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        openUrl(href);
      }}
    >
      {children}
    </a>
  );
}

function Unnamed({ items }) {
  if (!items?.length) return null;
  const shown = items.slice(0, MAX_UNNAMED_SHOWN);
  return (
    <div className="unnamed">
      <h3>Touched, but never named in the ticket</h3>
      <ul>
        {shown.map((f) => (
          <li key={f.endpoint}>
            <span className="mono" title={f.endpoint}>
              {shortLabel(f.endpoint)}
            </span>
            <span className="muted"> · {f.service} · </span>
            <span className={`chip ${f.class === 'Verified' ? 'good' : 'notice'}`}>
              {f.class === 'Verified' ? 'proven' : 'needs investigation'}
            </span>
            <span className="muted small"> {reachLine(f)}</span>
          </li>
        ))}
      </ul>
      {items.length > shown.length && (
        <p className="muted small">and {items.length - shown.length} more</p>
      )}
    </div>
  );
}

function CodeRisk({ code }) {
  if (!code?.symbols?.length) return null;
  return (
    <div className="code">
      <h3>
        Code edited in {code.repo}
        <span className="muted small">
          {' '}
          · {code.filesChanged} files changed, {code.filesAnalyzed} analysed
        </span>
      </h3>
      <ul>
        {code.symbols.map((s) => (
          <li key={`${s.path}:${s.line}:${s.name}`}>
            <span className="mono">{s.name}</span>
            <span className={`chip risk-${s.risk}`}>{s.risk} risk</span>
            {s.untested && <span className="chip notice">untested</span>}
            <div className="muted small mono">
              {s.path}:{s.line}
            </div>
          </li>
        ))}
      </ul>
    </div>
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

export default function PullRequest({ pr, refresh }) {
  const [requestState, setRequestState] = useState('');
  const askForAnalysis = async () => {
    setRequestState('Requesting analysis…');
    try {
      const result = await requestAnalysis(pr.url);
      if (result?.error) {
        setRequestState(result.error);
      } else if (result?.status === 'started' || result?.status === 'running') {
        setRequestState('Analysis is running. Refresh this panel in a few minutes.');
      } else if (result?.status === 'exists') {
        setRequestState('An analysis is already available. Refreshing…');
        await refresh();
      } else {
        setRequestState(result?.detail ?? 'The analysis request could not be started.');
      }
    } catch (error) {
      setRequestState(String(error?.message ?? error));
    }
  };

  if (pr.note) {
    return (
      <section className="card">
        <h2>Linked pull request</h2>
        <p className="muted">
          <Link href={pr.url}>{pr.url.replace('https://github.com/', '')}</Link>
        </p>
        <p>{pr.note}</p>
        {pr.requestable && (
          <>
            <button
              type="button"
              onClick={askForAnalysis}
              disabled={requestState.startsWith('Requesting')}
            >
              Analyse this pull request
            </button>
            {requestState && (
              <p role="status" aria-live="polite">
                {requestState}
              </p>
            )}
          </>
        )}
      </section>
    );
  }

  const { assessment: a, drift } = pr;
  const tone = driftTone(drift);
  const url = prUrl(a.pr);

  return (
    <section className="card">
      <h2>
        What the pull request actually changed
        <span className="pill">{statusLabel(a.status, a.coverage.complete)}</span>
      </h2>
      <p className="muted small">
        {url ? <Link href={url}>{a.pr}</Link> : a.pr} · {countsLine(a.counts)}
      </p>

      <div className={`headline ${tone}`}>
        <strong>{drift.headline}</strong>
      </div>

      <Unnamed items={drift.touchedButNotNamed} />
      {drift.couldNotCompare > 0 && (
        <p className="muted small">
          {drift.couldNotCompare} methods in the interface files this PR changed could not be
          compared (streaming or schema-less methods). That is not evidence that they changed.
        </p>
      )}
      <CodeRisk code={a.codeImpact} />

      {drift.caveat && <p className="caveat">{drift.caveat}</p>}
      <Steps steps={pr.nextSteps} />

      {a.explanation && (
        <details className="explain">
          <summary>Explanation written by a language model ({a.explanation.model})</summary>
          <p>{a.explanation.text}</p>
          <p className="muted small">{a.explanation.note}</p>
        </details>
      )}
    </section>
  );
}
