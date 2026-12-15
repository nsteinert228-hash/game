# Ball Up Top

One card a day: one player, one stat, a six-stop slider of overs. Live at https://www.balluptop.run.

Next.js (App Router), Prisma/Postgres, Auth.js (email link, optional password, Google), Tailwind, Zod, Vitest, Playwright.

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
| `lib/password.ts`, `lib/password-auth.ts`, `app/signin/` | Password hashing and rules (scrypt), password sign-in and changes on the same database sessions as the email link, and the sign-in form. |
| `lib/logo.ts`, `public/logo*.svg`, `public/wordmark.svg` | The logo (the "b" with the ball up top) and wordmark as vector outlines. |

## Tests and scripts

```bash
npm test                 # unit + pipeline + integration (needs a balluptop_test database)
```

```bash
npm run build && npm run test:e2e   # Playwright; uses a balluptop_e2e database
```

- `npm run simulate`: 20k players × 180 days of strategy simulation. Fails if any strategy beats always taking the 100 stop by more than 10%.
- `npm run backtest`: generates and settles a card for each fixture day in `fixtures/backtest` and reports hit rate by stop.
- `npm run recompute-user -- <userId> | --all | --check`: rebuilds scores from pick history. `--check` only reports differences.
- `npm run make-admin -- you@example.com`: gives an existing account the admin role.

Results at the time of writing:
- Simulation (rules 2026.3, 20,000 users × 180 days per strategy, seed 1). Mean points per 30-card season were 1,693 at 100 and 1,666 at 500. Building to tier 2 at 500 and switching to 100 had the highest mean among the tested strategies (+4.2%). These are independent draws at target probabilities.
- NBA cards can show up to 20 prior appearances in the previous 120 days. Locked cards poll for provisional stats every 30 seconds while visible. Live readings never award points. Missing NBA records or zero minutes require confirmation before voiding.
- Backtest on 40 synthetic days with only NFL and NBA enabled: 29 cards (15 NBA, 14 NFL). All 11 days without a card fall before the NBA season starts, on days with no NFL game. 40% of stops were modelled. Hit rates by stop: 50: 70%, 100: 41%, 200: 22%, 300: 16%, 400: 6%, 500: 11%. That sample is small and synthetic; recalibrate on recorded real data.

Set `PW_CHROMIUM_PATH` to use an already-installed Chromium for the E2E suite. `E2E_SHOTS=<dir>` saves a screenshot of every screen (`E2E_COLOR_SCHEME=dark` for the dark theme).

## Deploying

Follow **[docs/SETUP.md](docs/SETUP.md)**, a step-by-step guide covering domain, database, email, balldontlie, Google sign-in, Vercel, first admin, recording real data, and the off-season.

## Decisions

- Name: **Ball Up Top**.
- The six stops are shown as what they are worth: **50, 100, 200, 300, 400 and 500 points**. A hit scores that × your **streak tier** (1x to 5x), which is the only multiplier players see. In the code and database a stop is still a `multiplier` (0.5 to 5) of `BASE_POINTS`.
- Steps: a hit earns 1 step at 100, 2 at 200–400 and 3 at 500. Every 3 steps raise the tier for the next pick. Cards created before 2026.3 retain their original step awards. A hit at 50 scores but gives no step. A miss takes the steps back to 0. The 50 stop can be taken at most twice in a row.
- A player can **sit a card out** (and change their mind until the game starts). Sitting out, or not picking at all, changes nothing: no points, no step, and the tier stays (`MISSED_DAY_RESETS_STREAK: false`).
- **One public leaderboard.** There are no private leagues.
- Sign-in: the first sign-in is by **email link**, which proves the address. A player can then **create a password** (at the welcome step or on the profile) and sign in with email and password from then on. Changing a password needs the current one. A forgotten password is replaced by signing in with an email link ("Forgot password?") and setting a new one within 15 minutes. Changing a password signs out the player's other devices. Hashes (scrypt, salted) live in their own table; password attempts are limited to 10 per email and 40 per network every 15 minutes.
- Seasons are **calendar months**, and each is its own competition. On the 1st (Eastern game days), everyone's tier, steps, points and the count for the 50-stop rule start from zero. The only leaderboard is the current month; past months stay viewable as final standings. There are no weekly or all-time boards.
- Leagues: **NBA only** in production (the only GOAT subscription). NFL support is built and tested; enable it with `"nfl"` in `US_SPORTS`. Add `"nhl"`, `"mlb"` or soccer leagues in `config/pipeline.ts` after subscribing.

### Calendar gaps with NFL + NBA only

The NBA runs from late October to mid-June; the NFL from early September to early February, with games mainly on Thursday, Sunday and Monday. In practice:

- From about mid-June to early September, there are no games and **no card**.
- From September to late October, cards appear on NFL days only.

On those days the app shows "No card today", and the 11:00 ET no-card alert fires. Mute it by pausing automation for the off-season in the admin console.

## Still open

These are still placeholders:

- Selection weights. All weights are 1; rotation penalties are 0.5.
- Minimum age and allowed regions. `lib/eligibility.ts` lets everyone in; onboarding still collects date of birth and region and requires the 18+ checkbox.
- The balldontlie questions in `docs/balldontlie-checks.md`.

Not built (out of scope or optional): payments and prizes, native apps, multiple cards per day, unders, chat, and web push (email notifications only).
