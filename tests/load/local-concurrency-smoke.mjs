// CircleUp — Safe Bounded Local Concurrency & Auth-Wall Benchmark (Node.js)
// Zero database writes, zero real-user notifications, zero container disruption.

const BASE_URL = process.env.CIRCLEUP_GATEWAY_URL || 'http://localhost:8085';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function runStage(name, path, expectedStatus, totalRequests, concurrency) {
  const latencies = [];
  let ok = 0;
  let unexpected = 0;
  let errors = 0;
  let index = 0;
  const statusCounts = {};
  const started = performance.now();

  async function worker() {
    while (true) {
      const i = index++;
      if (i >= totalRequests) break;
      const t0 = performance.now();
      try {
        const res = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(5000) });
        await res.arrayBuffer();
        const ms = performance.now() - t0;
        latencies.push(ms);
        statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;
        if (res.status === expectedStatus) ok++;
        else unexpected++;
      } catch {
        errors++;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = (performance.now() - started) / 1000;
  latencies.sort((a, b) => a - b);

  return {
    name,
    path,
    totalRequests,
    concurrency,
    rps: +(totalRequests / elapsedSec).toFixed(1),
    elapsedSec: +elapsedSec.toFixed(2),
    ok,
    unexpected,
    errors,
    statusCounts,
    p50Ms: +percentile(latencies, 50).toFixed(1),
    p95Ms: +percentile(latencies, 95).toFixed(1),
    p99Ms: +percentile(latencies, 99).toFixed(1),
    maxMs: latencies.length ? +latencies[latencies.length - 1].toFixed(1) : 0,
  };
}

const results = [];
results.push(await runStage('gateway-health-low', '/health', 200, 100, 10));
results.push(await runStage('gateway-health-med', '/health', 200, 300, 30));
results.push(await runStage('auth-wall-groups', '/api/groups', 401, 60, 10));
results.push(await runStage('auth-wall-events', '/api/events/00000000-0000-0000-0000-000000000000', 401, 60, 10));
results.push(await runStage('auth-wall-reports', '/api/reports', 401, 60, 10));
results.push(await runStage('auth-wall-notifications', '/api/notifications', 401, 60, 10));
results.push(await runStage('auth-wall-admin-rules', '/api/admin/rules', 401, 20, 5));
results.push(await runStage('blocked-actuator', '/actuator/health', 404, 40, 10));

console.log(JSON.stringify({ baseUrl: BASE_URL, timestamp: new Date().toISOString(), results }, null, 2));
const failed = results.some((r) => r.errors > 0 || (r.unexpected > 0 && !r.statusCounts[429]));
process.exitCode = failed ? 1 : 0;
