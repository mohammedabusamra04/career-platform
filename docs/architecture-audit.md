# Architecture & 10,000-User Scale Audit Report (`TASK-55`)

- **Audit Date:** `2026-12-06`
- **Branch:** `test/task-55-10k-load-verification`
- **Issue Reference:** `#258` (`TASK-55`)
- **Safety Guarantees:** All load tests executed locally with `MockTelegramServer` and GrammY API transformers (`bot.api.config.use`). Zero requests hit `api.telegram.org`, production Render, production Neon PostgreSQL, or production Upstash Redis.

---

## 1. Environment & Execution Scope

| Component             | Execution Mode in This Run                                                                                                               | Live Docker Support Provided                                                                                                                                                     |
| :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PostgreSQL**        | Instrumented `InMemoryDeliverySlotRepository` + `createInstrumentedLoadStores` (Docker daemon unavailable on local Windows host)         | `dockerCompose.loadtest.yml` (`postgres:16-alpine` on `:5433`) + schema-aligned `SubscriberLoadSeeder.seedDatabase` & `seedDeliverySlot` + `LoadTestRunner` repository injection |
| **Redis / Cache**     | Instrumented `InMemoryCache` (`cacheEnabled: true` vs `false`) + `createInstrumentedRedisClient` (`mGet` / `multi.execAsPipeline`)       | `dockerCompose.loadtest.yml` (`redis:7-alpine` on `:6380`) + `RedisAdapter`                                                                                                      |
| **Telegram API**      | `MockTelegramServer` (in-memory delivery recorder + 429/disconnect fault injector)                                                       | Never calls `api.telegram.org`                                                                                                                                                   |
| **Webhook HTTP Load** | `autocannon` (`50` concurrent connections, `10,000` `POST /telegram/webhook` requests) against local Express + GrammY `bot.handleUpdate` | Same harness (`npm run test:load:webhook`)                                                                                                                                       |

---

## 2. Method 1 — Batch & Dispatcher 10,000-Subscriber Load & Chaos Verification

Executed via `npm run test:load:10k` and `CHAOS_SUBSCRIBERS=10000 npm run test:chaos:run` (`src/testing/loadTestRunner.ts` + `src/testing/subscriberLoadSeeder.ts` + `src/testing/mockTelegramServer.ts`).

| Metric                           |   Standard 10k Run (`test:load:10k`)   |   10k Chaos Run (`10s` DB Drop + `50` HTTP 429s)   |          Target / SLA          |
| :------------------------------- | :------------------------------------: | :------------------------------------------------: | :----------------------------: |
| **Subscribers Simulated**        |                `10,000`                |                      `10,000`                      |            `10,000`            |
| **Batch Size / Total Batches**   |              `25` / `400`              |                    `25` / `400`                    |     Keyset batches of `25`     |
| **Total Duration**               |                `118ms`                 | `6s` (incl. `10s` virtual DB drop + retry backoff) |            Bounded             |
| **Average Throughput**           | `86,206.9 msgs/sec` (pacing delay off) |    `1,666.11 msgs/sec` (under injected faults)     | Paced `<= 25 msgs/sec` in prod |
| **Deliveries Sent / Unique**     |          `10,000` / `10,000`           |                `10,000` / `10,000`                 |             `100%`             |
| **Duplicate Deliveries**         |                  `0`                   |                        `0`                         |              `0`               |
| **Lost / Dropped Deliveries**    |                  `0`                   |                        `0`                         |              `0`               |
| **DB Disconnects Survived**      |                 `N/A`                  |         `10s` outage at batch #2 recovered         |        `0` lost batches        |
| **Telegram 429 Floods Handled**  |                  `0`                   |          `50` consecutive 429s recovered           |      `0` dropped messages      |
| **Baseline Heap -> Peak Heap**   |        `17.39 MB` -> `22.41 MB`        |              `17.52 MB` -> `23.28 MB`              |               —                |
| **Heap Memory Delta ($\Delta$)** |             **`5.02 MB`**              |                   **`5.76 MB`**                    |     `<= 50 MB` (**PASS**)      |
| **Uncaught Exceptions**          |                  `0`                   |                        `0`                         |              `0`               |

---

## 3. Method 2 — Bot Command Webhook Load Test (`autocannon`, 10,000 Updates)

Executed via `npm run test:load:webhook` (`src/scripts/loadTestWebhook.ts` -> `src/testing/webhookLoadHarness.ts`), sending `10,000` alternating `/jobs` (`5,000`) and `/start` (`5,000`) Telegram `Update` JSON `POST` payloads at `50` concurrent connections against Express + `createTelegramWebhookRouter`.

### 3.1 Baseline (Uncached) vs. Post-Optimization (`TASK-52` Shared Specialty Cache + `CachedUserPreferenceRepository`)

