import type { Db } from "@/lib/db";
import { Prisma } from "@prisma/client";

export const SYSTEM_ACTOR = "system";

export interface AuditInput {
  actorId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

const toJson = (v: unknown) =>
  v === undefined || v === null ? Prisma.JsonNull : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue);

/** Append an audit entry. The table is append-only (enforced by a trigger). */
export async function writeAudit(db: Db, entry: AuditInput): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: toJson(entry.before),
      after: toJson(entry.after),
    },
  });
}
