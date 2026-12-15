/**
 * The session cookie, as Auth.js names and sets it. Password sign-in creates
 * the same kind of database session as an email link does, so it has to set
 * the same cookie.
 */
export const SESSION_MAX_AGE_SECONDS = 60 * 24 * 3600;

const NAME = "authjs.session-token";
export const SESSION_COOKIE_NAMES = [`__Secure-${NAME}`, NAME] as const;

/** Remembers that this browser signs in with a password, so the sign-in page opens that way. */
export const SIGNIN_MODE_COOKIE = "but_signin";

/**
 * Auth.js uses the "__Secure-" cookie on HTTPS and the plain one on HTTP. It
 * reads the protocol from AUTH_URL when set, otherwise from the
 * x-forwarded-proto header (https when absent). This mirrors that rule.
 */
export function secureCookies(headers: Headers): boolean {
  const envUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  if (envUrl) {
    try {
      return new URL(envUrl).protocol === "https:";
    } catch {
      // fall through to the header
    }
  }
  const proto = (headers.get("x-forwarded-proto") ?? "https").split(",")[0].trim().replace(/:$/, "");
  return proto === "https";
}

export function sessionCookieName(secure: boolean): string {
  return secure ? SESSION_COOKIE_NAMES[0] : SESSION_COOKIE_NAMES[1];
}

/** Only a path on this site may be a redirect target after sign-in. */
export function safeCallback(url: string | null | undefined): string {
  return url && url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\") ? url : "/";
}
