import { test, expect } from '../../support/fixtures';
import { expectJson } from '../../support/api-client';
import { knownBug } from '../../support/known-bug';
import { newPoi, newSubscription } from '../../support/factories';

/**
 * Race-condition tests: fire N identical requests at the same instant, over several rounds.
 * Both payment endpoints use a "check, then insert" pattern with no unique constraint,
 * so the duplicate guard only protects sequential requests. A single round can miss the
 * race window; several rounds make the result reproducible.
 */
const PARALLEL = 20;
const ROUNDS = 5;

test.describe('Concurrency @security @concurrency', () => {
  test('CON-01 concurrent POI payment reports must create exactly one payment record', async ({ owner, admin }) => {
    knownBug('BUG-05', 'Concurrent reports create duplicate POI payment records');
    const perRound: number[] = [];

    for (let round = 0; round < ROUNDS; round++) {
      const poi = await expectJson(await owner.api.createPoi(newPoi()), 201);
      const responses = await Promise.all(Array.from({ length: PARALLEL }, () => owner.api.reportPoiPayment(poi.Id)));
      responses.forEach((r) => expect(r.status()).toBe(200));

      const all = await expectJson<any[]>(await admin.api.get('/api/poi-payments', { take: 500 }), 200);
      perRound.push(all.filter((p) => p.POIId === poi.Id).length);
    }

    test.info().annotations.push({ type: 'records per POI, by round', description: perRound.join(', ') });
    expect(perRound, 'each POI must have exactly 1 payment record').toEqual(Array(ROUNDS).fill(1));
  });

  test('CON-02 concurrent subscription reports (same device + transfer ref) must be de-duplicated', async ({ anon, admin }) => {
    knownBug('BUG-05', 'Concurrent reports create duplicate subscription records');
    const perRound: number[] = [];

    for (let round = 0; round < ROUNDS; round++) {
      const sub = newSubscription();
      const responses = await Promise.all(Array.from({ length: PARALLEL }, () => anon.reportSubscription(sub)));
      responses.forEach((r) => expect(r.status()).toBe(200));

      const all = await expectJson<any[]>(await admin.api.get('/api/subscription-payments', { take: 500 }), 200);
      perRound.push(all.filter((p) => p.TransferRef === sub.TransferRef).length);
    }

    test.info().annotations.push({ type: 'records per transfer, by round', description: perRound.join(', ') });
    expect(perRound, 'each bank transfer must produce exactly 1 record').toEqual(Array(ROUNDS).fill(1));
  });
});
