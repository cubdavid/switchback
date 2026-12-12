import { readFile, rm } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { E2E_INSTRUCTOR, MAGIC_LINK_FILE } from "../playwright.config";

// Stage 11: the privacy notice, the backup download and learner record deletion.
// This file runs last (its name sorts last) so the rate limit rows it fills touch no other spec.

async function signIn(page: Page) {
  await rm(MAGIC_LINK_FILE, { force: true });
  await page.goto("/signin");
  await page.getByLabel("Email").fill(E2E_INSTRUCTOR);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await readFile(MAGIC_LINK_FILE, "utf8"));
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();
}

const main = (page: Page) => page.locator("main:visible");

test("the privacy notice is public and linked from the join form", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await expect(
    main(page)
      .getByText(/name, email/i)
      .first(),
  ).toBeVisible();
  await page.goto("/l/e2e");
  await expect(page.getByRole("link", { name: "Privacy (opens in a new tab)" })).toHaveAttribute(
    "href",
    "/privacy",
  );
});

test("the data page and the backup are closed to visitors who are not signed in", async ({ page }) => {
  const backup = await page.request.get("/dashboard/backup", { maxRedirects: 0 });
  expect(backup.status()).not.toBe(200);
  expect(backup.headers()["content-disposition"]).toBeUndefined();
  await page.goto("/dashboard/data");
  await expect(page).toHaveURL(/\/signin/);
});

test("an instructor deletes one learner record and downloads a backup", async ({ page }) => {
  test.setTimeout(120_000);
  // A learner with work on a lesson. A fresh name each run: the test database outlives a run.
  const tag = Date.now().toString(36);
  const name = `Dana Deleteme${tag}`;
  const email = `dana.${tag}@deleteme.test`;
  await page.goto("/l/e2e-captions");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.getByTestId("fake-player")).toBeVisible();
  await page.context().clearCookies();
  await page.evaluate(() => window.sessionStorage.clear());

  await signIn(page);
  await page.getByRole("link", { name: "Data and backup" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Data and backup" })).toBeVisible();

  // The backup holds the learner and no secrets.
  const first = await page.request.get("/dashboard/backup");
  expect(first.status()).toBe(200);
  expect(first.headers()["content-disposition"]).toMatch(/attachment; filename="switchback-backup-.*\.json"/);
  expect(first.headers()["cache-control"]).toContain("no-store");
  const text = await first.text();
  const backup = JSON.parse(text);
  expect(backup.backupVersion).toBe(1);
  expect(backup.lessons.length).toBeGreaterThan(0);
  expect(backup.learners.some((l: { email: string }) => l.email === email)).toBe(true);
  expect(text).not.toMatch(/copyToken|canvasToken|privateKey|apiKey|sessionToken/i);

  // Delete the record, with one question first.
  await page.getByLabel("Name or email").fill(`deleteme${tag}`);
  await page.getByRole("button", { name: "Find learners" }).click();
  await expect(page.getByTestId("records-status")).toHaveText("1 learner record found.");
  await page.getByRole("button", { name: `Delete record: ${name}` }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByTestId("records-list")).toContainText(name);
  await page.getByRole("button", { name: `Delete record: ${name}` }).click();
  await page.getByRole("button", { name: "Yes, delete the record" }).click();
  await expect(page.getByTestId("records-status")).toHaveText(`The record for ${name} is deleted.`);
  await page.getByRole("button", { name: "Find learners" }).click();
  await expect(page.getByTestId("records-status")).toHaveText("No learner records match.");

  const second = await page.request.get("/dashboard/backup");
  expect(await second.text()).not.toContain(email);

  // Six downloads an hour. The next one waits.
  let last = second;
  for (let i = 0; i < 5; i++) last = await page.request.get("/dashboard/backup");
  expect(last.status()).toBe(429);
  expect(Number(last.headers()["retry-after"])).toBeGreaterThan(0);
});

test("a direct post to the sign-in email endpoint is refused", async ({ page }) => {
  const response = await page.request.post("/api/auth/signin/nodemailer", {
    form: { email: E2E_INSTRUCTOR },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(404);
});