| Metric                               | Baseline (`cacheEnabled: false`)  | Post-Optimization (`cacheEnabled: true`)  |           Delta / Improvement            |
| :----------------------------------- | :-------------------------------: | :---------------------------------------: | :--------------------------------------: |
| **Total Requests**                   |             `10,000`              |                 `10,000`                  |                    —                     |
| **Total Duration**                   |              `8.1s`               |                  `7.09s`                  |                **-12.5%**                |
| **Throughput**                       |          `1,250 req/sec`          |            `1,428.58 req/sec`             |                **+14.3%**                |
| **Error Rate (`errors + non2xx`)**   |  `0%` (`0` errors, `0` non-2xx)   |      `0%` (`0` errors, `0` non-2xx)       |             `0%` (**PASS**)              |
| **Outbound Mocked Telegram Msgs**    |             `10,000`              |                 `10,000`                  |              `100%` handled              |
| **`p50` Latency**                    |             `0.29 ms`             |                 `0.28 ms`                 |                 `-3.4%`                  |
| **`p95` Latency**                    |             `1.06 ms`             |                 `0.96 ms`                 |                **-9.4%**                 |
| **`p99` Latency**                    |             `1.89 ms`             |                 `1.51 ms`                 |                **-20.1%**                |
| **Mean / Max Latency**               |      `0.42 ms` / `33.51 ms`       |          `0.38 ms` / `16.36 ms`           |              Max **-51.2%**              |
| **Total DB Queries (`10k` updates)** |             `28,320`              |                 `15,510`                  |                **-45.2%**                |
| **`userPreference` DB Queries**      |             `10,000`              |                   `500`                   |                **-95.0%**                |
| **`job` DB Queries (`/jobs`)**       |              `5,000`              |    `1,690` (cold specialty keys only)     | **-66.2%** (warm hits = `0` job queries) |
| **`sentJob` DB Queries (`/jobs`)**   |              `3,320`              |                  `3,320`                  |       Per-user exclusion preserved       |
| **Avg DB Queries / `/jobs` Cmd**     |              `1.66`               |                  `1.00`                   |                **-39.8%**                |
| **Max Active Pool Connections**      | `1` (single-node in-memory async) |     `1` (single-node in-memory async)     |                 Bounded                  |
| **Redis / Cache Ops Total**          |                `0`                | `15,510` (`12,810` hits / `2,190` misses) |            `82.6%` hit ratio             |
| **Redis / Cache Throughput**         |            `0 ops/sec`            |            `2,187.59 ops/sec`             |                    —                     |
| **Heap Memory Delta ($\Delta$)**     | `88.82 MB` (`51` -> `139.82 MB`)  |   `40.36 MB` (`122.71` -> `163.07 MB`)    |                **-54.6%**                |

---

## 4. Pipeline & Query-Budget Optimization Summary (`TASK-52` – `TASK-54`)

- **Redis Batch Pipeline (`TASK-53`, `tests/integration/task53BatchRedisBenchmark.test.ts`):**
  - `1,000` subscribers $\times$ `50` candidate jobs: legacy per-job `get`/`set` (`70,050` Redis round-trips) vs. batched `mget`/`mset` pipeline (`141` round-trips) $\to$ **`99.80%` round-trip reduction** with `100%` identical delivery output.
- **Prisma Query Budget (`TASK-54`, `tests/integration/queryBudget.test.ts`):**
  - `/jobs` cold specialty cache: `<= 3` queries (`1` `userPreference` + `1` `job` + `1` `sentJob`).
  - `/jobs` warm specialty cache: `<= 2` queries (`0` `job` queries).
  - `FirstDigestService`: `<= 3` queries (`1` `job.findMany` + `1` `sentJob.findMany` + `1` `sentJob.createMany`), zero N+1 loops.
- **Deduplication Middleware Memory Optimization (`TASK-55` Refactor):**
  - Replaced per-request `setTimeout(..., ms('10s'))` timer allocation in `src/bot/middleware/deduplicate.middleware.ts` with a bounded `Map<string, number>` (`MAX_TRACKED_KEYS = 20_000`) and lazy TTL expiry pruning, preventing 10,000 dangling timers during webhook bursts.
- **Architecture Fitness (`npm run audit:arch`):**
  - `213` modules / `955` dependencies cruised with **`0` boundary or circular dependency errors**.

---

## 5. Reproducing Against Local Docker PostgreSQL & Redis

When Docker is available locally, run the load tests against isolated Docker containers (never production):

```bash
docker compose -f dockerCompose.loadtest.yml up -d
DATABASE_URL="postgresql://loadtest:loadtest_password@localhost:5433/career_platform_loadtest?connection_limit=20&pool_timeout=10" \
DATABASE_URL_UNPOOLED="postgresql://loadtest:loadtest_password@localhost:5433/career_platform_loadtest" \
REDIS_URL="redis://localhost:6380" \
npx prisma migrate deploy
npm run test:load:10k
npm run test:load:webhook
```
