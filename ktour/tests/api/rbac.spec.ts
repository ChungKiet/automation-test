import { test, expect } from '../../support/fixtures';
import type { KTourApi } from '../../support/api-client';

/**
 * Role-based access control matrix.
 * Each row: endpoint × role → expected HTTP status family.
 *   'ok'   = 2xx (or 4xx caused by validation / missing data, i.e. the request got past authorization)
 *   401    = unauthenticated
 *   403    = authenticated but forbidden
 */
type Role = 'anon' | 'tourist' | 'owner' | 'admin';
type Expect = 'ok' | 401 | 403;
type Row = { name: string; call: (api: KTourApi) => Promise<import('@playwright/test').APIResponse>; expect: Record<Role, Expect> };

const ADMIN_ONLY: Record<Role, Expect> = { anon: 401, tourist: 403, owner: 403, admin: 'ok' };
const OWNER_ONLY: Record<Role, Expect> = { anon: 401, tourist: 403, owner: 'ok', admin: 403 };
const PUBLIC: Record<Role, Expect> = { anon: 'ok', tourist: 'ok', owner: 'ok', admin: 'ok' };

const matrix: Row[] = [
  // Admin back-office
  { name: 'GET  /api/auth/pending-shop-owners', call: (a) => a.get('/api/auth/pending-shop-owners'), expect: ADMIN_ONLY },
  { name: 'GET  /api/auth/shop-owners', call: (a) => a.get('/api/auth/shop-owners'), expect: ADMIN_ONLY },
  { name: 'GET  /api/auth/tourists', call: (a) => a.get('/api/auth/tourists'), expect: ADMIN_ONLY },
  { name: 'POST /api/auth/register (create staff)', call: (a) => a.post('/api/auth/register', {}), expect: ADMIN_ONLY },
  { name: 'GET  /api/analytics/summary', call: (a) => a.get('/api/analytics/summary'), expect: ADMIN_ONLY },
  { name: 'GET  /api/analytics/top-pois', call: (a) => a.get('/api/analytics/top-pois'), expect: ADMIN_ONLY },
  { name: 'GET  /api/analytics/heatmap', call: (a) => a.get('/api/analytics/heatmap'), expect: ADMIN_ONLY },
  { name: 'GET  /api/analytics/devices', call: (a) => a.get('/api/analytics/devices'), expect: ADMIN_ONLY },
  { name: 'GET  /api/analytics/online-now', call: (a) => a.get('/api/analytics/online-now'), expect: ADMIN_ONLY },
  { name: 'GET  /api/poi-payments', call: (a) => a.get('/api/poi-payments'), expect: ADMIN_ONLY },
  { name: 'GET  /api/poi-payments/summary', call: (a) => a.get('/api/poi-payments/summary'), expect: ADMIN_ONLY },
  { name: 'POST /api/poi-payments/{id}/verify', call: (a) => a.post('/api/poi-payments/999999/verify', {}), expect: ADMIN_ONLY },
  { name: 'GET  /api/subscription-payments', call: (a) => a.get('/api/subscription-payments'), expect: ADMIN_ONLY },
  { name: 'POST /api/subscription-payments/{id}/verify', call: (a) => a.post('/api/subscription-payments/999999/verify', {}), expect: ADMIN_ONLY },

  // Shop-owner self-service
  { name: 'POST /api/poi (create)', call: (a) => a.post('/api/poi', {}), expect: OWNER_ONLY },
  { name: 'GET  /api/poi/my-pois', call: (a) => a.get('/api/poi/my-pois'), expect: OWNER_ONLY },
  { name: 'POST /api/poi-payments/report', call: (a) => a.post('/api/poi-payments/report', { POIId: 999999 }), expect: OWNER_ONLY },

  // Public catalogue used by the mobile app
  { name: 'GET  /api/poi', call: (a) => a.get('/api/poi'), expect: PUBLIC },
  { name: 'GET  /api/subscription-payments/entitlement', call: (a) => a.get('/api/subscription-payments/entitlement', { deviceKey: 'abcd' }), expect: PUBLIC },
];

for (const row of matrix) {
  test.describe(`RBAC ${row.name}`, () => {
    for (const role of ['anon', 'tourist', 'owner', 'admin'] as Role[]) {
      const expected = row.expect[role];
      test(`${role} → ${expected}`, async ({ anon, tourist, owner, admin }) => {
        const api = { anon, tourist: tourist.api, owner: owner.api, admin: admin.api }[role];
        const res = await row.call(api);
        if (expected === 'ok') {
          expect([401, 403], `${role} should be authorized, got ${res.status()}`).not.toContain(res.status());
          expect(res.status(), 'no server errors').toBeLessThan(500);
        } else {
          expect(res.status()).toBe(expected);
        }
      });
    }
  });
}
