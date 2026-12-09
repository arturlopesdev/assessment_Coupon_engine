import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/http/app.ts';
import { makeService } from './helpers.ts';

let app: FastifyInstance;

beforeEach(() => {
  app = buildApp(makeService().service);
});

const create = (body: object) => app.inject({ method: 'POST', url: '/api/coupons', payload: body });
const apply = (body: object) => app.inject({ method: 'POST', url: '/api/coupons/apply', payload: body });

const save10 = { code: 'SAVE10', discountType: 'percent', discountValue: '10', expiresOn: '2027-06-30', usageLimit: 3, minOrderValue: '50.00' };

describe('HTTP API', () => {
  it('POST /api/coupons creates a coupon (201)', async () => {
    const res = await create(save10);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      code: 'SAVE10', discountType: 'percent', discountValue: '10',
      minOrderValue: '50.00', usageLimit: 3, usedCount: 0, remainingUses: 3,
    });
  });

  it('returns 400 with field details for invalid input', async () => {
    const res = await create({ ...save10, code: 'no spaces' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVALID_INPUT');
    expect(res.json().error.details).toHaveProperty('code');
  });

  it('returns 400 for a malformed JSON body', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/coupons', headers: { 'content-type': 'application/json' }, payload: '{bad',
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 409 for a duplicate code', async () => {
    await create(save10);
    const res = await create(save10);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('COUPON_ALREADY_EXISTS');
  });

  it('POST /api/coupons/apply returns the discounted total as strings', async () => {
    await create(save10);
    const res = await apply({ code: 'save10', cartTotal: '80.00' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ code: 'SAVE10', cartTotal: '80.00', discount: '8.00', total: '72.00' });
  });

  it('returns 422 when a business rule rejects the coupon', async () => {
    await create(save10);
    const res = await apply({ code: 'SAVE10', cartTotal: '49.99' });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toMatchObject({ code: 'MIN_ORDER_NOT_MET', details: { minOrderValue: '50.00' } });
  });

  it('returns 404 for an unknown coupon', async () => {
    expect((await apply({ code: 'NOPE', cartTotal: '10' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/coupons/NOPE' })).statusCode).toBe(404);
  });

  it('GET /api/coupons/:code shows how many times it was used', async () => {
    await create(save10);
    await apply({ code: 'SAVE10', cartTotal: '80' });
    await apply({ code: 'SAVE10', cartTotal: '10' }); // rejected: below minimum, must not count
    const res = await app.inject({ method: 'GET', url: '/api/coupons/save10' });
    expect(res.json()).toMatchObject({ usedCount: 1, remainingUses: 2 });
  });

  it('handles a burst of simultaneous applies without exceeding the limit', async () => {
    await create({ ...save10, code: 'BURST', usageLimit: 5, minOrderValue: undefined });
    const results = await Promise.all(
      Array.from({ length: 20 }, () => apply({ code: 'BURST', cartTotal: '10' })),
    );
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(5);
    expect(results.filter((r) => r.json().error?.code === 'USAGE_LIMIT_REACHED')).toHaveLength(15);
  });

  it('serves the frontend at /', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Coupon Engine');
  });
});
