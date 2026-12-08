import { randomUUID } from 'node:crypto';

/** Short unique suffix so parallel workers never collide on unique columns. */
export const uid = () => randomUUID().replace(/-/g, '').slice(0, 10);

export const SEEDED_ADMIN = {
  email: process.env.KTOUR_ADMIN_EMAIL ?? 'admin@heristepai.com',
  password: process.env.KTOUR_ADMIN_PASSWORD ?? 'admin123',
};

export function newTourist() {
  const id = uid();
  return { Username: `tourist_${id}`, Email: `tourist_${id}@test.local`, Password: `Pw_${id}`, FullName: `Tourist ${id}` };
}

export function newShopOwner() {
  const id = uid();
  return {
    Username: `owner_${id}`,
    Email: `owner_${id}@test.local`,
    Password: `Pw_${id}`,
    FullName: `Owner ${id}`,
    Phone: '0900000000',
  };
}

/** A POI around Phố Hồ Thị Kỷ (HCMC). Address is set so the API skips the external geocoder. */
export function newPoi(overrides: Record<string, unknown> = {}) {
  const id = uid();
  return {
    Name: `QA Food Stall ${id}`,
    Description: 'Created by automated tests',
    Latitude: 10.7656 + Math.random() / 1000,
    Longitude: 106.6795 + Math.random() / 1000,
    Address: 'Hồ Thị Kỷ, Quận 10, TP.HCM',
    Radius: 50,
    Priority: 1,
    Category: 1,
    EstimatedMinutes: 20,
    PriceMin: 20000,
    PriceMax: 60000,
    Contents: [],
    ...overrides,
  };
}

/** DeviceKey must be 4–16 chars, TransferRef 6–64 chars (API validation). */
export function newSubscription(overrides: Record<string, unknown> = {}) {
  const id = uid();
  return {
    DeviceKey: `dev${id}`.slice(0, 16),
    TransferRef: `QA-${id}`,
    PlanCode: 'M', // D=1d, W=7d, M=30d, Y=365d
    PlanLabel: '1 month',
    AmountVnd: 49000,
    Platform: 'android',
    ...overrides,
  };
}
