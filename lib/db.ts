import { PrismaClient, Prisma } from "@prisma/client";
import { log } from "./log";
import { transactionPoolUrl } from "./database-url";

const datasourceUrl = process.env.VERCEL === "1" ? transactionPoolUrl(process.env.DATABASE_URL) : undefined;
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

if (process.env.VERCEL === "1" && !globalForPrisma.prisma) {
  log("info", "database_pool", { mode: datasourceUrl ? "transaction" : "configured" });
}

export const prisma: PrismaClient =
  globalForPrisma.prisma ?? new PrismaClient({
    ...(datasourceUrl ? { datasourceUrl } : {}),
    log: process.env.PRISMA_LOG ? ["query", "error"] : ["error"],
  });

// Reuse the pool across route bundles sharing the same server process.
globalForPrisma.prisma = prisma;

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;
export { Prisma };
