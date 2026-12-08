import { z } from 'zod';

/** API serialises with PropertyNamingPolicy = null → PascalCase keys. */
export const LoginResponse = z.object({
  Token: z.string().regex(/^[\w-]+\.[\w-]+\.[\w-]+$/, 'JWT format'),
  UserId: z.number().int().positive(),
  Username: z.string(),
  Email: z.string().email(),
  FullName: z.string().nullable(),
});

export const Poi = z.object({
  Id: z.number().int().positive(),
  Name: z.string().min(1),
  Latitude: z.number().gte(-90).lte(90),
  Longitude: z.number().gte(-180).lte(180),
  Radius: z.number().positive(),
  Priority: z.number().int(),
  OwnerId: z.number().int().nullable(),
  IsActive: z.boolean(),
  Contents: z.array(
    z.object({ Language: z.string(), TextContent: z.string().nullable() }).passthrough(),
  ),
}).passthrough();

export const PoiPayment = z.object({
  Id: z.number().int().positive(),
  POIId: z.number().int().positive(),
  Priority: z.number().int(),
  AmountVnd: z.number().int().positive(),
  TransferRef: z.string().regex(/^POIPAY-\d+-[A-F0-9]{6}$/),
  Status: z.enum(['Pending', 'Verified', 'Rejected']),
}).passthrough();

export const Entitlement = z.discriminatedUnion('status', [
  z.object({ status: z.literal('none') }),
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('active'), planCode: z.string(), expiresAtUtc: z.string() }),
]);
