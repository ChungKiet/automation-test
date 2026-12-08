import { test, expect, setGps, offsetMeters, unlockApp, clearLogcat, appLogs, openTab } from '../../support/mobile';
import { expectJson } from '../../support/api-client';
import { knownBug } from '../../support/known-bug';
import { uid } from '../../support/factories';

/**
 * Geofence-triggered audio narration on a real Android phone.
 * GPS is mocked through Appium (io.appium.settings acts as mock-location provider).
 *
 * Oracles (no reliance on fragile UI text):
 *   1. app log     "🎯 Geofence entered: <POI name>"      — the app's geofence engine fired
 *   2. app log     "TTS SpeakAsync completed for: <text>" — narration was actually spoken
 *   3. API         VisitLog { POId, VisitType = 1 }        — the visit reached analytics
 *
 * Each test uses its own random area (~km apart) so POIs from other tests never overlap.
 */
const GPS_TICK_MS = 5_000; // LocationService polls every 5 s
const randomArea = () => ({ lat: 15.86 + Math.random() * 0.05, lng: 108.30 + Math.random() * 0.05 }); // Hội An

async function geofenceVisits(admin: any, poiId: number) {
  const logs = await expectJson<any[]>(await admin.api.poiVisitLogs(poiId), 200);
  return logs.filter((l) => l.VisitType === 1);
}

