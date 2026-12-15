/**
 * Tracks provider errors so jobs can alert when a provider has been failing
 * for longer than the configured window.
 */
import { prisma } from "@/lib/db";
import type { OddsProvider, StatsProvider } from "./types";

export function trackHealth<T extends OddsProvider | StatsProvider>(inner: T, now: () => Date = () => new Date()): T {
  return new Proxy(inner, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function" || prop === "constructor") return value;
      return async (...args: unknown[]) => {
        try {
          const result = await value.apply(target, args);
          await recordSuccess(target.name, now()).catch(() => {});
          return result;
        } catch (err) {
          await recordError(target.name, now(), String(err)).catch(() => {});
          throw err;
        }
      };
    },
  });
}

async function recordSuccess(provider: string, at: Date) {
  await prisma.providerHealth.upsert({
    where: { provider },
    create: { provider, lastSuccessAt: at },
    update: { lastSuccessAt: at, firstErrorAt: null },
  });
}

async function recordError(provider: string, at: Date, message: string) {
  const existing = await prisma.providerHealth.findUnique({ where: { provider } });
  await prisma.providerHealth.upsert({
    where: { provider },
    create: { provider, firstErrorAt: at, lastErrorAt: at, lastError: message.slice(0, 1000) },
    update: {
      firstErrorAt: existing?.firstErrorAt ?? at,
      lastErrorAt: at,
      lastError: message.slice(0, 1000),
    },
  });
}
