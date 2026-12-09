import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildApp } from './http/app.ts';
import { SqliteCouponRepository } from './repo/couponRepository.ts';
import { CouponService } from './service/couponService.ts';

const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DB_PATH ?? 'data/coupons.db';

if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });

const app = buildApp(new CouponService(new SqliteCouponRepository(dbPath)));

app.listen({ port, host: '127.0.0.1' }).then(() => {
  console.log(`Coupon engine running at http://localhost:${port}  (database: ${dbPath})`);
});
