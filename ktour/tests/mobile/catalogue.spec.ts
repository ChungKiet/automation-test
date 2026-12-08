import { test, expect, setGps, unlockApp, openTab } from '../../support/mobile';
import { expectJson } from '../../support/api-client';

/**
 * The app's catalogue must reflect what the API serves (real Hồ Thị Kỷ food-street data,
 * loaded with seed/seed-real-pois.py). Screens are attached to the report as evidence.
 */
const HO_THI_KY = { lat: 10.7655, lng: 106.6765 };

test.describe('Catalogue on device @mobile @e2e', () => {
  test('MOB-05 stalls served by the API are listed in the app with their names', async ({ driver, anon, admin }, testInfo) => {
    const pois = await expectJson<any[]>(await anon.listPois(), 200);
    test.skip(pois.length < 5, 'load the real catalogue first: python seed/seed-real-pois.py | docker compose exec -T db psql ...');

    await setGps(driver, HO_THI_KY.lat, HO_THI_KY.lng);
    await unlockApp(driver, anon, admin);

    // Attached to the HTML report and kept under evidence/ for the README.
    const shot = async (name: string) => {
      const path = `evidence/mobile/MOB-05-${name}.png`;
      await driver.saveScreenshot(path);
      await testInfo.attach(name, { path, contentType: 'image/png' });
    };

    await test.step('Home tab', async () => {
      await driver.pause(3_000); // images load from Supabase storage
      await shot('home');
    });

    await test.step('Places tab lists the API catalogue', async () => {
      await openTab(driver, 'Địa điểm');
      // The first few stalls (sorted as the app sorts them) must be on screen — compare by name.
      // One page-source read per poll (one round-trip), then match names locally.
      const xmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      await expect
        .poll(async () => {
          const source = await driver.getPageSource();
          return pois.filter((p) => p.Name && source.includes(`text="${xmlText(p.Name)}"`)).length;
        }, { timeout: 30_000, message: 'at least 2 API stall names visible in the list' })
        .toBeGreaterThanOrEqual(2);
      await driver.pause(2_000);
      await shot('places');
    });

    await test.step('Map tab', async () => {
      await openTab(driver, 'Bản đồ');
      // The Leaflet map (WebView, loaded from the network) opens the stall the tourist is standing at.
      // Its popup shows the street address — the native list below the map does not.
      await expect
        .poll(async () => /Hồ Thị Kỷ, Phường/.test(await driver.getPageSource()), {
          timeout: 45_000, message: 'map popup for the stall at the GPS position' })
        .toBe(true);
      await driver.pause(1_500);
      await shot('map');
    });
  });
});
