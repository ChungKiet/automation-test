import { test as base, expect } from '@playwright/test';
import { KTourApi, expectJson } from './api-client';
import { SEEDED_ADMIN, newPoi, newShopOwner, newTourist } from './factories';
import { API_URL } from './env';

export type Actor = { api: KTourApi; userId: number; email: string; password: string; token: string };

type Fixtures = {
  /** Unauthenticated client. */
  anon: KTourApi;
  /** Seeded administrator. */
  admin: Actor;
  /** Freshly registered + admin-approved shop owner (isolated per test). */
  owner: Actor;
  /** A second, unrelated shop owner — for cross-tenant (IDOR) checks. */
  otherOwner: Actor;
  /** Freshly registered tourist. */
  tourist: Actor;
  /** Factory: POI owned by `owner`, payment reported and verified → publicly active. */
  createActivePoi: (overrides?: Record<string, unknown>) => Promise<{ id: number; paymentId: number }>;
};

async function login(anon: KTourApi, email: string, password: string) {
  const body = await expectJson(await anon.login(email, password), 200);
  return body as { Token: string; UserId: number };
}

async function approvedShopOwner(anon: KTourApi, admin: Actor): Promise<Actor> {
  const data = newShopOwner();
  const reg = await expectJson<{ UserId: number }>(await anon.registerShopOwner(data), 200);
  await expectJson(await admin.api.approveShopOwner(reg.UserId), 200);
  const { Token, UserId } = await login(anon, data.Email, data.Password);
  return { api: anon.as(Token), token: Token, userId: UserId, email: data.Email, password: data.Password };
}

export const test = base.extend<Fixtures>({
  // Own request context bound to the API, so UI projects (baseURL = web) can seed data through the API.
  anon: async ({ playwright }, use) => {
    const ctx = await playwright.request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } });
    await use(new KTourApi(ctx));
    await ctx.dispose();
  },

  admin: async ({ anon }, use) => {
    const { Token, UserId } = await login(anon, SEEDED_ADMIN.email, SEEDED_ADMIN.password);
    await use({ api: anon.as(Token), token: Token, userId: UserId, ...SEEDED_ADMIN });
  },

  owner: async ({ anon, admin }, use) => {
    await use(await approvedShopOwner(anon, admin));
  },

  otherOwner: async ({ anon, admin }, use) => {
    await use(await approvedShopOwner(anon, admin));
  },

  tourist: async ({ anon }, use) => {
    const data = newTourist();
    const body = await expectJson<{ Token: string; UserId: number }>(await anon.registerTourist(data), 200);
    await use({ api: anon.as(body.Token), token: body.Token, userId: body.UserId, email: data.Email, password: data.Password });
  },

  createActivePoi: async ({ owner, admin }, use) => {
    await use(async (overrides = {}) => {
      const poi = await expectJson<{ Id: number }>(await owner.api.createPoi(newPoi(overrides)), 201);
      const pay = await expectJson<{ id: number }>(await owner.api.reportPoiPayment(poi.Id), 200);
      await expectJson(await admin.api.verifyPoiPayment(pay.id, 'auto-verified by test fixture'), 200);
      return { id: poi.Id, paymentId: pay.id };
    });
  },
});

export { expect };
