// CircleUp — Reproducible k6 Load Test Script (STAGING / DEDICATED CAPACITY ENV ONLY)
// DO NOT run full-scale (5,000 VU) stages against the shared local/Render database.
// Usage (safe small smoke):
//   k6 run -e BASE_URL=http://localhost:8085 tests/load/circleup.k6.js
// Usage (approved staging ramp):
//   k6 run -e BASE_URL=https://staging-api.example.com -e PROFILE=staging tests/load/circleup.k6.js

import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8085';
const PROFILE = __ENV.PROFILE || 'smoke';

export const options = PROFILE === 'staging'
  ? {
      stages: [
        { duration: '1m', target: 50 },
        { duration: '2m', target: 250 },
        { duration: '3m', target: 1000 },
        { duration: '2m', target: 0 },
      ],
      thresholds: {
        http_req_failed: ['rate<0.01'],
        http_req_duration: ['p(95)<2000'],
      },
    }
  : {
      vus: 5,
      duration: '15s',
      thresholds: {
        http_req_failed: ['rate<0.01'],
        http_req_duration: ['p(95)<500'],
      },
    };

export default function () {
  const health = http.get(`${BASE_URL}/health`);
  check(health, { 'health 200': (r) => r.status === 200 });

  // Validate auth wall stays fast and fail-closed under concurrency (zero DB mutation)
  const guarded = http.get(`${BASE_URL}/api/reports`);
  check(guarded, { 'reports auth wall 401': (r) => r.status === 401 });

  sleep(0.5);
}
