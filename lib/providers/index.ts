/**
 * Provider factory. DATA_PROVIDER=balldontlie (default in production) or
 * fixture (replays FIXTURE_DIR, default fixtures/dev then fixtures/recorded).
 * RECORD_FIXTURES_DIR records every live call for later replay.
 */
import path from "node:path";
import fs from "node:fs";
import { createBalldontlieProviders } from "./balldontlie";
import { FixtureProvider, FixtureStore } from "./fixture";
import { trackHealth } from "./health";
import { recordCalls } from "./recording";
import type { Providers } from "./types";

let cached: Providers | null = null;

export function getProviders(): Providers {
  if (cached) return cached;
  const kind = process.env.DATA_PROVIDER ?? (process.env.NODE_ENV === "production" ? "balldontlie" : "fixture");
  if (kind === "fixture") {
    const dirs = (process.env.FIXTURE_DIR ?? "fixtures/dev,fixtures/recorded")
      .split(",")
      // Fixture mode is for development and tests only; keep fixtures out of the server trace.
      .map((d) => path.resolve(/*turbopackIgnore: true*/ process.cwd(), d.trim()))
      .filter((d) => fs.existsSync(d));
    const store = new FixtureStore();
    for (const d of dirs) store.add(FixtureStore.fromDirectory(d).byKeyCalls());
    const p = new FixtureProvider({ store });
    cached = { odds: p, stats: p };
    return cached;
  }
  const bdl = createBalldontlieProviders();
  let odds = trackHealth(bdl.odds);
  let stats = trackHealth(bdl.stats);
  const rec = process.env.RECORD_FIXTURES_DIR;
  if (rec) {
    odds = recordCalls(odds, rec);
    stats = recordCalls(stats, rec);
  }
  cached = { odds, stats };
  return cached;
}

export function setProvidersForTesting(p: Providers | null): void {
  cached = p;
}
