/**
 * Give an existing account the admin role (production-safe: changes nothing else).
 * Sign in on the site once first so the account exists.
 *   npm run make-admin -- you@example.com
 */
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Usage: npm run make-admin -- you@example.com");
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`No account for ${email}. Sign in on the site first, then run this again.`);
  await prisma.user.update({ where: { id: user.id }, data: { role: "admin" } });
  await writeAudit(prisma, { actorId: "system", action: "user.make_admin", entityType: "user", entityId: user.id, before: { role: user.role }, after: { role: "admin" } });
  console.log(`${email} is now an admin.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
