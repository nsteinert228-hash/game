import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

function db(...args: string[]): string {
  return execFileSync("npx", ["tsx", "tests/e2e/db.ts", ...args], { encoding: "utf8", env: process.env }).trim();
}

let cardId = "";

/** Set E2E_SHOTS=<dir> to save a screenshot of each screen for review. */
async function shot(page: import("@playwright/test").Page, name: string) {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true });
}

test.beforeAll(() => {
  const out = db("reset").split("\n").pop()!;
  cardId = JSON.parse(out).cardId;
});

test("sign up, pick, admin settles, player sees the result and the leaderboard", async ({ page, request }) => {
  const email = `e2e-${Date.now()}@example.com`;
  const displayName = `e2e_${Date.now() % 1_000_000}`;
  page.on("dialog", (d) => d.accept());

  // Landing: the card and slider are visible without signing in.
  const started = Date.now();
  // The server-rendered card may be up to 15 s stale; the client refetches at once.
  await Promise.all([page.waitForResponse(/\/api\/cards\/today/), page.goto("/")]);
  await expect(page.getByRole("heading", { name: /Theo Marsh/ })).toBeVisible();
  await page.getByRole("radio", { name: /Over 32\.5 points, pays 2x/ }).check({ force: true });
  await expect(page.getByText(/200 points/)).toBeVisible();
  await shot(page, "01-landing");
  await page.getByRole("button", { name: "Sign up to lock it in" }).click();

  // Magic link sign-up.
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
  await expect(page).toHaveURL(/check-email/);
  const outbox = await (await request.get("/api/dev/outbox")).json();
  const msg = [...outbox.messages].reverse().find((m: { to: string }) => m.to === email);
  expect(msg, "magic link email").toBeTruthy();
  const link = /(https?:\/\/\S+\/api\/auth\/callback\/nodemailer\S+)/.exec(msg.text)![1];
  await page.goto(link);

  // Onboarding.
  await expect(page).toHaveURL(/\/welcome/);
  await shot(page, "02-welcome");
  await page.getByLabel("Display name").fill(displayName);
  await page.getByLabel("Date of birth").fill("1990-05-01");
  await page.getByLabel("State or country").selectOption("NY");
  await page.getByLabel(/18 or older/).check();
  await page.getByRole("button", { name: /continue|save|start/i }).click();

  // Back on the card with the 2x selection restored: submit it.
  await expect(page.getByRole("radio", { name: /Over 32\.5 points, pays 2x/ })).toBeChecked();
  await page.getByRole("button", { name: "Submit pick" }).click();
  await expect(page.getByText("Your pick is in")).toBeVisible();
  await shot(page, "03-picked");
  const elapsed = (Date.now() - started) / 1000;
  console.log(`Landing to submitted pick: ${elapsed.toFixed(1)}s`);
  expect(elapsed).toBeLessThan(60);

  // The game starts; the card locks and shows how everyone picked.
  db("start-game", cardId);
  await page.reload();
  await expect(page.getByText("How everyone picked")).toBeVisible();
  await shot(page, "04-locked");

  // An admin settles the card at 34 points (the 2x line was 32.5).
  db("make-admin", email);
  await page.goto(`/admin/cards/${cardId}`);
  await page.getByLabel("Final value").fill("34");
  await page.getByRole("button", { name: "Dry run" }).click();
  await expect(page.getByText(/1 pick affected/)).toBeVisible();
  await page.getByRole("button", { name: "Settle", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Settled");
  await shot(page, "05-admin-card");
  await page.goto("/admin");
  await expect(page.getByText(/Pipeline ·/)).toBeVisible();
  await shot(page, "06-admin-pipeline");

  // The player sees the hit and the points.
  await page.goto("/");
  await expect(page.getByText("HIT", { exact: true })).toBeVisible();
  await expect(page.getByText("+200")).toBeVisible();
  await shot(page, "07-result");

  // The leaderboard has them on top with 200 points.
  await page.goto("/leaderboard");
  const row = page.getByRole("row", { name: new RegExp(displayName) });
  await expect(row).toContainText("200");
  await expect(row.getByRole("cell").first()).toHaveText("1");
  await shot(page, "08-leaderboard");
  await page.goto("/profile");
  await expect(page.getByText("Hit rate by stop")).toBeVisible();
  await shot(page, "09-profile");

  // The share card for a settled pick renders.
  await page.goto("/history");
  await page.getByRole("link", { name: "Share" }).click();
  await expect(page.getByText("HIT", { exact: true })).toBeVisible();
  await shot(page, "10-share");
});

test("a signed-out visitor cannot reach the admin console", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/signin/);
});
