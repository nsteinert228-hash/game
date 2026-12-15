# Daily Pick

One card a day: one player, one stat, a six-stop slider of overs. Built from *Daily Pick: Web App Spec (v1)*.

Next.js (App Router) · Prisma/Postgres · Auth.js (email magic link + Google) · Tailwind · Zod · Vitest · Playwright.

## Run it locally

Requires Node 22+ and Postgres 16.

```bash
npm install
```

```bash
cp .env.example .env   # then set AUTH_SECRET (e.g. `openssl rand -base64 32`)
```

```bash
npm run db:migrate
```

```bash
npm run fixtures:generate -- --start today --days 3 --out fixtures/dev
```

```bash
ADMIN_EMAIL=you@example.com npm run db:seed
```

```bash
npm run dev
```

With `EMAIL_TRANSPORT=console`, sign-in links are printed in the server log. With `DATA_PROVIDER=fixture`, every feed call is served from synthetic fixtures (fictional teams and players), so no API key is needed. The seeded admin account gets the admin console at `/admin`.

The pipeline jobs run via `/api/cron/<job>` with `Authorization: Bearer $CRON_SECRET` (or from **Run now** in the admin console):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/cron/generate-card
```

## Where things live

| Path | What |
| --- | --- |
| `config/game.ts` | Stops, targets, streak rules, game-day boundary. All game tuning. |
| `config/pipeline.ts` | Selection weights, validation thresholds, schedules, alert timings. |
| `lib/scoring.ts`, `lib/lines.ts`, `lib/gameday.ts` | Pure scoring, line building (de-vig, interpolation, Poisson/normal fallback), time maths. |
| `lib/pipeline/` | generate, monitor, settle, reminders, job runner (locks, pause flags, alerts). |
| `lib/providers/` | Provider interfaces, balldontlie adapters, fixture provider, recorder, health tracking. |
| `lib/settlement.ts`, `lib/recompute.ts` | Idempotent settlement; full-history recompute used by re-settles and the script. |
| `app/` | Pages and API routes (`/api/...`, spec section 8). |
| `prisma/` | Schema and migrations (includes a partial unique index: one live card per day; append-only audit/revision tables). |

## Tests and scripts

```bash
npm test                 # unit + pipeline + integration (needs a dailypick_test database)
```

```bash
npm run build && npm run test:e2e   # Playwright; uses a dailypick_e2e database
```

- `npm run simulate`: 20k players × 180 days of strategy simulation. Fails if any strategy beats always-1x by more than 10%.
- `npm run backtest`: generates and settles a card for each fixture day in `fixtures/backtest` and reports hit rate by stop.
- `npm run recompute-user -- <userId> | --all | --check`: rebuilds scores from pick history. `--check` only reports differences.

Results at the time of writing:
- Simulation: always-1x 10,279; always-5x 9,116; always-0.5x 8,548. The best strategy (build to tier 2 at 1x, then hold at 0.5x) is +3.2%.
- Backtest on 40 synthetic days: 38 cards (2 days have no games). Hit rates: 0.5x 87%, 1x 45%, 2x 16%, 3x 16%, 4x 6%, 5x 9%. That sample is small and synthetic; recalibrate on recorded real data.

Set `PW_CHROMIUM_PATH` to use an already-installed Chromium for the E2E suite.

## Deploying (needs your accounts)

1. **Postgres**: a managed instance (Neon, Supabase, RDS…). Set `DATABASE_URL` and run `npm run db:migrate` on deploy.
2. **Vercel**: import the repo and set the env vars from `.env.example`. `vercel.json` schedules the cron jobs, and Vercel sends `CRON_SECRET` automatically. Locking runs every minute, which needs a paid Vercel plan; elsewhere, call `/api/cron/*` from any scheduler.
3. **Auth**: set `AUTH_SECRET`. For Google sign-in, create an OAuth client with redirect `https://<domain>/api/auth/callback/google` and set `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`.
4. **Email**: set `SMTP_URL`, `EMAIL_FROM` and `EMAIL_TRANSPORT=smtp`.
5. **Data**: set `DATA_PROVIDER=balldontlie` and `BALLDONTLIE_API_KEY`. Props and odds need the GOAT tier for each league you use. Read `docs/balldontlie-checks.md` first.
6. **Alerts**: set `ALERT_EMAILS` and/or `ALERT_WEBHOOK_URL` (Slack-compatible). Admin users also receive alert emails.
7. Never set `ENABLE_DEV_OUTBOX` or `DISABLE_RATE_LIMITS` in production.

## Open questions (not decided in code)

Spec section 15 says to ask rather than guess on these, so they are placeholders and are marked as such in config:

- Product name and domain. "Daily Pick" is used throughout.
- Season boundaries. `SEASON_START_MM_DD` is a calendar-year placeholder.
- Selection weights. All weights are 1; rotation penalties are 0.5.
- Missed-day cost. `MISSED_DAY_RESETS_STREAK` is false, so a missed day changes nothing, as the spec's scoring rules state.
- Minimum age and allowed regions. `lib/eligibility.ts` lets everyone in; onboarding still collects date of birth and region and requires the 18+ checkbox.
- The balldontlie questions in `docs/balldontlie-checks.md`.

Not built (out of scope or optional): payments and prizes, native apps, multiple cards per day, unders, live in-game stats, chat, and web push (email notifications only).
