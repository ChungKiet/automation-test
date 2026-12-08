import { test, expect } from '../../support/fixtures';
import { expectJson } from '../../support/api-client';
import { knownBug } from '../../support/known-bug';
import { SEEDED_ADMIN, newShopOwner, uid } from '../../support/factories';
import { ApprovalsPage, CreatePoiPage, LoginPage, PaymentPendingPage, PoiPaymentsPage, RegisterShopOwnerPage } from '../../support/pages';

/**
 * End-to-end business journey across two browser sessions (shop owner + admin)
 * and the public mobile API:
 *   register → admin approves → create POI with narration → pay → admin verifies → live in the app.
 */
test.describe('Shop-owner onboarding journey @e2e', () => {
  test('WEB-01 new shop owner goes from sign-up to a live, narrated POI @smoke', async ({ browser, anon }) => {
    test.setTimeout(120_000);
    const ownerData = newShopOwner();
    const poiName = `Bún bò QA ${uid()}`;

    const ownerCtx = await browser.newContext();
    const adminCtx = await browser.newContext();
    const ownerPage = await ownerCtx.newPage();
    const adminPage = await adminCtx.newPage();

    await test.step('Shop owner self-registers and is told to wait for approval', async () => {
      await new RegisterShopOwnerPage(ownerPage).register(ownerData);
      await expect(ownerPage).toHaveURL(/\/Auth\/Login/);
      await expect(ownerPage.getByText(/chờ Admin duyệt/)).toBeVisible();
    });

    await test.step('Login is blocked while pending', async () => {
      await new LoginPage(ownerPage).login(ownerData.Email, ownerData.Password);
      await expect(ownerPage.getByText(/chờ Admin duyệt/)).toBeVisible();
      await expect(ownerPage).toHaveURL(/\/Auth\/Login/);
    });

    await test.step('Admin approves the account', async () => {
      await new LoginPage(adminPage).login(SEEDED_ADMIN.email, SEEDED_ADMIN.password);
      await expect(adminPage).toHaveURL(/\/Home\/Dashboard/);
      const approvals = new ApprovalsPage(adminPage);
      await approvals.goto();
      await approvals.approve(ownerData.Email);
      await expect(approvals.rowFor(ownerData.Email)).toHaveCount(0);
    });

    let poiId = 0;
    // Vietnamese text triggers live machine translation through the external MyMemory API (slow, rate-limited),
    // so the journey uses EN + KO narration to stay deterministic. Translation is out of scope here.
    await test.step('Owner logs in and creates a POI with English + Korean narration', async () => {
      await new LoginPage(ownerPage).login(ownerData.Email, ownerData.Password);
      await expect(ownerPage).toHaveURL(/\/ShopOwner\/Dashboard/);
      poiId = await new CreatePoiPage(ownerPage).create({
        name: poiName,
        description: 'Quán bún bò test tự động',
        address: '12 Hồ Thị Kỷ, Quận 10, TP.HCM',
        lat: 10.7656,
        lng: 106.6795,
        radius: 40,
        priority: 2,
        narration: { en: 'Welcome to the beef noodle stall.', ko: '소고기 쌀국수 가게에 오신 것을 환영합니다.' },
      });
    });

    await test.step('POI is NOT public before payment', async () => {
      await expectJson(await anon.getPoi(poiId), 404);
    });

    let transferRef = '';
    await test.step('Owner sees the tier price and reports the bank transfer', async () => {
      await expect(ownerPage.getByText(/3[.,]000[.,]000/).first()).toBeVisible(); // priority 2 = 3,000,000 VND
      const pending = new PaymentPendingPage(ownerPage);
      await pending.reportTransfer();
      transferRef = (await pending.transferRef().textContent())!.match(/POIPAY-\d+-[A-F0-9]{6}/)![0];
    });

    await test.step('Admin verifies the payment in the reconciliation screen', async () => {
      const payments = new PoiPaymentsPage(adminPage);
      await payments.goto('Pending');
      await expect(payments.rowFor(transferRef)).toContainText(poiName);
      await payments.verify(transferRef);
    });

    await test.step('POI and both narrations are now served to the mobile app', async () => {
      const poi = await expectJson(await anon.getPoi(poiId), 200);
      expect(poi).toMatchObject({ Name: poiName, Priority: 2, Radius: 40 });
      const en = await expectJson(await anon.getPoiContent(poiId, 'en'), 200);
      expect(en.TextContent).toBe('Welcome to the beef noodle stall.');
      const ko = await expectJson(await anon.getPoiContent(poiId, 'ko'), 200);
      expect(ko.TextContent).toContain('환영합니다');
    });

    await ownerCtx.close();
    await adminCtx.close();
  });
});

test.describe('Portal access control @e2e', () => {
  test('WEB-02 anonymous visitor is redirected to login from admin pages', async ({ page }) => {
    for (const path of ['/Home/Dashboard', '/Approvals', '/POIPayments', '/Heatmap', '/ShopOwner/Dashboard']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/Auth\/Login/);
    }
  });

  test('WEB-03 shop owner cannot open admin-only pages', async ({ page, owner }) => {
    await new LoginPage(page).login(owner.email, owner.password);
    await expect(page).toHaveURL(/\/ShopOwner\/Dashboard/);
    for (const path of ['/Approvals', '/POIPayments', '/SubscriptionPayments', '/ShopOwners']) {
      await page.goto(path);
      await expect(page, `${path} must not render for a shop owner`).not.toHaveURL(new RegExp(`${path}$`));
    }
  });

  test('WEB-04 wrong password shows an error without disclosing default credentials', async ({ page }) => {
    knownBug('BUG-11', 'Login error message discloses the default admin email and password');
    await new LoginPage(page).login(SEEDED_ADMIN.email, 'wrong-password');
    await expect(page.getByText(/không đúng/)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('admin123');
  });
});
