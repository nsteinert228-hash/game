/**
 * Password hashing and the password rules. Pure: no database access.
 *
 * Hashes use scrypt from Node's crypto module, with a random salt per
 * password. The cost settings are stored in each hash, so they can be raised
 * later and old hashes still verify (and are upgraded at the next sign-in).
 */
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/** One of the OWASP-recommended scrypt settings: about 32 MB and 0.2 s per hash. */
const COST = { N: 2 ** 15, r: 8, p: 3 } as const;
const KEY_BYTES = 32;
const SALT_BYTES = 16;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

function derive(password: string, salt: Buffer, N: number, r: number, p: number, keyBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, keyBytes, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, COST.N, COST.r, COST.p, KEY_BYTES);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64"), key.toString("base64")].join("$");
}

interface Parsed {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  key: Buffer;
}

function parse(stored: string): Parsed | null {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  const salt = Buffer.from(parts[4], "base64");
  const key = Buffer.from(parts[5], "base64");
  const powerOfTwo = Number.isInteger(N) && N > 1 && (N & (N - 1)) === 0;
  // Bounds keep a corrupted row from asking for an absurd amount of work.
  if (!powerOfTwo || N > 2 ** 20 || !Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 16) return null;
  if (salt.length < 8 || key.length < 16) return null;
  return { N, r, p, salt, key };
}

/** True when the password matches the stored hash. A malformed hash never matches. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const h = parse(stored);
  if (!h) return false;
  const key = await derive(password, h.salt, h.N, h.r, h.p, h.key.length);
  return key.length === h.key.length && timingSafeEqual(key, h.key);
}

/** True when the hash was made with weaker settings than today's. */
export function needsRehash(stored: string): boolean {
  const h = parse(stored);
  return !h || h.N !== COST.N || h.r !== COST.r || h.p !== COST.p || h.key.length !== KEY_BYTES;
}

/** Passwords that are tried first by anyone guessing. All lower case, 8 characters or more. */
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd", "p@ssw0rd", "p@ssword",
  "12345678", "123456789", "1234567890", "12345678910", "123123123", "12341234", "11111111", "00000000", "88888888", "87654321", "987654321",
  "qwertyui", "qwertyuiop", "qwerty123", "qwerty1234", "asdfghjk", "asdfghjkl", "zxcvbnm1", "1q2w3e4r", "1q2w3e4r5t", "1qaz2wsx", "qazwsxedc",
  "abc12345", "abcd1234", "1234abcd", "a1b2c3d4", "iloveyou", "iloveyou1", "sunshine", "princess", "football", "football1", "baseball", "baseball1",
  "basketball", "basketball1", "superman", "starwars", "trustno1", "welcome1", "welcome123", "letmein1", "letmein123", "admin123", "administrator",
  "changeme", "computer", "internet", "whatever", "michael1", "jordan23", "lebron23", "lakers24", "balluptop", "balluptop1", "ball up top", "dailypick",
]);

/** Why a new password is not acceptable, or null when it is fine. */
export function passwordProblem(password: string, who: { email?: string | null; displayName?: string | null } = {}): string | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  const lower = password.normalize("NFKC").toLowerCase();
  if (new Set(lower).size < 3 || COMMON.has(lower)) return "That password is too easy to guess. Pick another.";
  const email = who.email?.toLowerCase();
  const personal = [email, email?.split("@")[0], who.displayName?.toLowerCase()].filter((v): v is string => Boolean(v && v.length >= 3));
  if (personal.includes(lower)) return "Don't use your email or display name as your password.";
  return null;
}
