import { test, expect } from '../../support/fixtures';
import { expectJson } from '../../support/api-client';
import { knownBug } from '../../support/known-bug';
import { newPoi } from '../../support/factories';

/**
 * Security / business-logic abuse cases.
 * Each test asserts the SECURE behaviour. A failing test == a confirmed vulnerability.
 * Confirmed findings are documented in BUGS.md and tagged with their bug id.
 */
test.describe('Security @security', () => {
  test('SEC-01 anonymous caller must not be able to reset the admin password via /api/auth/seed', async ({ anon }) => {
    knownBug('BUG-01', 'Unauthenticated admin password reset via /api/auth/seed?force=true');
    const res = await anon.get('/api/auth/seed', { force: true });
    const body = await res.text();
    expect(body, 'endpoint must not report a password reset').not.toMatch(/password reset/i);
    expect([401, 403, 404], `got ${res.status()}: ${body}`).toContain(res.status());
  });

  test('SEC-02 tourist must not read visit logs (incl. GPS coordinates) of an arbitrary POI', async ({ anon, admin, tourist, createActivePoi }) => {
    knownBug('BUG-04', 'Any logged-in user can read POI visit logs incl. GPS coordinates');
    const { id } = await createActivePoi();
    await expectJson(await anon.logVisit({ poiId: id, userId: 'victim-device', latitude: 10.7701, longitude: 106.6801, visitType: 1 }), 202);

    // Wait for the background worker to flush the queue (batch every 500 ms).
    await expect.poll(async () => (await expectJson<any[]>(await admin.api.poiVisitLogs(id), 200)).length, { timeout: 10_000 }).toBeGreaterThan(0);

    const res = await tourist.api.poiVisitLogs(id);
    expect(res.status(), `tourist got: ${(await res.text()).slice(0, 200)}`).toBe(403);
    await expectJson(await tourist.api.poiStatistics(id), 403);
  });

  // SEC-03 / SEC-04 currently pass only because BUG-02 drops every POI update.
  // UpdatePOIAsync copies Priority, Rating and ReviewCount straight from the request body,
  // so these become exploitable the moment BUG-02 is fixed — kept as regression guards (see BUGS.md, LATENT-01).
  test('SEC-03 owner must not upgrade POI priority tier after paying for a cheaper tier', async ({ owner, anon, createActivePoi }) => {
    const { id } = await createActivePoi({ Priority: 1 }); // paid 1,000,000 VND
    const res = await owner.api.updatePoi(id, newPoi({ Priority: 3 })); // tier worth 7,000,000 VND

    const poi = await expectJson(await anon.getPoi(id), 200);
    expect(
      res.status() >= 400 || poi.Priority === 1,
      `update returned ${res.status()} and public Priority is now ${poi.Priority} without a new payment`,
    ).toBe(true);
  });

  test('SEC-04 owner must not set their own Rating / ReviewCount', async ({ owner, anon, createActivePoi }) => {
    const { id } = await createActivePoi();
    await owner.api.updatePoi(id, newPoi({ Rating: 5, ReviewCount: 9999 }));
    const poi = await expectJson(await anon.getPoi(id), 200);
    expect(poi.ReviewCount, 'review count is user-generated, not owner-editable').not.toBe(9999);
  });

  test('SEC-05 a newly created POI must stay hidden until its listing fee is verified', async ({ owner, anon }) => {
    knownBug('BUG-03', 'Unpaid POIs are published immediately (listing-fee bypass)');
    const poi = await expectJson(await owner.api.createPoi(newPoi()), 201);
    const list = await expectJson<any[]>(await anon.listPois(), 200);
    expect(list.map((p) => p.Id), 'unpaid POI is already in the public catalogue').not.toContain(poi.Id);
    await expectJson(await anon.getPoi(poi.Id), 404);
  });

  test('SEC-06 anonymous visit must not be attributed to another user id', async ({ anon, admin, tourist, createActivePoi }) => {
    knownBug('BUG-06', 'Anonymous visits can be attributed to any user id');
    const { id } = await createActivePoi();
    const victimId = String(tourist.userId);
    await expectJson(await anon.logVisit({ poiId: id, userId: victimId, visitType: 1 }), 202);

    await expect.poll(async () => (await expectJson<any[]>(await admin.api.poiVisitLogs(id), 200)).length, { timeout: 10_000 }).toBeGreaterThan(0);
    const logs = await expectJson<any[]>(await admin.api.poiVisitLogs(id), 200);
    expect(logs.map((l) => l.UserId), 'unauthenticated request was logged as a real user').not.toContain(victimId);
  });

  test('SEC-08 an out-of-range priority must not outrank paid tiers while billed at the cheapest tier', async ({ owner, admin, anon }) => {
    knownBug('BUG-10', 'Priority 99 is billed 1,000,000 VND yet outranks every 7,000,000 VND POI');
    const poi = await owner.api.createPoi(newPoi({ Priority: 99 }));
    if (poi.status() >= 400) return; // input rejected → secure

    const { Id } = await poi.json();
    const pay = await expectJson(await owner.api.reportPoiPayment(Id), 200);
    await expectJson(await admin.api.verifyPoiPayment(pay.id), 200);

    // Geofence selection & catalogue order both sort by Priority desc, so 99 beats the top paid tier (3).
    const live = await expectJson(await anon.getPoi(Id), 200);
    expect(live.Priority > 3 && pay.amount < 7_000_000, `Priority ${live.Priority} live for only ${pay.amount} VND`).toBe(false);
  });

  test('SEC-07 visit for a non-existent POI is rejected synchronously', async ({ anon }) => {
    knownBug('BUG-08', 'Visit for non-existent POI accepted (202) then silently dropped');
    // Accepting it (202) means bad data is only discovered later by the background worker.
    const res = await anon.logVisit({ poiId: 2_000_000_000, visitType: 1 });
    expect(res.status()).toBe(400);
  });
});
