/** Structured JSON logs (one line per event) for jobs and errors. */
type Level = "debug" | "info" | "warn" | "error";

export function log(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  if (process.env.NODE_ENV === "test" && level !== "error" && !process.env.LOG_IN_TESTS) return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** Error-tracking hook. Logs structurally; forwards to ERROR_WEBHOOK_URL when set. */
export async function captureError(err: unknown, context: Record<string, unknown> = {}): Promise<void> {
  const e = err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : { message: String(err) };
  log("error", "captured_error", { ...context, error: e });
  const url = process.env.ERROR_WEBHOOK_URL;
  if (url) {
    try {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: `Error: ${e.message}`, context, error: e }),
      });
    } catch {
      /* never throw from the error tracker */
    }
  }
}
