import { test, expect } from '../../support/fixtures';
import { expectJson } from '../../support/api-client';
import { knownBug } from '../../support/known-bug';
import { SEEDED_ADMIN, newShopOwner, newTourist } from '../../support/factories';
import { LoginResponse } from '../../support/schemas';

test.describe('Authentication', () => {
  test('AUTH-01 seeded admin can log in and receives a valid JWT @smoke', async ({ anon }) => {
    const body = await expectJson(await anon.login(SEEDED_ADMIN.email, SEEDED_ADMIN.password), 200);
    const parsed = LoginResponse.parse(body);
    expect(parsed.Email).toBe(SEEDED_ADMIN.email);
  });

  test('AUTH-02 wrong password is rejected with 401 and a generic message', async ({ anon }) => {
    const body = await expectJson(await anon.login(SEEDED_ADMIN.email, 'wrong-password'), 401);
    expect(body.Message).toBe('Invalid credentials');
  });

  test('AUTH-03 unknown email gives the same response as a wrong password (no user enumeration)', async ({ anon }) => {
    const unknown = await anon.login(`nobody_${Date.now()}@test.local`, 'whatever');
    const wrongPw = await anon.login(SEEDED_ADMIN.email, 'whatever');
    expect(unknown.status()).toBe(wrongPw.status());
    expect(await unknown.json()).toEqual(await wrongPw.json());
  });

  for (const [label, body] of [
    ['missing body fields', {}],
    ['empty email', { Email: '', Password: 'x' }],
  ] as const) {
    test(`AUTH-04 login validation: ${label} → 400`, async ({ anon }) => {
      await expectJson(await anon.post('/api/auth/login', body), 400);
    });
  }

  test('AUTH-05 /me returns the caller profile and requires a token', async ({ anon, tourist }) => {
    await expectJson(await anon.me(), 401);
    const me = await expectJson(await tourist.api.me(), 200);
    expect(me).toMatchObject({ Id: tourist.userId, Email: tourist.email, Role: 3 });
  });

  test('AUTH-06 tampered JWT signature is rejected', async ({ anon, tourist }) => {
    const [h, p] = tourist.token.split('.');
    const forged = anon.as(`${h}.${p}.invalidsignature`);
    await expectJson(await forged.me(), 401);
  });
});

test.describe('Tourist self-registration', () => {
  test('REG-01 tourist registers and is logged in immediately', async ({ anon }) => {
    const data = newTourist();
    const body = await expectJson(await anon.registerTourist(data), 200);
    LoginResponse.parse(body);
  });

  test('REG-02 password shorter than 6 chars is rejected', async ({ anon }) => {
    const body = await expectJson(await anon.registerTourist({ ...newTourist(), Password: '12345' }), 400);
    expect(body.Message).toContain('6');
  });

  test('REG-03 duplicate email is rejected', async ({ anon }) => {
    const data = newTourist();
    await expectJson(await anon.registerTourist(data), 200);
    await expectJson(await anon.registerTourist({ ...data, Username: `${data.Username}_2` }), 400);
  });
});

test.describe('Shop-owner approval workflow', () => {
  test('OWN-01 pending shop owner cannot log in until approved', async ({ anon, admin }) => {
    const data = newShopOwner();
    const reg = await expectJson(await anon.registerShopOwner(data), 200);

    const pending = await expectJson(await anon.login(data.Email, data.Password), 403);
    expect(pending.Code).toBe('ACCOUNT_PENDING_APPROVAL');

    const queue = await expectJson<any[]>(await admin.api.get('/api/auth/pending-shop-owners'), 200);
    expect(queue.map((u) => u.Id)).toContain(reg.UserId);

    await expectJson(await admin.api.approveShopOwner(reg.UserId), 200);
    LoginResponse.parse(await expectJson(await anon.login(data.Email, data.Password), 200));
  });

  test('OWN-02 rejected shop owner can never log in', async ({ anon, admin }) => {
    knownBug('BUG-07', 'Rejected shop owner gets "Invalid credentials" instead of a rejection notice');
    const data = newShopOwner();
    const reg = await expectJson(await anon.registerShopOwner(data), 200);
    await expectJson(await admin.api.rejectShopOwner(reg.UserId), 200);
    const body = await expectJson(await anon.login(data.Email, data.Password), 403);
    expect(body.Code).toBe('ACCOUNT_REJECTED');
  });

  test('OWN-03 a shop owner cannot approve another shop owner', async ({ anon, owner }) => {
    const reg = await expectJson(await anon.registerShopOwner(newShopOwner()), 200);
    await expectJson(await owner.api.approveShopOwner(reg.UserId), 403);
  });
});
