import { test, expect } from '../../support/fixtures';
import { expectJson } from '../../support/api-client';
import { knownBug } from '../../support/known-bug';
import { newPoi } from '../../support/factories';
import { Poi } from '../../support/schemas';

test.describe('POI catalogue (public, used by the mobile app)', () => {
  test('POI-01 public list contains active POIs ordered by Priority desc @smoke', async ({ anon, createActivePoi }) => {
    const { id } = await createActivePoi();
    const list = await expectJson<any[]>(await anon.listPois(), 200);
    Poi.parse(list.find((p) => p.Id === id));

    const priorities = list.map((p) => p.Priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => b - a));
  });

  test('POI-02 public POI payload never exposes owner account data', async ({ anon, createActivePoi }) => {
    const { id } = await createActivePoi();
    const poi = await expectJson(await anon.getPoi(id), 200);
    expect(poi).not.toHaveProperty('Owner');
    expect(JSON.stringify(poi)).not.toMatch(/PasswordHash|\$2[aby]\$/);
  });

  test('POI-03 unknown POI id → 404', async ({ anon }) => {
    await expectJson(await anon.getPoi(2_000_000_000), 404);
  });

  test('POI-04 narration content is returned per language', async ({ anon, createActivePoi }) => {
    const { id } = await createActivePoi({
      Contents: [{ Language: 'en', TextContent: 'Welcome to the QA food stall.' }],
    });
    const en = await expectJson(await anon.getPoiContent(id, 'en'), 200);
    expect(en.TextContent).toBe('Welcome to the QA food stall.');
    await expectJson(await anon.getPoiContent(id, 'xx'), 404);
  });
});

test.describe('POI management by shop owners', () => {
  test('POI-10 owner creates a POI; owner id is taken from the token, not the body', async ({ owner, otherOwner }) => {
    const created = await expectJson(await owner.api.createPoi(newPoi({ OwnerId: otherOwner.userId })), 201);
    expect(created.OwnerId).toBe(owner.userId);
  });

  test('POI-11 my-pois lists only the caller\'s POIs', async ({ owner, otherOwner }) => {
    const mine = await expectJson(await owner.api.createPoi(newPoi()), 201);
    const theirs = await expectJson(await otherOwner.api.createPoi(newPoi()), 201);
    const list = await expectJson<any[]>(await owner.api.myPois(), 200);
    const ids = list.map((p) => p.Id);
    expect(ids).toContain(mine.Id);
    expect(ids).not.toContain(theirs.Id);
  });

  test('POI-12 owner can update own POI and the change is persisted', async ({ owner, anon, createActivePoi }) => {
    knownBug('BUG-02', 'POI update returns 200 but is never persisted');
    const { id } = await createActivePoi();
    const updated = await expectJson(await owner.api.updatePoi(id, newPoi({ Name: 'Renamed stall', Radius: 80 })), 200);
    expect(updated.Name).toBe('Renamed stall');

    // The response echoes the request object — only a fresh read proves the write happened.
    const reread = await expectJson(await anon.getPoi(id), 200);
    expect(reread).toMatchObject({ Name: 'Renamed stall', Radius: 80 });
  });

  test('POI-13 owner cannot update or delete another owner\'s POI (IDOR)', async ({ otherOwner, createActivePoi }) => {
    const { id } = await createActivePoi();
    await expectJson(await otherOwner.api.updatePoi(id, newPoi({ Name: 'hijacked' })), 403);
    await expectJson(await otherOwner.api.deletePoi(id), 403);
  });

  test('POI-14 owner deletes own POI and it disappears from the catalogue', async ({ owner, anon, createActivePoi }) => {
    knownBug('BUG-02', 'POI delete returns 204 but POI stays active');
    const { id } = await createActivePoi();
    await expectJson(await owner.api.deletePoi(id), 204);
    await expectJson(await anon.getPoi(id), 404);
  });

  test('POI-15 tourist cannot create POIs', async ({ tourist }) => {
    await expectJson(await tourist.api.createPoi(newPoi()), 403);
  });

  for (const [label, patch] of [
    ['empty body', null],
    ['empty name', { Name: '' }],
    ['latitude out of range', { Latitude: 999 }],
    ['longitude out of range', { Longitude: -500 }],
    ['negative geofence radius', { Radius: -5 }],
    ['zero geofence radius', { Radius: 0 }],
    ['priority outside the 1–3 price tiers', { Priority: 99 }],
    ['PriceMin greater than PriceMax', { PriceMin: 500_000, PriceMax: 10_000 }],
  ] as const) {
    test(`POI-16 create validation: ${label} → 400`, async ({ owner }) => {
      knownBug('BUG-09', 'POI create/update has no input validation');
      const body = patch === null ? {} : newPoi(patch as Record<string, unknown>);
      const res = await owner.api.createPoi(body);
      expect(res.status(), (await res.text()).slice(0, 200)).toBe(400);
    });
  }
});
