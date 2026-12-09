# Coupon Engine

A small coupon service: create coupons, apply them to a cart, see their state. TypeScript, Fastify, SQLite (built into Node), and a single HTML page.

## 1. How to run

**Requirement:** Node.js 22.5 or newer (`node --version`). Get it from https://nodejs.org (LTS) or run `nvm install` (the repo has an `.nvmrc`). Nothing else to install: no database server, no Docker, no build step.

```bash
git clone <this repo> && cd coupon-engine
npm install
npm start            # http://localhost:3000
```

Open http://localhost:3000 for the page (create, checkout, look up).
Data is stored in `data/coupons.db` and survives restarts. Delete that file to start fresh. You can set `PORT` and `DB_PATH` (`DB_PATH=:memory:` keeps everything in memory).

**Tests:**
```bash
npm test             # 47 tests: worked examples, domain rules, service, HTTP API, concurrency
npm run typecheck
```

**Example requests:**
```bash
# Create a coupon -> 201
curl -X POST localhost:3000/api/coupons -H 'Content-Type: application/json' \
  -d '{"code":"SAVE10","discountType":"percent","discountValue":"10","expiresOn":"2027-06-30","usageLimit":100,"minOrderValue":"50.00"}'

# Apply a coupon to a cart -> 200 {"code":"SAVE10","cartTotal":"80.00","discount":"8.00","total":"72.00"}
curl -X POST localhost:3000/api/coupons/apply -H 'Content-Type: application/json' \
  -d '{"code":"SAVE10","cartTotal":"80.00"}'

# Get coupon details -> 200 {..., "usedCount":1, "remainingUses":99}
curl localhost:3000/api/coupons/SAVE10
```

| Operation | Endpoint | Body |
|---|---|---|
| Create | `POST /api/coupons` | `code`, `discountType` (`percent`/`fixed`), `discountValue`, `expiresOn` (YYYY-MM-DD), `usageLimit`, `minOrderValue` (optional) |
| Apply | `POST /api/coupons/apply` | `code`, `cartTotal` |
| Get | `GET /api/coupons/:code` | none |

Errors always look like `{"error": {"code": "MIN_ORDER_NOT_MET", "message": "...", "details": {...}}}`:

| Status | Codes | Meaning |
|---|---|---|
| 400 | `INVALID_INPUT` | Bad or missing fields (`details` lists each one) |
| 404 | `COUPON_NOT_FOUND` | No such coupon |
| 409 | `COUPON_ALREADY_EXISTS` | Code taken (case-insensitive) |
| 422 | `COUPON_EXPIRED`, `MIN_ORDER_NOT_MET`, `USAGE_LIMIT_REACHED` | Valid request, but a business rule refuses it |

## 2. Decisions

### Rules the worked examples imply
- **SAVE15, $33.33 → $28.34: the discount is rounded down to the cent.** 15% of 3333 cents is 499.95. Rounding the discount half-up gives 500 and a $28.33 total, which contradicts the brief. Rounding down means we never give away more than the stated percentage, which is also the safe default for a merchant.
- **SAVE10 on exactly $50.00 is accepted: the minimum order is inclusive** (`total >= minimum`).
- **TENOFF $10 on $8 → $0.00: a fixed discount is capped at the cart total.** The total never goes negative. The response shows the discount actually given ($8.00), not the nominal $10.
- **SPRING applied on its expiry date works: the expiry date is inclusive,** valid through 23:59:59 of that day.

