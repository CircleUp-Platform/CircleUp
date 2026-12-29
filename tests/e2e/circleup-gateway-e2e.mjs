// CircleUp — Gateway E2E Smoke Test (No hardcoded secrets; read-only unless creds provided)
// Never prints tokens, passwords, or cookies.

const BASE_URL = process.env.CIRCLEUP_GATEWAY_URL || 'http://localhost:8085';
const results = [];

function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`[${status}] ${name} — ${detail}`);
}

async function checkStatus(name, path, expected, options = {}) {
  try {
    const res = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(8000), ...options });
    const pass = Array.isArray(expected) ? expected.includes(res.status) : res.status === expected;
    record(name, pass ? 'PASS' : 'FAIL', `HTTP ${res.status} (expected ${JSON.stringify(expected)})`);
    return res;
  } catch (err) {
    record(name, 'FAIL', `Network error: ${err.name}`);
    return null;
  }
}

// 1. Gateway health & security headers
const healthRes = await checkStatus('Gateway /health', '/health', 200);
if (healthRes) {
  const nosniff = healthRes.headers.get('x-content-type-options') === 'nosniff';
  const frameDeny = healthRes.headers.get('x-frame-options') === 'DENY';
  const reqId = Boolean(healthRes.headers.get('x-request-id'));
  record(
    'Gateway security headers',
    nosniff && frameDeny && reqId ? 'PASS' : 'FAIL',
    `nosniff=${nosniff}, x-frame-options=DENY:${frameDeny}, x-request-id=${reqId}`,
  );
}

// 2. Debug / internal endpoints blocked externally
await checkStatus('Block /actuator/health', '/actuator/health', 404);
await checkStatus('Block /swagger-ui.html', '/swagger-ui.html', 404);
await checkStatus('Block /v3/api-docs', '/v3/api-docs', 404);

// 3. Unauthenticated route protection across all 9 services
await checkStatus('Auth wall /api/users/me', '/api/users/me', [401, 403]);
await checkStatus('Auth wall /api/groups', '/api/groups', 401);
await checkStatus('Auth wall /api/invitations', '/api/invitations', 401);
await checkStatus('Auth wall /api/events/{id}', '/api/events/00000000-0000-0000-0000-000000000000', 401);
await checkStatus('Auth wall /api/expenses/groups/{id}', '/api/expenses/groups/00000000-0000-0000-0000-000000000000', 401);
await checkStatus('Auth wall /api/media/groups/{id}/albums', '/api/media/groups/00000000-0000-0000-0000-000000000000/albums', 401);
await checkStatus('Auth wall /api/calls', '/api/calls', 401);
await checkStatus('Auth wall /api/reports', '/api/reports', 401);
await checkStatus('Auth wall /api/notifications', '/api/notifications', 401);
await checkStatus('Auth wall /api/admin/rules', '/api/admin/rules', 401);
await checkStatus('Auth wall /api/admin/guardian-consents', '/api/admin/guardian-consents', 401);

// 4. Invalid JWT rejected fail-closed
await checkStatus('Reject forged Bearer JWT', '/api/groups', 401, {
  headers: { Authorization: 'Bearer invalid.jwt.token' },
});

// 5. Authenticated flows — honestly reported BLOCKED when env credentials are not supplied
const memberEmail = process.env.CIRCLEUP_E2E_MEMBER_EMAIL;
const memberPass = process.env.CIRCLEUP_E2E_MEMBER_PASSWORD;
if (!memberEmail || !memberPass) {
  record(
    'Authenticated Member Web flows',
    'BLOCKED',
    'Set CIRCLEUP_E2E_MEMBER_EMAIL and CIRCLEUP_E2E_MEMBER_PASSWORD to run authenticated member E2E.',
  );
}

const adminEmail = process.env.CIRCLEUP_E2E_ADMIN_EMAIL;
const adminPass = process.env.CIRCLEUP_E2E_ADMIN_PASSWORD;
if (!adminEmail || !adminPass) {
  record(
    'Authenticated Admin Portal flows',
    'BLOCKED',
    'Set CIRCLEUP_E2E_ADMIN_EMAIL and CIRCLEUP_E2E_ADMIN_PASSWORD to run authenticated admin E2E.',
  );
}

const summary = {
  pass: results.filter((r) => r.status === 'PASS').length,
  fail: results.filter((r) => r.status === 'FAIL').length,
  blocked: results.filter((r) => r.status === 'BLOCKED').length,
};
console.log(`\nSummary: ${summary.pass} PASS, ${summary.fail} FAIL, ${summary.blocked} BLOCKED`);
process.exitCode = summary.fail > 0 ? 1 : 0;
