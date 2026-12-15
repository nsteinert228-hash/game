import { describe, expect, it } from "vitest";
import { hashPassword, needsRehash, passwordProblem, verifyPassword } from "@/lib/password";

describe("password hashing", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash).toMatch(/^scrypt\$32768\$8\$3\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(hash).not.toContain("correct horse");
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("correct horse batterx", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("salts every hash", async () => {
    const [a, b] = await Promise.all([hashPassword("same password here"), hashPassword("same password here")]);
    expect(a).not.toBe(b);
    expect(await verifyPassword("same password here", a)).toBe(true);
    expect(await verifyPassword("same password here", b)).toBe(true);
  });

  it("treats equivalent Unicode forms as the same password", async () => {
    const composed = "café-au-lait";
    const decomposed = "café-au-lait";
    expect(await verifyPassword(decomposed, await hashPassword(composed))).toBe(true);
  });

  it("never matches a malformed or tampered hash", async () => {
    const hash = await hashPassword("correct horse battery");
    const parts = hash.split("$");
    const key = Buffer.from(parts[5], "base64");
    key[0] ^= 1;
    const flipped = [...parts.slice(0, 5), key.toString("base64")].join("$");
    expect(await verifyPassword("correct horse battery", flipped)).toBe(false);
    for (const bad of ["", "plaintext", "scrypt$1$8$1$AAAA$AAAA", "scrypt$32768$8$3$$", "bcrypt$32768$8$3$c2FsdHNhbHQ=$a2V5a2V5a2V5a2V5a2V5", "scrypt$1073741824$8$3$c2FsdHNhbHQ=$a2V5a2V5a2V5a2V5a2V5a2V5"]) {
      expect(await verifyPassword("anything at all", bad)).toBe(false);
    }
  });

  it("still verifies a hash made with older settings and flags it for upgrade", async () => {
    // "old settings 123" hashed with N=16384, r=8, p=1.
    const { scryptSync } = await import("node:crypto");
    const salt = Buffer.from("0123456789abcdef");
    const old = ["scrypt", 16384, 8, 1, salt.toString("base64"), scryptSync("old settings 123", salt, 32, { N: 16384, r: 8, p: 1 }).toString("base64")].join("$");
    expect(await verifyPassword("old settings 123", old)).toBe(true);
    expect(needsRehash(old)).toBe(true);
    expect(needsRehash(await hashPassword("old settings 123"))).toBe(false);
    expect(needsRehash("garbage")).toBe(true);
  });
});

describe("password rules", () => {
  const who = { email: "Sam.Rivera@example.com", displayName: "samrivera9" };

  it("accepts an ordinary password of 8 or more characters", () => {
    expect(passwordProblem("tide-pool-42", who)).toBeNull();
    expect(passwordProblem("четыре слова тут", who)).toBeNull();
    expect(passwordProblem("a".repeat(60) + "b".repeat(60) + "cdefghij", who)).toBeNull();
  });

  it("rejects short and very long passwords", () => {
    expect(passwordProblem("seven77", who)).toMatch(/at least 8/);
    expect(passwordProblem("", who)).toMatch(/at least 8/);
    expect(passwordProblem("ab".repeat(65), who)).toMatch(/at most 128/);
  });

  it("rejects passwords anyone would guess first", () => {
    for (const p of ["password", "Password123", "12345678", "QWERTYUIOP", "aaaaaaaa", "abababab", "ball up top"]) {
      expect(passwordProblem(p, who), p).toMatch(/too easy to guess/);
    }
  });

  it("rejects the player's own email or display name", () => {
    expect(passwordProblem("sam.rivera@example.com", who)).toMatch(/email or display name/);
    expect(passwordProblem("Sam.Rivera", who)).toMatch(/email or display name/);
    expect(passwordProblem("SamRivera9", who)).toMatch(/email or display name/);
  });
});
