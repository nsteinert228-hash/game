/**
 * Wraps real providers and records every call in FixtureProvider format, so
 * live feeds can be replayed later in tests and the backtest.
 *   RECORD_FIXTURES_DIR=fixtures/recorded DATA_PROVIDER=balldontlie ...
 */
import fs from "node:fs";
import path from "node:path";
import type { FixtureFile, ProviderMethod, RecordedCall } from "./fixture";
import type { OddsProvider, StatsProvider } from "./types";
import { gameDayFor } from "@/lib/gameday";

export function recordCalls<T extends OddsProvider | StatsProvider>(inner: T, dir: string, now: () => Date = () => new Date()): T {
  return new Proxy(inner, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function" || prop === "constructor") return value;
      return async (...args: unknown[]) => {
        const at = now();
        let call: RecordedCall;
        try {
          const result = await value.apply(target, args);
          call = { method: prop as ProviderMethod, args, result, at: at.toISOString() };
          append(dir, at, call, target.name);
          return result;
        } catch (err) {
          call = { method: prop as ProviderMethod, args, result: null, at: at.toISOString(), error: String(err) };
          append(dir, at, call, target.name);
          throw err;
        }
      };
    },
  });
}

function append(dir: string, at: Date, call: RecordedCall, source: string): void {
  fs.mkdirSync(dir, { recursive: true });
  const gameDay = gameDayFor(at);
  const file = path.join(dir, `${gameDay}.json`);
  const data: FixtureFile = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : { gameDay, recordedWith: source, calls: [] };
  data.calls.push(call);
  fs.writeFileSync(file, JSON.stringify(data));
}
