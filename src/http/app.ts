import Fastify, { type FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Coupon } from '../domain/coupon.ts';
import { formatMoney, formatPercent } from '../domain/money.ts';
import { CouponError, type ErrorKind } from '../errors.ts';
import type { CouponService } from '../service/couponService.ts';

const STATUS: Record<ErrorKind, number> = {
  validation: 400,
  not_found: 404,
  conflict: 409,
  rejected: 422, // the request is well-formed, but a business rule says no
};

const indexHtml = readFileSync(fileURLToPath(new URL('../../public/index.html', import.meta.url)), 'utf8');

/** Amounts go out as strings ("72.00") so no client ever parses money into a float. */
function present(c: Coupon) {
  return {
    code: c.code,
    discountType: c.discountType,
    discountValue: c.discountType === 'percent' ? formatPercent(c.discountValue) : formatMoney(c.discountValue),
    expiresOn: c.expiresOn,
    minOrderValue: c.minOrderCents > 0 ? formatMoney(c.minOrderCents) : null,
    usageLimit: c.usageLimit,
    usedCount: c.usedCount,
    remainingUses: c.usageLimit - c.usedCount,
    createdAt: c.createdAt,
  };
}

export function buildApp(service: CouponService): FastifyInstance {
  const app = Fastify({ logger: false });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof CouponError) {
      return reply.status(STATUS[error.kind]).send({
        error: { code: error.code, message: error.message, ...(error.details && { details: error.details }) },
      });
    }
    const { statusCode, message } = error as { statusCode?: number; message?: string };
    if (statusCode && statusCode < 500) {
      // e.g. malformed JSON body
      return reply.status(statusCode).send({ error: { code: 'INVALID_INPUT', message: message ?? 'Bad request.' } });
    }
    app.log.error(error);
    return reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' } });
  });

  app.get('/', (_req, reply) => reply.type('text/html').send(indexHtml));

  app.post('/api/coupons', (req, reply) => {
    const coupon = service.create(req.body);
    return reply.status(201).send(present(coupon));
  });

  app.get('/api/coupons/:code', (req) => {
    const { code } = req.params as { code: string };
    return present(service.get(code));
  });

  app.post('/api/coupons/apply', (req) => {
    const r = service.apply(req.body);
    return {
      code: r.code,
      cartTotal: formatMoney(r.cartCents),
      discount: formatMoney(r.discountCents),
      total: formatMoney(r.totalCents),
    };
  });

  return app;
}
