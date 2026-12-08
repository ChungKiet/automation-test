import { test, expect } from '../../support/fixtures';
import { expectJson } from '../../support/api-client';
import { knownBug } from '../../support/known-bug';
import { SEEDED_ADMIN, newPoi, newShopOwner } from '../../support/factories';
import { LoginPage, PoiPaymentsPage } from '../../support/pages';

/**
 * Stored XSS: a shop owner controls the POI name, which the admin's payment
 * reconciliation page renders with @Html.Raw inside an onclick="" attribute.
 */
test.describe('Admin portal security @security @e2e', () => {
  test('WEB-10 POI name is rendered safely in the admin payment queue (stored XSS)', async ({ page, owner }) => {
    knownBug('BUG-12', 'Stored XSS: shop-owner POI name executes in the admin payment page');
    const payload = 'Bun Bo"><img src=x onerror="window.__xss=document.cookie||1">';

    const poi = await expectJson(await owner.api.createPoi(newPoi({ Name: payload })), 201);
    const pay = await expectJson(await owner.api.reportPoiPayment(poi.Id), 200);

    await new LoginPage(page).login(SEEDED_ADMIN.email, SEEDED_ADMIN.password);
    const payments = new PoiPaymentsPage(page);
    await payments.goto('Pending');
    await expect(payments.rowFor(pay.transferRef)).toBeVisible();

    const executed = await page.evaluate(() => (window as any).__xss);
    expect(executed, 'attacker script ran in the admin session').toBeUndefined();
  });

  test('WEB-13 anonymous shop-owner sign-up cannot run script in the admin approval queue (stored XSS)', async ({ page, anon }) => {
    knownBug('BUG-12', 'Same @Html.Raw-in-onclick pattern on /ShopOwners: FullName from the PUBLIC sign-up form executes for the admin');
    // No account needed: shop-owner registration is public and lands in the admin's "Pending" queue.
    // Harmless proof-of-concept: sets a flag and shows a visible banner (no quotes needed inside the handler,
    // because the view only escapes single quotes).
    const banner = 'XSS PoC: this script came from an ANONYMOUS shop-owner sign-up and is running in the ADMIN session';
    const payload =
      `Lan"><img src=x onerror="window.__xss=1;document.body.prepend(Object.assign(document.createElement(\`div\`),` +
      `{id:\`xss-poc\`,textContent:\`${banner}\`,style:\`background:#c62828;color:#fff;padding:14px;font:600 16px sans-serif\`}))">`;
    await expectJson(await anon.registerShopOwner({ ...newShopOwner(), FullName: payload }), 200);

    await new LoginPage(page).login(SEEDED_ADMIN.email, SEEDED_ADMIN.password);
    await page.goto('/ShopOwners?status=Pending');
    await expect(page.getByText('Lan', { exact: false }).first()).toBeVisible();

    if (await page.locator('#xss-poc').isVisible()) {
      await page.screenshot({ path: 'evidence/web/BUG-12-xss-admin-session.png' });
      await test.info().attach('xss-proof', { path: 'evidence/web/BUG-12-xss-admin-session.png', contentType: 'image/png' });
    }
    expect(await page.evaluate(() => (window as any).__xss), 'attacker script ran in the admin session').toBeUndefined();
  });

  test('WEB-12 one shop owner cannot take down the admin POI management page', async ({ page, owner }) => {
    knownBug('BUG-13', 'A POI with an empty name crashes /POI for all admins (500)');
    // The API accepts an empty name (BUG-09); the admin list then calls Name.Substring(0, 1).
    await expectJson(await owner.api.createPoi(newPoi({ Name: '' })), 201);

    await new LoginPage(page).login(SEEDED_ADMIN.email, SEEDED_ADMIN.password);
    const res = await page.goto('/POI');
    expect(res?.status()).toBe(200);
  });

  test('WEB-11 admin pages render without server or JavaScript errors', async ({ page }) => {
    const jsErrors: string[] = [];
    page.on('pageerror', (e) => jsErrors.push(e.message));

    await new LoginPage(page).login(SEEDED_ADMIN.email, SEEDED_ADMIN.password);
    // '/POI' is covered by WEB-12 (crashes whenever any empty-named POI exists).
    for (const path of ['/Home/Dashboard', '/Approvals', '/ShopOwners', '/POIPayments', '/SubscriptionPayments', '/Analytics', '/Heatmap', '/Devices']) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBeLessThan(400);
      await expect(page, path).not.toHaveURL(/Error|AccessDenied|Login/);
    }
    expect(jsErrors, 'uncaught JS errors').toEqual([]);
  });
});
