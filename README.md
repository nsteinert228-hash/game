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
- `npm run make-admin -- you@example.com`: gives an existing account the admin role.

Results at the time of writing:
- Simulation, mean points per 30-card season with monthly streak resets: always-1x 1,693; always-5x 1,518; always-0.5x 1,404. The best strategy (build to tier 2 at 1x, then hold at 0.5x) is +2.5%. Riskier stops have the higher 99th percentile (always-5x 2,417 vs always-1x 2,233), so they're how you top a busy month.
- Backtest on 40 synthetic days with only NFL and NBA enabled: 29 cards (15 NBA, 14 NFL). All 11 days without a card fall before the NBA season starts, on days with no NFL game. 40% of stops were modelled. Hit rates: 0.5x 70%, 1x 41%, 2x 22%, 3x 16%, 4x 6%, 5x 11%. That sample is small and synthetic; recalibrate on recorded real data.

Set `PW_CHROMIUM_PATH` to use an already-installed Chromium for the E2E suite.

## Deploying

Follow **[docs/SETUP.md](docs/SETUP.md)**, a step-by-step guide covering domain, database, email, balldontlie, Google sign-in, Vercel, first admin, recording real data, and the off-season.

## Decisions

- Name: **Daily Pick**.
- Seasons are **calendar months**, and each is its own competition. On the 1st (Eastern game days), everyone's streak, points and parking-rule count start from zero. The only leaderboard is the current month; past months stay viewable as final standings. There are no weekly or all-time boards.
- Missed days are free: skipping a day never costs a streak (`MISSED_DAY_RESETS_STREAK: false`).
- Leagues: **NBA only** in production (the only GOAT subscription). NFL support is built and tested; enable it with `"nfl"` in `US_SPORTS`. Add `"nhl"`, `"mlb"` or soccer leagues in `config/pipeline.ts` after subscribing.

### Calendar gaps with NFL + NBA only

The NBA runs from late October to mid-June; the NFL from early September to early February, with games mainly on Thursday, Sunday and Monday. In practice:

- From about mid-June to early September, there are no games and **no card**.
- From September to late October, cards appear on NFL days only.

On those days the app shows "No card today", and the 11:00 ET no-card alert fires. Mute it by pausing automation for the off-season in the admin console.

## Still open

Spec section 15 says to ask rather than guess on these, so they are placeholders:

- Domain.
- Selection weights. All weights are 1; rotation penalties are 0.5.
- Minimum age and allowed regions. `lib/eligibility.ts` lets everyone in; onboarding still collects date of birth and region and requires the 18+ checkbox.
- The balldontlie questions in `docs/balldontlie-checks.md`.

Not built (out of scope or optional): payments and prizes, native apps, multiple cards per day, unders, live in-game stats, chat, and web push (email notifications only).
