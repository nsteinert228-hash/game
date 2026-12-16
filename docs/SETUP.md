# Going live: step-by-step setup

This takes about an hour, most of it waiting on DNS and account sign-ups. Steps 1–6 create accounts and collect values; step 7 deploys.

**Status:** this has all been done once. Ball Up Top is live at https://www.balluptop.run, deploying from `main`. The guide is kept for reference and for rebuilding the setup. The Vercel project is still named `daily-pick` (the app's first name); renaming it is optional and changes its `*.vercel.app` address. Steps marked **You:** need a person. **Never commit secret values to the repo.**

Prices are from the time of writing; check the current ones.

| Service | Used for | Cost |
| --- | --- | --- |
| balldontlie (GOAT, NBA) | Schedules, odds, player props, final stats | ~$40/month per league |
| Vercel Pro | Hosting and the scheduled jobs | $20/month |
| Supabase | Postgres | Free tier is enough to start |
| Resend (or any SMTP provider) | Sign-in links, reminders, alerts | Free tier: 3,000 emails/month, 100/day |
| A domain | Site address and sending email | ~$10–20/year |

---

## 1. Domain

You need a domain before email will work, because email providers only send from a domain you've verified.

1. Buy one, from Vercel (Domains → Buy) or any registrar.
2. Decide the site address, e.g. `https://balluptop.example`. This becomes **`APP_URL`** (no trailing slash).

## 2. Database (Supabase)

The project is in `us-west-2`, so the app's functions run in Vercel's `pdx1` region (Portland), next to it (set in `vercel.json`).