### Persistence: SQLite (via Node's built-in `node:sqlite`)
- It's a real database, so the usage limit is enforced with one atomic SQL statement (see below), and data survives restarts.
- It needs no installation, so it starts on a clean laptop with only Node. Using the built-in module also avoids `better-sqlite3`, which compiles native code and can fail on a fresh machine.
- **Rejected:** *in-memory* (data lost on restart, and it hides the concurrency problem instead of solving it). *JSON file* (no atomic updates, so it corrupts under concurrent writes). *Postgres* (the right production choice, but it needs Docker or an install, which raises the chance the reviewer can't start it).
- Trade-off: `node:sqlite` is still marked experimental in Node 22. I hide the warning. The API I use (prepare, run, get) is small and stable.

### Coupon codes
- 3–32 characters: `A–Z`, `0–9` and `-`, starting with a letter or digit.
- **Case-insensitive:** trimmed and uppercased on create, apply and lookup. Customers type codes by hand, and "save10" failing would be a support ticket. Uniqueness is case-insensitive too, so `SAVE10` and `save10` can't both exist.
- No spaces or underscores: they're easy to mistype or miss when a code is read aloud or printed. Accented and other non-ASCII letters are rejected to avoid look-alike characters.
- **Rejected:** case-sensitive codes (more combinations, but worse for customers), and auto-generated codes (the brief has merchants choosing readable codes like SAVE10).

### Usage limit and concurrency
- "Apply" uses up one redemption. The check and the increment are a single statement: `UPDATE ... SET used_count = used_count + 1 WHERE code = ? AND used_count < usage_limit`. If no row changed, the limit is reached. A read-then-write ("if used < limit, then save used + 1") lets two checkouts both take the last use.
- A `CHECK (used_count <= usage_limit)` constraint in the table is a second safety net.
- Checks run in this order: input → exists → expired → minimum order → **use a redemption last.** A rejected attempt never uses one up.
- Test: two separate connections to the same database file (standing in for two server processes) apply alternately, and exactly `limit` succeed. Note that inside one Node process, `node:sqlite` is synchronous, so requests can't interleave anyway. The atomic statement is what protects multiple processes or servers.

### Money
- All amounts are **integer cents** internally. Floats never touch money (`33.33 * 0.85` is `28.330499999999997` in JavaScript).
- Input is accepted as a string (`"33.33"`) or a JSON number (`33.33`), up to 2 decimals, never negative. Output is always a string (`"28.34"`), so clients don't parse money into floats.
- Percentages are stored as basis points (15% = 1500), allowing up to 2 decimals (12.5%). Percent must be above 0 and at most 100. A fixed amount must be above 0.
- Single currency (USD). The brief only uses dollars.

### Other gaps I decided
- **Timezone: UTC.** The brief gives dates without times. I picked UTC because it's unambiguous and the same for every server. In production this would be the merchant's timezone (see section 4).
- **Coupons can't be created with an expiry date in the past** (today is allowed). It's almost certainly a typo.
- **Usage limit is required** (the brief lists it as a coupon property) and must be a whole number ≥ 1. I didn't add "unlimited". It's easy to add as `null` later.
- **Minimum order is optional** (the examples show "none"). It is stored as 0.
- **A $0.00 cart is accepted.** The discount is $0 and a redemption is still used. That is debatable; see section 4 (quote vs. redeem).
- **Errors are machine-readable codes** with HTTP statuses (400/404/409/422). The page shows them as-is.
- **Frontend:** one plain HTML file served by the same server. No framework or build step, since there are no design expectations and fewer moving parts means fewer ways to fail on start. Results are written with `textContent`, so a code can't inject HTML.

## 3. What I didn't build
- **Authentication on create.** Anyone can create coupons. In ThriveCart this would sit behind the merchant's session. It's out of scope and would add setup steps for reviewers.
- **Separate quote and redeem steps.** The brief defines one "apply" operation that enforces the usage limit, so apply uses up a redemption. Section 4 explains why I'd split it.
- **Edit, delete or deactivate coupons.** Not among the three operations asked for.
- **Stacking several coupons, per-customer limits, product or category restrictions, maximum discount caps.** None is in the brief, and each changes the data model, so I'd rather discuss them than guess.
- **Rate limiting.** It matters in production (people guess codes), but it's infrastructure, not coupon logic. It would usually live at the gateway.
- **Browser (end-to-end) tests for the page.** I checked the page manually. The logic it shows is covered by the API tests.

## 4. Production
What I'd change if this served real ThriveCart checkouts:
- **Quote vs. redeem.** Showing the discount in the cart shouldn't use up a coupon. Abandoned carts and page refreshes would burn uses. I'd add `quote` (no side effects) and `redeem`, tied to an `orderId` with an idempotency key, so a retried payment never counts twice. Possibly also a short reservation that expires if the payment fails.
- **Postgres** with the same atomic `UPDATE ... WHERE used_count < usage_limit`, plus a `redemptions` table (coupon, order, customer, amount, time) for auditing, refunds (giving a use back) and per-customer limits.
- **Merchant timezone** for expiry, and probably `expiresAt` as a full timestamp.
- **Multi-currency:** store a currency per coupon and use each currency's minor units (JPY has none).
- **Rate limiting and abuse protection** on apply (code guessing), and auth and multi-tenancy on create (coupon codes unique per merchant, not globally).
- **Hot coupons:** a viral code at hundreds of thousands of checkouts means one heavily contended row. Options are sharded counters or pre-allocated batches of uses. I'd measure before choosing.
- **Observability:** metrics on rejections by reason, structured logs, alerts when a coupon nears its limit.

## 5. AI usage
I used an AI assistant (Claude) to <!-- TODO: describe honestly, e.g. "plan the design, generate a first draft of the code and tests, and review my own changes" -->. I reviewed every line and can explain each decision above.

Places where the AI's output was wrong or not good enough:
1. **Test names showed `undefined`.** The worked-example test used `$$cart` in its name template, which printed "on undefined" instead of the cart total. A failing test would have been hard to identify. Fixed in <!-- TODO: commit link -->.
2. **Type error in the error handler.** It read `error.message` on a value TypeScript types as `unknown`. Tests passed, but `npm run typecheck` failed. Fixed in <!-- TODO: commit link -->.
<!-- TODO: add any further real cases from your own work. Only list things that actually happened. -->
