import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('staging admin routing', () => {
  it('keeps the admin prefix and query when returning from sign-in', async () => {
    vi.stubEnv('VITE_ADMIN_PORTAL_URL', 'https://app.example.test/admin/console');
    const { resolveAdminPortalTarget } = await import('./roleRouting');

    expect(resolveAdminPortalTarget('/users?page=2')).toBe(
      'https://app.example.test/admin/users?page=2',
    );
  });

  it('rejects a path that the browser normalizes into an external URL', async () => {
    vi.stubEnv('VITE_ADMIN_PORTAL_URL', 'https://app.example.test/admin/console');
    const { resolveAdminPortalTarget } = await import('./roleRouting');

    expect(resolveAdminPortalTarget('/\\elsewhere.example/')).toBe(
      'https://app.example.test/admin/console',
    );
  });
});