**You:** in the Supabase dashboard, click **Connect** at the top of the project, choose **Session pooler**, and copy the URI. Put your database password in it (Project Settings → Database → Reset password if you don't have it), and add `?sslmode=require&connection_limit=1` to the end. This is **`DATABASE_URL`**:

`postgresql://postgres.vxyyqhyhdkgqzpyvxlld:YOUR_PASSWORD@aws-0-us-west-2.pooler.supabase.com:5432/postgres?sslmode=require&connection_limit=1`

(Copy the host from the dashboard rather than this example; it may be `aws-1-…`.) Use the session pooler, not the direct connection: the direct host is IPv6-only and Vercel can't reach it. Keep this session URL for Prisma migrations. On Vercel, the app and cron jobs automatically use the same shared Supabase pooler on port 6543 with `pgbouncer=true` for transaction pooling. This lets idle function instances release database connections. No separate runtime secret is needed. Local development and other database hosts use the configured URL unchanged.

The app only talks to the database through Prisma, never through Supabase's Data API. A migration turns on row-level security for every table and revokes the `anon` and `authenticated` roles, so the public API key can't read anything.

## 3. Email (Resend)

1. Sign up at resend.com, then **Domains → Add domain**. Add the DNS records it shows at your registrar and wait for "Verified".
2. **API Keys → Create** (permission: sending access). Copy the key, which starts with `re_`.
3. Your values:
   - `SMTP_URL` = `smtps://resend:re_YOUR_KEY@smtp.resend.com:465`
   - `EMAIL_FROM` = `Ball Up Top <noreply@your-domain>`
   - `EMAIL_TRANSPORT` = `smtp`

Mind the 100/day limit on the free tier. Sign-in links and alerts are small, but reminder and result emails (which players opt into) count too. Upgrade once you have more than a few dozen active players.

## 4. balldontlie

1. Sign up at balldontlie.io and subscribe to **GOAT for NBA**. Player props and betting odds are only on GOAT. To add the NFL later, subscribe to GOAT for NFL and add `"nfl"` to `US_SPORTS` in `config/pipeline.ts`.
2. Copy your API key. This is **`BALLDONTLIE_API_KEY`**. Set **`DATA_PROVIDER`** = `balldontlie`.

Nothing has been tested against the live API yet (see `docs/balldontlie-checks.md`). Do step 10 in your first week.

## 5. Google sign-in (optional)

Email links and passwords work without this. To add "Continue with Google":

1. Go to console.cloud.google.com and create a project.
2. **APIs & Services → OAuth consent screen**: choose External, fill in the app name and support email, and add your domain. Publish the app; while it's in "Testing", only listed test users can sign in.
3. **Credentials → Create credentials → OAuth client ID** → Web application.
   - Authorized JavaScript origin: your `APP_URL`
   - Authorized redirect URI: `APP_URL/api/auth/callback/google`, e.g. `https://balluptop.example/api/auth/callback/google`
4. Copy the client ID and secret: **`AUTH_GOOGLE_ID`** and **`AUTH_GOOGLE_SECRET`**.

The Google button only appears when both are set.

## 6. Secrets and alerts

Generate three random secrets. Run this once for each and keep the outputs:

```bash
openssl rand -base64 32
```

- **`AUTH_SECRET`**: signs sessions. If it changes, everyone is signed out.
- **`CRON_SECRET`**: protects the job endpoints. Vercel sends it to them automatically.
- **`IP_HASH_SALT`**: picks store a salted hash of the IP address, never the address itself.

Alerts (a card can't be built, a provider is down, a settlement is held) go to:

- **`ALERT_EMAILS`**: comma-separated addresses. Admin accounts also get them.
- **`ALERT_WEBHOOK_URL`** (optional): a Slack incoming-webhook URL (api.slack.com/apps → Incoming Webhooks).

## 7. Deploy on Vercel

1. **You: let Vercel see the repo.** At github.com/settings/installations, configure the **Vercel** app and give it access to `nsteinert228-hash/game` (or install it if it isn't there). Then in Vercel, **daily-pick → Settings → Git → Connect Git Repository** → `nsteinert228-hash/game`. Production branch: `main`.
2. **You: add the remaining variables** under **daily-pick → Settings → Environment Variables**, for **Production** only (previews would otherwise write to the production database). Mark secrets as Sensitive. The full list:

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | Session pooler URL from step 2 (**you**) |
   | `APP_URL` | Set. Change it to `https://your-domain` once the domain is attached |
   | `AUTH_SECRET`, `CRON_SECRET`, `IP_HASH_SALT` | Set (generated) |
   | `SMTP_URL`, `EMAIL_FROM` | From step 3 (**you**). `EMAIL_TRANSPORT` is set |
   | `BALLDONTLIE_API_KEY` | From step 4 (**you**). `DATA_PROVIDER` is set |
   | `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | From step 5, if used |
   | `ALERT_EMAILS`, `ALERT_WEBHOOK_URL` | From step 6 |

   **Do not set** `ENABLE_DEV_OUTBOX`, `DISABLE_RATE_LIMITS`, `FIXTURE_DIR` or `RECORD_FIXTURES_DIR` in production.
3. **You: merge into `main`.** That triggers a production deploy. Its build runs `prisma migrate deploy` first (only for production builds), which creates the tables in Supabase. Later migrations apply the same way on each production deploy.
4. **Settings → Domains**: add your domain and follow the DNS instructions, then update `APP_URL` and redeploy.
5. **Settings → Cron Jobs**: you should see six jobs from `vercel.json` (lock every minute, generate every 30 minutes, monitor and settle every 10, reminders every 15, and a daily leaderboard rebuild).

## 8. Database migrations

Nothing to do: production builds run `prisma migrate deploy`. If a build fails at that step, the old deployment stays live; check the build log.

Don't run `npm run db:seed` against production. It's for local development only.

## 9. First sign-in and admin

1. Open your site, sign in with your email and finish the profile.
2. Make your account an admin: ask me (I can run it through the Supabase connection), or from your computer:

```bash
DATABASE_URL="<session pooler URL>" npm run make-admin -- you@your-domain
```

3. Reload. **Profile → Admin** opens the admin console.
4. On **Pipeline**:
   - The jobs table should fill in as the scheduled jobs run.
   - Before 6:00 ET, `generate-card` reports "too early". After that, it builds the day's card from that day's NBA games.
   - **Run now** on `generate-card` triggers it immediately.
   - **Providers** shows whether balldontlie calls are succeeding.
5. If no card can be built (no games, or no props posted yet), you get an alert at 11:00 ET. Make one by hand under **New card** if you like.

From here the day runs itself:
- The card is published in the morning.
- It locks at game start.
- It settles about an hour after the final whistle, once two stat fetches agree.
- Leaderboards update after each settlement.

You only step in when an alert arrives.

## 10. First week: record real data (from your computer)

Recording must run on your computer: Vercel can't save files. This captures real balldontlie responses so the adapter code marked `UNVERIFIED` can be checked and the lines recalibrated.

1. Create `.env.local`. It isn't committed and overrides `.env`:

   ```
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/balluptop
   DATA_PROVIDER=balldontlie
   BALLDONTLIE_API_KEY=your key
   RECORD_FIXTURES_DIR=fixtures/recorded
   CRON_SECRET=local-secret
   EMAIL_TRANSPORT=console
   ```

   This uses a local Postgres, **not** production.

2. Start the app with `npm run dev`. On a few game days, trigger the jobs: once in the morning, then again after the games end.

```bash
curl -H "x-cron-secret: local-secret" localhost:3000/api/cron/generate-card
```

```bash
curl -H "x-cron-secret: local-secret" localhost:3000/api/cron/settle-cards
```

3. Responses are saved as `fixtures/recorded/<date>.json`. Commit them, or send them to me. I'll check the unverified field names against them and rerun the backtest on real lines.

Meanwhile, the admin **Report** page shows, as cards settle, how often each stop actually hits compared with its target.

## 11. Off-season

With only the NBA, there are no cards from about mid-June to late October, and on the few days without NBA games (such as All-Star break).

On days with no games, players see "No card today". To stop the daily no-card alert over the summer, use **Pause all** on the admin Pipeline page. **Resume all** when the season returns.

## Checklist

- [x] Domain bought (`balluptop.run`); `APP_URL` is `https://www.balluptop.run`
- [x] Supabase project (us-west-2); session pooler `DATABASE_URL` in Vercel
- [x] Resend domain verified; `SMTP_URL` and `EMAIL_FROM` set
- [x] balldontlie GOAT for NBA; API key set
- [ ] (Optional) Google OAuth client with the redirect URI
- [x] `AUTH_SECRET`, `CRON_SECRET`, `IP_HASH_SALT` generated and set
- [ ] (Optional) Alert addresses
- [x] Vercel Pro; project created and connected to the repo; deploys from `main`
- [x] Signed in; admin account made; admin Pipeline page shows jobs running
- [x] First card published
- [ ] A card settled without intervention
