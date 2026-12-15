/**
 * Prize-eligibility hook (spec 10). Returns true for everyone in v1; prize
 * rules (minimum age, eligible regions) will be enforced here later.
 */
import type { User } from "@prisma/client";

export interface Contest {
  id: string;
}

export function isEligible(_user: Pick<User, "dateOfBirth" | "region">, _contest: Contest): boolean {
  return true;
}
