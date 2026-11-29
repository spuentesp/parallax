const baseUrl = (process.env.DEMO_URL ?? 'https://marbled-river-9619.fly.dev').replace(/\/$/, '');
const retryDelayMs = Number(process.env.DEMO_CHECK_RETRY_DELAY_MS ?? 10_000);
const deadline = Date.now() + 90_000;
let attempts = 0;

async function get(path) {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) throw new Error('90-second check window elapsed');
  const response = await fetch(`${baseUrl}${path}`, {
    signal: AbortSignal.timeout(Math.min(10_000, remainingMs)),
    headers: { accept: path === '/' ? 'text/html' : 'application/json' },
  });
  return { response, body: await response.text() };
}

let lastFailure = 'No check attempt completed.';
while (Date.now() < deadline) {
  attempts += 1;
  try {
    const health = await get('/api/health');
    let healthData;
    try {
      healthData = JSON.parse(health.body);
    } catch {
      healthData = null;
    }

    if (health.response.status !== 200 || healthData?.status !== 'ok' || healthData?.lainAdapter !== 'real') {
      lastFailure = `/api/health returned HTTP ${health.response.status}: ${health.body.slice(0, 2000)}`;
    } else {
      const web = await get('/');
      if (web.response.status === 200) {
        console.log(JSON.stringify({ ok: true, attempts, health: healthData, webStatus: web.response.status }));
        process.exit(0);
      }
      lastFailure = `/ returned HTTP ${web.response.status}: ${web.body.slice(0, 2000)}`;
    }
  } catch (error) {
    lastFailure = `Request error: ${error instanceof Error ? error.message : String(error)}`;
  }

  const remainingMs = deadline - Date.now();
  if (remainingMs > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(retryDelayMs, remainingMs)));
}

console.log(JSON.stringify({ ok: false, attempts, failure: lastFailure, checkedAt: new Date().toISOString() }));
process.exit(1);
