import { test, expect } from '../../support/fixtures';
import { expectJson } from '../../support/api-client';
import { newPoi, newSubscription } from '../../support/factories';
import { Entitlement, PoiPayment } from '../../support/schemas';

/** Business rule (POIPricing): price depends on POI priority tier. */
const PRICE_BY_PRIORITY: Record<number, number> = { 1: 1_000_000, 2: 3_000_000, 3: 7_000_000 };

test.describe('POI listing payment (shop owner → admin reconciliation)', () => {
  for (const [priority, price] of Object.entries(PRICE_BY_PRIORITY)) {
    test(`PAY-01 priority ${priority} is charged ${price.toLocaleString('en')} VND`, async ({ owner }) => {
      const poi = await expectJson(await owner.api.createPoi(newPoi({ Priority: Number(priority) })), 201);
      const pay = await expectJson(await owner.api.reportPoiPayment(poi.Id), 200);
      expect(pay).toMatchObject({ duplicate: false, amount: price });
      expect(pay.transferRef).toMatch(new RegExp(`^POIPAY-${poi.Id}-[A-F0-9]{6}$`));
    });
  }

  test('PAY-02 full flow: report → Pending → admin verifies → Verified & POI active @smoke', async ({ owner, admin, anon }) => {
    const poi = await expectJson(await owner.api.createPoi(newPoi()), 201);
    const pay = await expectJson(await owner.api.reportPoiPayment(poi.Id), 200);

    const pending = PoiPayment.parse(await expectJson(await owner.api.poiPaymentByPoi(poi.Id), 200));
    expect(pending.Status).toBe('Pending');

    await expectJson(await admin.api.verifyPoiPayment(pay.id, 'bank statement matched'), 200);

    const verified = await expectJson(await owner.api.poiPaymentByPoi(poi.Id), 200);
    expect(verified).toMatchObject({ Status: 'Verified', AdminNote: 'bank statement matched' });
    await expectJson(await anon.getPoi(poi.Id), 200);
  });

  test('PAY-03 reporting twice returns the existing record (idempotent)', async ({ owner }) => {
    const poi = await expectJson(await owner.api.createPoi(newPoi()), 201);
    const first = await expectJson(await owner.api.reportPoiPayment(poi.Id), 200);
    const second = await expectJson(await owner.api.reportPoiPayment(poi.Id), 200);
    expect(second).toMatchObject({ duplicate: true, id: first.id, transferRef: first.transferRef });
  });

  test('PAY-04 owner cannot report payment for someone else\'s POI', async ({ owner, otherOwner }) => {
    const poi = await expectJson(await owner.api.createPoi(newPoi()), 201);
    await expectJson(await otherOwner.api.reportPoiPayment(poi.Id), 404);
  });

  test('PAY-05 owner cannot read another owner\'s payment record', async ({ owner, otherOwner }) => {
    const poi = await expectJson(await owner.api.createPoi(newPoi()), 201);
    await expectJson(await owner.api.reportPoiPayment(poi.Id), 200);
    await expectJson(await otherOwner.api.poiPaymentByPoi(poi.Id), 404);
  });

  test('PAY-06 admin rejection keeps the payment out of Verified', async ({ owner, admin }) => {
    const poi = await expectJson(await owner.api.createPoi(newPoi()), 201);
    const pay = await expectJson(await owner.api.reportPoiPayment(poi.Id), 200);
    await expectJson(await admin.api.rejectPoiPayment(pay.id, 'no matching transfer'), 200);
    const row = await expectJson(await owner.api.poiPaymentByPoi(poi.Id), 200);
    expect(row.Status).toBe('Rejected');
  });
});

test.describe('Mobile subscription (anonymous device → admin reconciliation)', () => {
  test('SUB-01 entitlement goes none → pending → active after admin verifies @smoke', async ({ anon, admin }) => {
    const sub = newSubscription({ PlanCode: 'W' });
    expect(Entitlement.parse(await expectJson(await anon.entitlement(sub.DeviceKey), 200)).status).toBe('none');

    const report = await expectJson(await anon.reportSubscription(sub), 200);
    expect(report.duplicate).toBe(false);
    expect(Entitlement.parse(await expectJson(await anon.entitlement(sub.DeviceKey), 200)).status).toBe('pending');

    await expectJson(await admin.api.verifySubscription(report.id), 200);
    const active = Entitlement.parse(await expectJson(await anon.entitlement(sub.DeviceKey), 200));
    expect(active).toMatchObject({ status: 'active', planCode: 'W' });

    // Weekly plan → expires ~7 days after verification
    if (active.status === 'active') {
      const days = (Date.parse(active.expiresAtUtc) - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(6.9);
      expect(days).toBeLessThan(7.1);
    }
  });

  test('SUB-02 same device + same transfer ref within 48h is de-duplicated', async ({ anon }) => {
    const sub = newSubscription();
    const first = await expectJson(await anon.reportSubscription(sub), 200);
    const again = await expectJson(await anon.reportSubscription(sub), 200);
    expect(again).toMatchObject({ duplicate: true, id: first.id });
  });

  for (const [label, patch] of [
    ['DeviceKey too short', { DeviceKey: 'abc' }],
    ['DeviceKey too long', { DeviceKey: 'x'.repeat(17) }],
    ['TransferRef too short', { TransferRef: '12345' }],
    ['zero amount', { AmountVnd: 0 }],
    ['negative amount', { AmountVnd: -1 }],
    ['amount over 100M', { AmountVnd: 100_000_001 }],
    ['PlanCode too long', { PlanCode: 'TOOLONG99' }],
  ] as const) {
    test(`SUB-03 validation: ${label} → 400`, async ({ anon }) => {
      await expectJson(await anon.reportSubscription(newSubscription(patch)), 400);
    });
  }

  test('SUB-04 a reported (unverified) payment never grants access by itself', async ({ anon }) => {
    const sub = newSubscription({ SubscriptionExpiresAtUtc: '2099-01-01T00:00:00Z' } as any);
    await expectJson(await anon.reportSubscription(sub), 200);
    const ent = await expectJson(await anon.entitlement(sub.DeviceKey), 200);
    expect(ent.status).toBe('pending');
  });
});
