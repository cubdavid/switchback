import { readFile, rm } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { E2E_INSTRUCTOR, MAGIC_LINK_FILE } from "../playwright.config";

async function signIn(page: Page) {
  await rm(MAGIC_LINK_FILE, { force: true });
  await page.goto("/signin");
  await page.getByLabel("Email").fill(E2E_INSTRUCTOR);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await readFile(MAGIC_LINK_FILE, "utf8"));
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();
}

const notice = (page: Page) => page.getByTestId("grade-notice");
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

test("an instructor reviews, grades and exports learner work", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Grades for E2E grades lesson" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Grades: E2E grades lesson" })).toBeVisible();
  await expect(page.getByText("2 learners · 2 completed · average 13% · 4 points possible")).toBeVisible();

  // One row per person. The newest attempt counts.
  await expect(row(page, "Ada Lovelace")).toContainText("Completed");
  await expect(row(page, "Ada Lovelace")).toContainText("1 / 4");
  await expect(row(page, "Ada Lovelace")).toContainText("25%");
  // Ben started again in a second browser. The finished attempt still counts.
  await expect(row(page, "Ben Franklin")).toContainText("Completed");
  await expect(row(page, "Ben Franklin")).toContainText("0 / 4");
  await expect(row(page, "Ben Franklin")).toContainText("This email signed in from 2 browsers");

  // The grading queue holds the two ungraded free responses.
  await page.getByRole("button", { name: "Needs grading (2)" }).click();
  await expect(page.getByText("Leaves fall and decay in autumn.")).toBeVisible();

  // A score above the points is refused.
  await page.getByLabel("Score for Ada Lovelace, question 3 (0 to 3)").fill("9");
  await page.getByRole("button", { name: "Save grade" }).first().click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Enter a score from 0 to 3.");

  // Grade one answer with a comment.
  await page.getByLabel("Score for Ada Lovelace, question 3 (0 to 3)").fill("2.5");
  await page
    .getByLabel("Comment for Ada Lovelace, question 3 (optional)")
    .fill("Good start. Name the process.");
  await page.getByRole("button", { name: "Save grade" }).first().click();
  await expect(notice(page)).toContainText("Saved the grade for Ada Lovelace.");
  await expect(page.getByRole("button", { name: "Needs grading (1)" })).toBeVisible();
  await expect(page.getByText("Leaves fall and decay in autumn.")).toHaveCount(0);

  // Grade the rest in one step.
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Grade all ungraded" }).click();
  await expect(notice(page)).toContainText("Graded every ungraded answer");
  await expect(page.getByText("Nothing is waiting for a grade.")).toBeVisible();

  // Scores follow the grades.
  await page.getByRole("button", { name: "Learners" }).click();
  await expect(row(page, "Ada Lovelace")).toContainText("3.5 / 4");
  await expect(row(page, "Ben Franklin")).toContainText("3 / 4");

  // Open one learner, read the answers and change an automatic score.
  await page.getByRole("button", { name: "Ada Lovelace" }).click();
  const detail = page.getByRole("region", { name: "Answers from Ada Lovelace" });
  await expect(detail.getByRole("heading", { name: "Answers from Ada Lovelace" })).toBeFocused();
  await expect(detail.getByText("Photosynthesis")).toBeVisible();
  await expect(detail.getByLabel("Comment for Ada Lovelace, question 3 (optional)")).toHaveValue(
    "Good start. Name the process.",
  );
  await detail.getByLabel("Score for Ada Lovelace, question 2 (0 to 1)").fill("0.5");
  await detail.getByRole("button", { name: "Update grade" }).first().click();
  await expect(row(page, "Ada Lovelace")).toContainText("3 / 4");
  await expect(detail.getByText("You changed the score to 0.5.")).toBeVisible();
  // Clearing the box returns to the automatic score.
  await detail.getByLabel("Score for Ada Lovelace, question 2 (0 to 1)").fill("");
  await detail.getByRole("button", { name: "Update grade" }).first().click();
  await expect(row(page, "Ada Lovelace")).toContainText("3.5 / 4");
  await expect(detail.getByLabel("Score for Ada Lovelace, question 2 (0 to 1)")).toHaveValue("1");
  await expect(detail.getByText("You changed the score")).toHaveCount(0);

  // An older attempt stays readable.
  await page.getByRole("button", { name: "Ben Franklin" }).click();
  const ben = page.getByRole("region", { name: "Answers from Ben Franklin" });
  await expect(ben.getByText("Volcanoes")).toBeVisible();
  await ben.getByLabel("Attempt").selectOption({ index: 1 });
  await expect(ben.getByText("This attempt does not count.")).toBeVisible();
  await expect(ben.getByText("Plants stop growing.")).toBeVisible();

  // Question numbers.
  await page.getByRole("button", { name: "Questions" }).click();
  const first = page.getByRole("listitem").filter({ hasText: "Question 2" });
  await expect(first).toContainText("2 of 2 answered.");
  await expect(first.getByRole("row").filter({ hasText: "Photosynthesis" })).toContainText("(correct)");
  await expect(first.getByRole("row").filter({ hasText: "Photosynthesis" })).toContainText("50%");

  // CSV downloads.
  const base = page.url().replace(/\/grades.*$/, "/grades/export");
  const canvas = await page.request.get(`${base}?format=canvas`);
  expect(canvas.headers()["content-disposition"]).toContain("e2e-grades-lesson-canvas-import.csv");
  const canvasText = await canvas.text();
  expect(canvasText).toContain("Student,ID,SIS User ID,SIS Login ID,Section,E2E grades lesson");
  expect(canvasText).toContain("    Points Possible,,,,,4");
  expect(canvasText).toContain('"Lovelace, Ada",,,ada@grades.test,,3.5');
  const attempts = await (await page.request.get(`${base}?format=attempts`)).text();
  expect(attempts.trim().split("\r\n")).toHaveLength(4);
  // A learner answer that looks like a formula is disarmed.
  expect(attempts).toContain("\"'=HYPERLINK(");
  expect(attempts).toContain("Good start. Name the process.");
});

test("grades and exports are closed to visitors who are not signed in", async ({ page }) => {
  await page.goto("/dashboard/lessons/anything/grades");
  await expect(page).toHaveURL(/\/signin/);
  const response = await page.request.get("/dashboard/lessons/anything/grades/export?format=canvas");
  expect(response.status()).toBe(401);
});
