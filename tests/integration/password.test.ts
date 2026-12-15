import { randomUUID, scryptSync } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { needsRehash } from "@/lib/password";
import { passwordStatus, setPassword, signInWithPassword } from "@/lib/password-auth";
import { makeUser, resetDb } from "../helpers/db";

const NOW = new Date("2026-12-15T18:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

/** A session as Auth.js makes it for an email link (emailProven) or as password sign-in makes it. */
async function makeSession(userId: string, over: { emailProven?: boolean; createdAt?: Date } = {}) {
  return prisma.session.create({
    data: { sessionToken: randomUUID(), userId, expires: new Date(NOW.getTime() + 30 * 86400_000), emailProven: over.emailProven ?? true, createdAt: over.createdAt ?? minutesAgo(600) },
  });
}

beforeEach(resetDb);

describe("creating a password and signing in with it", () => {
  it("stores only a hash, and the email and password then start a session", async () => {
    const user = await makeUser({ email: "sam@example.com" });
    const session = await makeSession(user.id);
    expect(await passwordStatus(user.id, session, NOW)).toEqual({ set: false, needsCurrent: false });

    expect(await setPassword({ user, session, password: "tide-pool-42", now: NOW })).toEqual({ created: true });
    const row = await prisma.passwordCredential.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.hash).toMatch(/^scrypt\$/);
    expect(row.hash).not.toContain("tide-pool-42");
    expect(await passwordStatus(user.id, session, NOW)).toEqual({ set: true, needsCurrent: true });

    const signedIn = await signInWithPassword({ email: "  Sam@Example.com ", password: "tide-pool-42", ip: "203.0.113.5", now: NOW });
    expect(signedIn.userId).toBe(user.id);
    expect(signedIn.sessionToken).toMatch(/^[0-9a-f]{64}$/);
    const created = await prisma.session.findUniqueOrThrow({ where: { sessionToken: signedIn.sessionToken } });
    expect(created.userId).toBe(user.id);
    expect(created.emailProven).toBe(false);
    expect(Math.round((created.expires.getTime() - NOW.getTime()) / 86400_000)).toBe(60);
    const audit = await prisma.auditLog.findMany({ where: { entityId: user.id } });
    expect(audit.map((a) => a.action)).toEqual(["user.password_create"]);
  });

  it("gives the same answer for a wrong password, an unknown email and an account with no password", async () => {
    const withPassword = await makeUser({ email: "has@example.com" });
    await setPassword({ user: withPassword, session: await makeSession(withPassword.id), password: "tide-pool-42", now: NOW });
    await makeUser({ email: "none@example.com" });
    const before = await prisma.session.count();
    for (const [email, password] of [
      ["has@example.com", "tide-pool-43"],
      ["has@example.com", ""],
      ["has@example.com", "x".repeat(500)],
      ["nobody@example.com", "tide-pool-42"],
      ["none@example.com", "tide-pool-42"],
    ]) {
      await expect(signInWithPassword({ email, password, ip: "203.0.113.5", now: NOW }), `${email} / ${password.slice(0, 12)}`).rejects.toMatchObject({
        code: "unauthorized",
        message: "Wrong email or password.",
      });
    }
    expect(await prisma.session.count()).toBe(before);
  });

  it("refuses a deleted account", async () => {
    const user = await makeUser({ email: "gone@example.com" });
    await setPassword({ user, session: await makeSession(user.id), password: "tide-pool-42", now: NOW });
    await prisma.user.update({ where: { id: user.id }, data: { deletedAt: NOW } });
    await expect(signInWithPassword({ email: "gone@example.com", password: "tide-pool-42", now: NOW })).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("rejects a weak password and stores nothing", async () => {
    const user = await makeUser({ email: "sam@example.com", displayName: "sam_plays" });
    const session = await makeSession(user.id);
    for (const password of ["short1", "password123", "sam@example.com", "sam_plays"]) {
      await expect(setPassword({ user, session, password, now: NOW }), password).rejects.toMatchObject({ code: "validation_failed" });
    }
    expect(await prisma.passwordCredential.count()).toBe(0);
  });

  it("upgrades a hash made with older settings at the next sign-in", async () => {
    const user = await makeUser({ email: "old@example.com" });
    const salt = Buffer.from("0123456789abcdef");
    const old = ["scrypt", 16384, 8, 1, salt.toString("base64"), scryptSync("tide-pool-42", salt, 32, { N: 16384, r: 8, p: 1 }).toString("base64")].join("$");
    await prisma.passwordCredential.create({ data: { userId: user.id, hash: old } });
    await signInWithPassword({ email: "old@example.com", password: "tide-pool-42", now: NOW });
    const row = await prisma.passwordCredential.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.hash).not.toBe(old);
    expect(needsRehash(row.hash)).toBe(false);
    await signInWithPassword({ email: "old@example.com", password: "tide-pool-42", now: NOW });
  });
});

describe("changing a password", () => {
  it("needs the current password", async () => {
    const user = await makeUser({ email: "sam@example.com" });
    const session = await makeSession(user.id);
    await setPassword({ user, session, password: "tide-pool-42", now: NOW });

    await expect(setPassword({ user, session, password: "river-stone-77", now: NOW })).rejects.toMatchObject({ code: "forbidden", message: "Enter your current password." });
    await expect(setPassword({ user, session, password: "river-stone-77", currentPassword: "wrong-guess-1", now: NOW })).rejects.toMatchObject({
      code: "forbidden",
      message: "Your current password is wrong.",
    });
    await signInWithPassword({ email: "sam@example.com", password: "tide-pool-42", now: NOW });

    expect(await setPassword({ user, session, password: "river-stone-77", currentPassword: "tide-pool-42", now: NOW })).toEqual({ created: false });
    await expect(signInWithPassword({ email: "sam@example.com", password: "tide-pool-42", now: NOW })).rejects.toMatchObject({ code: "unauthorized" });
    await signInWithPassword({ email: "sam@example.com", password: "river-stone-77", now: NOW });
  });

  it("a forgotten password can be replaced right after an email-link sign-in, and only then", async () => {
    const user = await makeUser({ email: "sam@example.com" });
    await setPassword({ user, session: await makeSession(user.id), password: "tide-pool-42", now: NOW });

    // An email-link session from 20 minutes ago is too old.
    const stale = await makeSession(user.id, { createdAt: minutesAgo(20) });
    expect(await passwordStatus(user.id, stale, NOW)).toEqual({ set: true, needsCurrent: true });
    await expect(setPassword({ user, session: stale, password: "river-stone-77", now: NOW })).rejects.toMatchObject({ code: "forbidden" });

    // A new session that came from a password proves nothing more than the password.
    const byPassword = await makeSession(user.id, { emailProven: false, createdAt: minutesAgo(1) });
    expect(await passwordStatus(user.id, byPassword, NOW)).toEqual({ set: true, needsCurrent: true });
    await expect(setPassword({ user, session: byPassword, password: "river-stone-77", now: NOW })).rejects.toMatchObject({ code: "forbidden" });

    // A new email-link session does.
    const fresh = await makeSession(user.id, { createdAt: minutesAgo(2) });
    expect(await passwordStatus(user.id, fresh, NOW)).toEqual({ set: true, needsCurrent: false });
    expect(await setPassword({ user, session: fresh, password: "river-stone-77", now: NOW })).toEqual({ created: false });
    await signInWithPassword({ email: "sam@example.com", password: "river-stone-77", now: NOW });
  });

  it("signs out every other session of that player, and nobody else's", async () => {
    const user = await makeUser({ email: "sam@example.com" });
    const other = await makeUser({ email: "other@example.com" });
    const current = await makeSession(user.id);
    await makeSession(user.id);
    await makeSession(user.id, { emailProven: false });
    const othersSession = await makeSession(other.id);

    await setPassword({ user, session: current, password: "tide-pool-42", now: NOW });
    const left = await prisma.session.findMany({ select: { id: true } });
    expect(left.map((s) => s.id).sort()).toEqual([current.id, othersSession.id].sort());
  });
});

describe("guessing limits", () => {
  it("stops password attempts for one email after 10 in 15 minutes, right or wrong", async () => {
    const user = await makeUser({ email: "sam@example.com" });
    await setPassword({ user, session: await makeSession(user.id), password: "tide-pool-42", now: NOW });
    const other = await makeUser({ email: "other@example.com" });
    await setPassword({ user: other, session: await makeSession(other.id), password: "river-stone-77", now: NOW });

    for (let i = 0; i < 10; i++) {
      await expect(signInWithPassword({ email: "sam@example.com", password: `guess-number-${i}`, ip: `198.51.100.${i}`, now: NOW })).rejects.toMatchObject({ code: "unauthorized" });
    }
    await expect(signInWithPassword({ email: "sam@example.com", password: "tide-pool-42", ip: "198.51.100.99", now: NOW })).rejects.toMatchObject({ code: "rate_limited" });
    // Another player is not affected, and the limit lifts in the next window.
    await signInWithPassword({ email: "other@example.com", password: "river-stone-77", ip: "198.51.100.99", now: NOW });
    await signInWithPassword({ email: "sam@example.com", password: "tide-pool-42", ip: "198.51.100.99", now: new Date(NOW.getTime() + 16 * 60_000) });
  });

  it("stops attempts from one network after 40 in 15 minutes", async () => {
    for (let i = 0; i < 40; i++) {
      await expect(signInWithPassword({ email: `nobody${i}@example.com`, password: "tide-pool-42", ip: "198.51.100.7", now: NOW })).rejects.toMatchObject({ code: "unauthorized" });
    }
    await expect(signInWithPassword({ email: "nobody99@example.com", password: "tide-pool-42", ip: "198.51.100.7", now: NOW })).rejects.toMatchObject({ code: "rate_limited" });
  });
});
