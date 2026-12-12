import { readFile, rm } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { E2E_INSTRUCTOR, MAGIC_LINK_FILE } from "../playwright.config";

test("home page links to the demo lesson", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Open the demo lesson" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "A year of carbon dioxide" })).toBeVisible();
  await expect(page).toHaveTitle("A year of carbon dioxide | Switchback");
  await expect(page.getByRole("heading", { name: "Start the lesson" })).toBeVisible();
  await expect(page.getByText("8 interactions · 6 points · retakes allowed")).toBeVisible();
});

test("unknown lesson shows the not found page", async ({ page }) => {
  await page.goto("/l/does-not-exist");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("dashboard requires sign in", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin/);
});

test("emails off the instructor list get no link, and the page does not say so", async ({ page }) => {
  await rm(MAGIC_LINK_FILE, { force: true });
  await page.goto("/signin");
  await page.getByLabel("Email").fill("stranger@example.com");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  // The same page as for an instructor, so the form does not reveal who is on the list.
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByText("If this email is on the instructor list")).toBeVisible();
  await expect(readFile(MAGIC_LINK_FILE, "utf8")).rejects.toThrow();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin/);
});

test("instructor signs in by magic link, sees the demo lesson and signs out", async ({ page }) => {
  await rm(MAGIC_LINK_FILE, { force: true });
  await page.goto("/signin");
  await page.getByLabel("Email").fill(E2E_INSTRUCTOR);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const link = await readFile(MAGIC_LINK_FILE, "utf8");
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();
  await expect(page.getByRole("link", { name: "A year of carbon dioxide", exact: true })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "A year of carbon dioxide" })).toContainText(
    "8 interactions",
  );

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin/);
});
