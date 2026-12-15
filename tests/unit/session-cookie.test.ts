import { afterEach, describe, expect, it } from "vitest";
import { safeCallback, secureCookies, sessionCookieName } from "@/lib/session-cookie";

const headers = (proto?: string) => new Headers(proto ? { "x-forwarded-proto": proto } : {});

describe("session cookie name", () => {
  afterEach(() => {
    delete process.env.AUTH_URL;
    delete process.env.NEXTAUTH_URL;
  });

  it("follows the request protocol, as Auth.js does", () => {
    expect(secureCookies(headers("https"))).toBe(true);
    expect(secureCookies(headers("http"))).toBe(false);
    expect(secureCookies(headers("https,http"))).toBe(true);
    // Auth.js assumes https when nothing says otherwise.
    expect(secureCookies(headers())).toBe(true);
  });

  it("prefers AUTH_URL when it is set", () => {
    process.env.AUTH_URL = "https://www.example.com";
    expect(secureCookies(headers("http"))).toBe(true);
    process.env.AUTH_URL = "http://localhost:3000";
    expect(secureCookies(headers("https"))).toBe(false);
  });

  it("uses the __Secure- cookie only on https", () => {
    expect(sessionCookieName(true)).toBe("__Secure-authjs.session-token");
    expect(sessionCookieName(false)).toBe("authjs.session-token");
  });
});

describe("redirect after sign-in", () => {
  it("allows only paths on this site", () => {
    expect(safeCallback("/history")).toBe("/history");
    expect(safeCallback("/profile#password")).toBe("/profile#password");
    for (const bad of [undefined, null, "", "https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "history"]) {
      expect(safeCallback(bad)).toBe("/");
    }
  });
});
