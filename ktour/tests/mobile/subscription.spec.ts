import { test, expect, byText, scrollToAndTap, tapText } from '../../support/mobile';
import { expectJson } from '../../support/api-client';
import { Entitlement } from '../../support/schemas';

/**
 * Real device (Android) ⇄ API ⇄ admin: the subscription paywall.
 * A fresh install must stay locked until an admin reconciles the bank transfer.
 */
test.describe('Mobile paywall @mobile @e2e', () => {
  test('MOB-01 fresh install is locked behind the paywall until admin verifies the transfer', async ({ driver, anon, admin }) => {
    let transferRef = '';
    let deviceKey = '';

    await test.step('Paywall shows the 4 plans with VND prices', async () => {
      for (const plan of ['Gói Ngày', 'Gói Tuần', 'Gói Tháng', 'Gói Năm']) {
        await expect.poll(() => byText(driver, plan).isExisting(), { timeout: 60_000, message: plan }).toBe(true);
      }
      await expect.poll(() => byText(driver, '99.000 đ').isExisting()).toBe(true);
    });

    await test.step('Choose weekly plan → bank transfer details with a device-bound reference', async () => {
      await tapText(driver, 'Gói Tuần');
      await (await byText(driver, 'Nội dung chuyển khoản')).waitForDisplayed({ timeout: 15_000 });
      const ref = await driver.$('android=new UiSelector().textMatches("HSA[0-9A-F]{6}[DWMY]")');
      transferRef = await ref.getText();
      expect(transferRef).toMatch(/^HSA[0-9A-F]{6}W$/); // W = weekly plan code
      deviceKey = transferRef.slice(3, 9);
    });

    await test.step('Entitlement is "none" before reporting', async () => {
      expect(Entitlement.parse(await expectJson(await anon.entitlement(deviceKey), 200)).status).toBe('none');
    });

    await test.step('User taps "I have paid" → server records a pending payment', async () => {
      await scrollToAndTap(driver, 'Tôi đã thanh toán');
      await tapText(driver, 'OK', 30_000); // "Đã gửi báo" dialog
      const pending = await expectJson<any[]>(await admin.api.listSubscriptions('Pending'), 200);
      const row = pending.find((p) => p.TransferRef === transferRef);
      expect(row, 'payment report from the device reached the API').toMatchObject({ DeviceKey: deviceKey, PlanCode: 'W', AmountVnd: 99_000 });
    });

    await test.step('Still locked: "check approval" keeps the user on the paywall', async () => {
      await scrollToAndTap(driver, 'Kiểm tra đã duyệt');
      await (await byText(driver, 'Chưa vào được')).waitForDisplayed({ timeout: 30_000 });
      await tapText(driver, 'OK');
    });

    await test.step('Admin verifies → app unlocks into the main tabs', async () => {
      const pending = await expectJson<any[]>(await admin.api.listSubscriptions('Pending'), 200);
      const row = pending.find((p) => p.TransferRef === transferRef);
      await expectJson(await admin.api.verifySubscription(row.Id, 'mobile e2e'), 200);

      await scrollToAndTap(driver, 'Kiểm tra đã duyệt');
      await (await byText(driver, 'Bản đồ')).waitForDisplayed({ timeout: 60_000 });
      await expect.poll(() => byText(driver, 'Cài đặt').isExisting()).toBe(true);
    });
  });
});
