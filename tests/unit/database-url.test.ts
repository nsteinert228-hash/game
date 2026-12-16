import { expect, it } from "vitest";
import { transactionPoolUrl } from "@/lib/database-url";

const host = "aws-0-us-west-2.pooler.supabase.com";

it("uses transaction pooling while preserving credentials, TLS and database", () => {
  const raw = `postgresql://user.project:p%40ss%2Ffoo@${host}:5432/test?sslmode=require`;
  const url = new URL(transactionPoolUrl(raw)!);
  expect(url.host).toBe(host + ":6543");
  expect(url.username).toBe("user.project");
  expect(url.password).toBe("p%40ss%2Ffoo");
  expect(url.pathname).toBe("/test");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    sslmode: "require", pgbouncer: "true", connection_limit: "1",
  });
});

it("respects explicit limits and remains stable on an existing transaction URL", () => {
  const raw = `postgres://${host}:6543/test?connection_limit=2&pgbouncer=true`;
  expect(transactionPoolUrl(raw)).toBe(raw);
});

it("leaves other hosts, nonstandard ports and missing configuration to Prisma", () => {
  for (const raw of [undefined, "postgres://localhost:5432/test", "postgres://db.project.supabase.co/test",
    `postgres://${host}:9999/test`, `postgres://${host}.example.org:5432/test`]) {
    expect(transactionPoolUrl(raw)).toBeUndefined();
  }
});