test.describe('Geofence narration on device @mobile @e2e', () => {
  test('MOB-02 walking into a POI geofence triggers narration once and logs one visit', async ({ driver, anon, admin, createActivePoi }) => {
    const area = randomArea();
    const name = `Cao lầu QA ${uid()}`;
    const narration = `Xin chào, đây là quán cao lầu kiểm thử ${uid()}.`;
    const { id } = await createActivePoi({ Name: name, Latitude: area.lat, Longitude: area.lng, Radius: 60, Contents: [{ Language: 'vi', TextContent: narration }] });

    const far = offsetMeters(area.lat, area.lng, 400, 0);
    const edgeOutside = offsetMeters(area.lat, area.lng, 120, 0);
    const inside = offsetMeters(area.lat, area.lng, 15, 10);

    await setGps(driver, far.lat, far.lng);
    await unlockApp(driver, anon, admin);
    await openTab(driver, 'Bản đồ');
    clearLogcat();

    await test.step('120 m away (radius 60 m) → nothing fires', async () => {
      await setGps(driver, edgeOutside.lat, edgeOutside.lng);
      await driver.pause(GPS_TICK_MS * 3);
      expect(appLogs()).not.toContain(`Geofence entered: ${name}`);
      expect(await geofenceVisits(admin, id)).toHaveLength(0);
    });

    await test.step('Step inside → geofence fires, Vietnamese narration is spoken, visit is logged', async () => {
      await setGps(driver, inside.lat, inside.lng);
      await expect.poll(appLogs, { timeout: 30_000, message: 'geofence engine fired' }).toContain(`Geofence entered: ${name}`);
      await expect.poll(appLogs, { timeout: 45_000, message: 'TTS spoke the POI narration' }).toContain(`TTS SpeakAsync completed for: ${narration.slice(0, 30)}`);
      await expect.poll(async () => (await geofenceVisits(admin, id)).length, { timeout: 20_000 }).toBe(1);
    });

    await test.step('Leave and come back within 5 min → cooldown, no duplicate narration or visit', async () => {
      await setGps(driver, far.lat, far.lng);
      await driver.pause(GPS_TICK_MS * 2);
      await setGps(driver, inside.lat, inside.lng);
      await driver.pause(GPS_TICK_MS * 3);
      expect(appLogs().split(`Geofence entered: ${name}`).length - 1).toBe(1);
      expect(appLogs()).toContain(`Skipped (cooldown): ${name}`);
      expect(await geofenceVisits(admin, id)).toHaveLength(1);
    });
  });

  test('MOB-03 overlapping geofences: the higher-priority POI wins', async ({ driver, anon, admin, createActivePoi }) => {
    const area = randomArea();
    const low = await createActivePoi({ Name: `Low QA ${uid()}`, Latitude: area.lat, Longitude: area.lng, Radius: 80, Priority: 1 });
    const highPos = offsetMeters(area.lat, area.lng, 0, 40); // 40 m east, circles overlap
    const highName = `High QA ${uid()}`;
    const high = await createActivePoi({ Name: highName, Latitude: highPos.lat, Longitude: highPos.lng, Radius: 80, Priority: 3 });

    const far = offsetMeters(area.lat, area.lng, 500, 0);
    const nearerToLow = offsetMeters(area.lat, area.lng, 0, 10); // inside both, closer to the LOW one

    await setGps(driver, far.lat, far.lng);
    await unlockApp(driver, anon, admin);
    await openTab(driver, 'Bản đồ');
    clearLogcat();

    await setGps(driver, nearerToLow.lat, nearerToLow.lng);
    await expect.poll(appLogs, { timeout: 30_000 }).toContain(`Geofence entered: ${highName}`);
    await expect.poll(async () => (await geofenceVisits(admin, high.id)).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(1); // exact count: MOB-06
    expect(appLogs()).not.toContain(`Geofence entered: Low QA`);
    expect(await geofenceVisits(admin, low.id), 'lower-priority POI must not fire while the higher one wins').toHaveLength(0);
  });

  test('MOB-06 one walk into a stall produces exactly one visit (3 stalls)', async ({ driver, anon, admin, createActivePoi }) => {
    knownBug('BUG-16', 'GeofenceService.CheckGeofence is called concurrently by two view-models; the check-then-act race fires POIEntered twice');
    const area = randomArea();
    // 3 stalls 300 m apart along a street; the tourist walks from one to the next.
    const stalls = [];
    for (let i = 0; i < 3; i++) {
      const pos = offsetMeters(area.lat, area.lng, 0, i * 300);
      const name = `Stall ${i + 1} QA ${uid()}`;
      stalls.push({ name, pos, ...(await createActivePoi({ Name: name, Latitude: pos.lat, Longitude: pos.lng, Radius: 50 })) });
    }
    const start = offsetMeters(area.lat, area.lng, 0, -300);
    await setGps(driver, start.lat, start.lng);
    await unlockApp(driver, anon, admin);
    await openTab(driver, 'Bản đồ');
    clearLogcat();

    for (const s of stalls) {
      await setGps(driver, s.pos.lat, s.pos.lng);
      await expect.poll(appLogs, { timeout: 30_000 }).toContain(`Geofence entered: ${s.name}`);
      const between = offsetMeters(s.pos.lat, s.pos.lng, 0, 150);
      await setGps(driver, between.lat, between.lng); // leave before the next stall
      await driver.pause(GPS_TICK_MS * 2);
    }

    const counts = Object.fromEntries(await Promise.all(stalls.map(async (s) => [s.name, (await geofenceVisits(admin, s.id)).length])));
    test.info().annotations.push({ type: 'visits per stall', description: JSON.stringify(counts) });
    expect(counts, 'each physical entry must be counted once in analytics').toEqual(Object.fromEntries(stalls.map((s) => [s.name, 1])));
  });

  test('MOB-04 a visit is recorded even if the tourist never opens the Map tab', async ({ driver, anon, admin, createActivePoi }) => {
    knownBug('BUG-15', 'Geofence visits are only sent to the API by the Map tab view-model');
    const area = randomArea();
    const name = `Home-tab QA ${uid()}`;
    const { id } = await createActivePoi({ Name: name, Latitude: area.lat, Longitude: area.lng, Radius: 60 });
    const far = offsetMeters(area.lat, area.lng, 400, 0);
    const inside = offsetMeters(area.lat, area.lng, 10, 0);

    await setGps(driver, far.lat, far.lng);
    await unlockApp(driver, anon, admin); // lands on "Trang chủ" (Home)
    clearLogcat();

    await setGps(driver, inside.lat, inside.lng);
    await expect.poll(appLogs, { timeout: 30_000, message: 'geofence fired on the Home tab' }).toContain(`Geofence entered: ${name}`);
    // The app knows the tourist is at the POI — the visit must reach analytics as well.
    await expect.poll(async () => (await geofenceVisits(admin, id)).length, { timeout: 20_000 }).toBe(1);
  });
});
