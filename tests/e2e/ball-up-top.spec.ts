import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

function db(...args: string[]): string {
  return execFileSync("npx", ["tsx", "tests/e2e/db.ts", ...args], { encoding: "utf8", env: process.env }).trim();
}

let cardId = "";

/**
 * Set E2E_SHOTS=<dir> to save a screenshot of each screen for review: what fits
 * on the phone screen, or the whole page with E2E_SHOTS_FULL=1.
 */
async function shot(page: import("@playwright/test").Page, name: string) {
  if (!process.env.E2E_SHOTS) return;
  await page.waitForTimeout(900); // let the entrance animations finish
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: Boolean(process.env.E2E_SHOTS_FULL) });
}

test.beforeAll(() => {
  const out = db("reset").split("\n").pop()!;
  cardId = JSON.parse(out).cardId;
});

test("sign up, pick, sit out, pick again, admin settles, player sees the result and the leaderboard", async ({ page, request }) => {
  const email = `e2e-${Date.now()}@example.com`;
  const displayName = `e2e_${Date.now() % 1_000_000}`;
  page.on("dialog", (d) => d.accept());

  // Landing: the card and slider are visible without signing in.
  const started = Date.now();
  // The server-rendered card may be up to 15 s stale; the client refetches at once.
  await Promise.all([page.waitForResponse(/\/api\/cards\/today/), page.goto("/")]);
  await expect(page.getByRole("heading", { name: /Theo Marsh/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Ball Up Top/ })).toBeVisible();
  // A visitor sees a fresh season: tier 1x, no points, no steps.
  await expect(page.getByTestId("tier")).toHaveText("1x");
  await expect(page.getByTestId("season-points")).toHaveText("0");
  await expect(page.getByTestId("steps")).toHaveText("0 of 3 steps to 2x");
  // The 50 stop scores but gives no step; every stop from 100 up gives one.
  await page.getByRole("radio", { name: /worth 50$/ }).check({ force: true });
  await expect(page.getByTestId("preview-steps")).toHaveText("No step");
  await page.getByRole("radio", { name: /worth 500$/ }).check({ force: true });
  await expect(page.getByTestId("preview-steps")).toHaveText("+1 step");
  await page.getByRole("radio", { name: /Over 32\.5 points, worth 200$/ }).check({ force: true });
  await expect(page.getByTestId("preview-points")).toHaveText("+200");
  await expect(page.getByTestId("preview-steps")).toHaveText("+1 step");
  // The whole pick fits on a phone screen: the button sits above the bottom nav.
  const lockIn = await page.getByRole("button", { name: "Sign in to lock it in" }).boundingBox();
  const nav = await page.getByRole("navigation", { name: "Main" }).boundingBox();
  expect(lockIn!.y + lockIn!.height, "lock-in button is above the nav without scrolling").toBeLessThanOrEqual(nav!.y);
  await shot(page, "01-landing");
  await page.getByRole("button", { name: "Sign in to lock it in" }).click();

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
  await expect(page.getByRole("radio", { name: /Over 32\.5 points, worth 200$/ })).toBeChecked();
  // Sitting out is offered right beside locking in.
  await expect(page.getByRole("button", { name: "Sit this one out" })).toBeVisible();
  await shot(page, "02b-choosing");
  await page.getByRole("button", { name: "Lock it in" }).click();
  await expect(page.getByText("Your pick is in")).toBeVisible();
  await shot(page, "03-picked");

  // Sit the card out instead: the pick is withdrawn. Then pick again.
  await page.getByRole("button", { name: "Sit out instead" }).click();
  await expect(page.getByText("Sitting this one out")).toBeVisible();
  await expect(page.getByText(/No points and no step/)).toBeVisible();
  await shot(page, "03b-sat-out");
  await page.reload();
  await expect(page.getByText("Sitting this one out")).toBeVisible();
  await page.getByRole("button", { name: "Make a pick" }).click();
  await page.getByRole("radio", { name: /Over 32\.5 points, worth 200$/ }).check({ force: true });
  await page.getByRole("button", { name: "Lock it in" }).click();
  await expect(page.getByText("Your pick is in")).toBeVisible();
  const elapsed = (Date.now() - started) / 1000;
  console.log(`Landing to submitted pick: ${elapsed.toFixed(1)}s`);
  expect(elapsed).toBeLessThan(60);

  // The game starts; the card locks and shows how everyone picked.
  db("start-game", cardId);
  await page.reload();
  await expect(page.getByText("How everyone picked")).toBeVisible();
  await shot(page, "04-locked");

  // An admin settles the card at 34 points (the line for the 200 stop was 32.5).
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
  await expect(page.getByTestId("result")).toHaveText("Hit");
  await expect(page.getByTestId("result-points")).toHaveText("+200");
  // The season panel shows the points and the one step earned by the hit.
  await expect(page.getByTestId("season-points")).toHaveText("200");
  await expect(page.getByTestId("tier")).toHaveText("1x");
  await expect(page.getByTestId("steps")).toHaveText("1 of 3 steps to 2x");
  await shot(page, "07-result");

  // The leaderboard has them on top with 200 points.
  await page.goto("/leaderboard");
  const row = page.getByRole("row", { name: new RegExp(displayName) });
  await expect(row).toContainText("200");
  await expect(row.getByRole("cell").first()).toHaveText("1");
  await shot(page, "08-leaderboard");
  // There are no private leagues: one public leaderboard only.
  await expect(page.getByRole("link", { name: "Leagues" })).toHaveCount(0);
  expect((await request.get("/leagues")).status()).toBe(404);
  await page.goto("/profile");
  await expect(page.getByText("Hit rate by points")).toBeVisible();
  await expect(page.getByTestId("season-points")).toHaveText("200");
  await shot(page, "09-profile");
  await page.goto("/rules");
  await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  await shot(page, "09b-rules");

  // The share card for a settled pick renders.
  await page.goto("/history");
  await page.getByRole("link", { name: "Share" }).click();
  await expect(page.getByText("Hit", { exact: true })).toBeVisible();
  await shot(page, "10-share");
});

test("a signed-out visitor cannot reach the admin console", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/signin/);
});
