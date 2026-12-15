# balldontlie checks (spec 6.1)

The spec asks for these to be reported back rather than worked around silently. They come from the public docs and terms. **None have been verified against the live API**: this build had no API key, and every test runs on fixtures. Places in `lib/providers/balldontlie.ts` that rely on an unverified assumption are marked `UNVERIFIED`.

| Check | Finding | Impact / what the code does |
| --- | --- | --- |
| Auth | Raw API key in the `Authorization` header. Base `https://api.balldontlie.io`, with per-league path prefixes. | Implemented. |
| Cost | About $40/league/month for GOAT. | Only NFL and NBA are enabled (`US_SPORTS` in `config/pipeline.ts`); soccer is off (`SOCCER_LEAGUES: []`). |
| Rate limits and tiers | Free 5, ALL-STAR 60, GOAT 600 requests/min, priced **per league**. Player props and betting odds need **GOAT**. NBA box scores need GOAT; stats need ALL-STAR. | Budget GOAT for every league in rotation. The client backs off on 429 and caches responses. |
| Main vs alternate lines | The docs say offers "are not classified as main or alternate lines". Markets are `over_under` and `milestone`. | The consensus main line is taken as the line whose de-vigged over is closest to 50% (per book, then median across books). `milestone` N+ is mapped to over N−0.5. |
| Line depth | Unknown until real data is available. Alternate lines may be sparse. | Missing stops are interpolated between feed lines or modelled (Poisson below a mean of 10, normal above). Each stop's source is stored and shown in the admin report. The backtest on synthetic data was 33% modelled. |
| National broadcast | No broadcast field. | That score term is 0 unless a feed supplies it. Primetime and standalone status are derived from start times. |
| NHL goalie saves | Only from `player_period_stats` (GOAT). | The adapter sums period stats. UNVERIFIED. |
| MLB odds and props | Endpoints are not documented. | Adapter paths are guesses and marked UNVERIFIED. MLB is not enabled. |
| EPL props | Documented as **live only** (in-play). | Pre-match EPL cards would rarely have props. Soccer is not enabled. |
| Participation (did the player play?) | No explicit DNP flag found for every league. | Settlement voids when the player has no stat line or zero minutes, where minutes exist. NFL participation is UNVERIFIED. |
| Recent averages for the context line | Available for NBA; not confirmed for others. | Context line is omitted when unavailable. |
| Terms of service (dated Oct 20, 2026) | Commercial display is allowed, including sportsbook-style products. You must not imply the data is official or endorsed. | No league/team logos are used, and nothing claims official data. Add an attribution line if your plan requires it. |

## To do with a real key

1. Set `DATA_PROVIDER=balldontlie`, `BALLDONTLIE_API_KEY=...` and `RECORD_FIXTURES_DIR=fixtures/recorded`, then run `generate-card` and `settle-cards` for a few days. This records real responses as replayable fixtures.
2. Check the UNVERIFIED paths and field names in `lib/providers/balldontlie.ts` against the OpenAPI specs at `https://www.balldontlie.io/openapi/{nba,nfl,nhl,mlb,epl}.yml`. These were not fetched for this build.
3. Re-run `npm run backtest` against the recorded fixtures and check the admin **Report** page as cards settle: actual hit rate per stop against target, and the modelled share by sport.
