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

const main = (page: Page) => page.locator("main");
const alert = (page: Page) => main(page).getByRole("alert");
const sections = (page: Page) => page.getByRole("navigation", { name: "Trail sections" });
const score = (page: Page) => page.getByTestId("trail-score");
const sectionHeading = (page: Page, text: string) => page.getByRole("heading", { level: 2, name: text });

test.describe.serial("Trails", () => {
  /** The address of the quiz section, read by the first test and reused by the lock test. */
  let quizHref = "";

  test("a learner walks a Trail in order and earns one combined score", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/t/e2e-trail");
    await expect(page.getByRole("heading", { level: 1, name: "E2E Trail" })).toBeVisible();
    await expect(main(page).getByText("4 sections · 5 points · sections open in order")).toBeVisible();
    expect(await page.content()).not.toContain("E2E-SECRET");

    await page.getByLabel("Your name").fill("Tia Trail");
    await page.getByLabel("Email").fill("tia@trail.test");
    await page.getByRole("button", { name: "Start", exact: true }).click();

    // Section 1 is open. The rest are locked and have no links.
    await expect(sectionHeading(page, "Section 1 of 4: Read first")).toBeVisible();
    await expect(score(page)).toContainText("Trail score: 0 of 5 points · 0 of 4 sections done");
    await expect(sections(page).getByRole("link")).toHaveCount(1);
    await expect(sections(page).getByRole("link", { name: /Read first/ })).toHaveAttribute(
      "aria-current",
      "step",
    );
    await expect(sections(page).getByText("Locked")).toHaveCount(3);
    await expect(main(page).getByText("Shade keeps them cool.")).toBeVisible();

    await page.getByRole("button", { name: "Mark as read and continue" }).click();

    // Section 2: a video lesson inside the Trail.
    await expect(sectionHeading(page, "Section 2 of 4: Watch the stream")).toBeVisible();
    await expect(score(page)).toContainText("1 of 4 sections done");
    const panel = page.getByRole("complementary", { name: "Lesson panel" });
    await panel.getByRole("button", { name: "Start lesson" }).click();
    await expect(page.getByTestId("fake-player")).toBeVisible();
    await page.getByTestId("fake-toggle").click();
    await expect(panel.getByRole("heading", { name: "Multiple Choice", exact: true })).toBeFocused();
    await panel.getByRole("radio", { name: "Right" }).check();
    await panel.getByRole("button", { name: "Submit" }).click();
    await expect(panel.getByText("Correct", { exact: false }).first()).toBeVisible();
    await panel.getByRole("button", { name: "Continue" }).click();
    await expect(panel.getByRole("heading", { name: "Lesson complete" })).toBeVisible({ timeout: 15_000 });
    await expect(score(page)).toContainText("Trail score: 1 of 5 points · 2 of 4 sections done");
    await panel.getByRole("link", { name: "Next section" }).click();

    // Section 3: a quiz, one question at a time.
    await expect(sectionHeading(page, "Section 3 of 4: Check your reading")).toBeVisible();
    await expect(main(page).getByText("2 questions · 4 points. Questions show one at a time.")).toBeVisible();
    expect(await page.content()).not.toMatch(/E2E-SECRET|"correct":/);
    await page.getByRole("button", { name: "Start section" }).click();
    await expect(main(page).getByText("Question 1 of 2")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Multiple Choice", exact: true })).toBeFocused();
    await page.getByRole("radio", { name: "Alpine" }).check();
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(main(page).getByText("Not quite")).toBeVisible();
    await expect(main(page).getByText("E2E-SECRET-TRAIL-FEEDBACK")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("radio", { name: "Riparian" }).check();
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(main(page).getByText("Correct", { exact: false }).first()).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(main(page).getByText("Question 2 of 2")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Free Response", exact: true })).toBeFocused();
    // Back shows the answered question without another try.
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(main(page).getByText("You answered this question.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Submit" })).toHaveCount(0);
    await page.getByRole("button", { name: "Next", exact: true }).click();

    // Leaving a question empty is allowed, with a clear warning.
    await page.getByRole("button", { name: "Review and finish" }).click();
    await expect(page.getByRole("heading", { name: "Review and finish" })).toBeFocused();
    await expect(main(page).getByText("You answered 1 of 2 questions.")).toBeVisible();
    await page.getByRole("button", { name: "Go to question 2" }).click();
    await page.getByRole("textbox").fill("Shade lowers the water temperature for trout.");
    await page.getByRole("button", { name: "Submit" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(main(page).getByText("You answered 2 of 2 questions.")).toBeVisible();
    await page.getByRole("button", { name: "Finish section", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Section complete" })).toBeFocused();
    await expect(main(page).getByText("Score: 1 of 4 points. 3 of those points wait")).toBeVisible();
    await expect(score(page)).toContainText("Trail score: 2 of 5 points · 3 of 4 sections done");
    await expect(score(page)).toContainText("1 answer waits");
    await page.getByRole("link", { name: "Next section" }).click();

    // Section 4: a discussion.
    await expect(sectionHeading(page, "Section 4 of 4: Share a field note")).toBeVisible();
    await page.getByRole("button", { name: "Start section" }).click();
    await expect(page.getByRole("heading", { name: "Discussion", exact: true })).toBeFocused();
    await page.getByRole("textbox").fill("A dipper bird on the rocks.");
    await page.getByRole("button", { name: "Post" }).click();
    await expect(main(page).getByText("A dipper bird on the rocks.")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Finish section", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Section complete" })).toBeFocused();
    await page.getByRole("link", { name: "Back to the Trail overview" }).click();

    await expect(page.getByRole("heading", { name: "Trail complete" })).toBeVisible();
    await expect(score(page)).toContainText("4 of 4 sections done");
    await expect(sections(page).getByRole("link")).toHaveCount(4);
    await expect(sections(page).getByText("Done")).toHaveCount(4);
    quizHref = (await sections(page)
      .getByRole("link", { name: /Check your reading/ })
      .getAttribute("href"))!;
    expect(quizHref).toMatch(/leg=/);

    // The questions behind a section never open as a lesson of their own.
    await page.goto("/l/e2e-trail-quiz");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("a locked section stays closed when opened by its address", async ({ page }) => {
    await page.goto("/t/e2e-trail");
    await page.getByLabel("Your name").fill("Lou Locked");
    await page.getByLabel("Email").fill("lou@trail.test");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect(sectionHeading(page, "Section 1 of 4: Read first")).toBeVisible();

    await page.goto(quizHref);
    await expect(sectionHeading(page, "Section 3 of 4: Check your reading")).toBeVisible();
    await expect(
      main(page).getByText("This section is locked. Finish the earlier sections first."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Start section" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Go to “Read first”" })).toBeVisible();
  });

  test("an instructor reads Trail grades, grades a response and exports", async ({ page }) => {
    await signIn(page);
    await page.getByRole("link", { name: "Grades for Trail E2E Trail" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Grades: E2E Trail" })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: "Tia Trail" });
    await expect(row).toContainText("2 of 5 (40%)");
    await expect(row).toContainText("Finished, waiting for grading");
    await expect(page.getByRole("row").filter({ hasText: "Lou Locked" })).toContainText(
      "0 of 4 sections done",
    );

    const base = page.url().replace(/\/grades.*$/, "/grades/export");
    let canvas = await (await page.request.get(`${base}?format=canvas`)).text();
    expect(canvas).toContain("Student,ID,SIS User ID,SIS Login ID,Section,E2E Trail");
    expect(canvas).toContain("    Points Possible,,,,,5");
    // Not final yet: the score cell stays empty.
    expect(canvas).toContain('"Trail, Tia",,,tia@trail.test,,\r\n');

    // Grade the free response inside the section's own gradebook.
    await page.getByRole("link", { name: "Open grades for section 3, Check your reading" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Grades: Check your reading" })).toBeVisible();
    await page.getByRole("button", { name: "Tia Trail" }).click();
    const detail = page.getByRole("region", { name: "Answers from Tia Trail" });
    await expect(detail.getByText("Shade lowers the water temperature for trout.")).toBeVisible();
    await detail.getByLabel("Score for Tia Trail, question 2 (0 to 3)").fill("3");
    await detail.getByRole("button", { name: /grade/i }).last().click();
    await expect(page.getByTestId("grade-notice")).not.toBeEmpty();

    await page.getByRole("link", { name: /Back to grades for the Trail/ }).click();
    await expect(page.getByRole("row").filter({ hasText: "Tia Trail" })).toContainText("5 of 5 (100%)");
    canvas = await (await page.request.get(`${base}?format=canvas`)).text();
    expect(canvas).toContain('"Trail, Tia",,,tia@trail.test,,5');
    const scores = await page.request.get(`${base}?format=learners`);
    expect(scores.headers()["content-disposition"]).toContain("e2e-trail-trail-scores.csv");
    expect(await scores.text()).toContain("Tia Trail,tia@trail.test,4,4,5,5,100,0");
  });

  test("an instructor builds and publishes a Trail", async ({ page }) => {
    await signIn(page);
    const title = `Field unit ${Date.now()}`;
    await page.getByLabel("New Trail title").fill(title);
    await page.getByRole("button", { name: "Create Trail" }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    // Next keeps the page you came from in the document, hidden. Read the visible notice.
    const notice = page.locator('[data-testid="editor-notice"]:visible');

    // An empty Trail does not publish.
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(alert(page)).toContainText("Add at least one section");

    // A text page.
    await page.getByLabel("Section title").fill("Welcome");
    await page.getByRole("button", { name: "Add section" }).click();
    await expect(page.getByRole("heading", { name: "Section 1: Text page" })).toBeFocused();
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(alert(page)).toContainText("Section 1 (Welcome) has no text yet.");
    await page.getByRole("textbox", { name: "Page text" }).fill("Read the syllabus before the first lab.");
    await page.getByRole("button", { name: "Save section" }).click();
    await expect(notice).toContainText("Section saved.");

    // A quiz section with one question.
    await page.getByLabel("Type", { exact: true }).selectOption("QUIZ");
    await page.getByLabel("Section title").first().fill("Lab safety check");
    await page.getByRole("button", { name: "Add section" }).click();
    await expect(page.getByRole("heading", { name: "Section 2: Quiz" })).toBeFocused();
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(alert(page)).toContainText("Section 2 (Lab safety check) has no questions yet.");
    await page.getByRole("link", { name: "Edit questions" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Lab safety check" })).toBeVisible();
    await page.getByRole("button", { name: "Add question" }).click();
    await expect(page.getByRole("heading", { name: "New Multiple Choice" })).toBeFocused();
    // No video here: no timestamp and no jumps.
    await expect(page.getByText("Time in the video")).toHaveCount(0);
    await expect(page.getByText("Jumps (optional)")).toHaveCount(0);
    await page.getByRole("textbox", { name: "Question" }).fill("What do you wear in the wet lab?");
    await page.getByRole("textbox", { name: "Choice 1", exact: true }).fill("Goggles");
    await page.getByRole("textbox", { name: "Choice 2", exact: true }).fill("Sandals");
    await page.getByRole("radio", { name: "Correct answer: choice 1" }).check();
    await page.getByRole("button", { name: "Add to lesson" }).click();
    await expect(notice).toContainText("Question added.");
    await page.getByRole("link", { name: /Back to the Trail/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(main(page).getByText("Quiz · 1 question · 1 point")).toBeVisible();

    // Order, lock setting and publish.
    await page.getByRole("button", { name: "Move section 2, Lab safety check up" }).click();
    await expect(notice).toContainText("Section 2 moved up.");
    await page.getByRole("button", { name: "Move section 1, Lab safety check down" }).click();
    await expect(notice).toContainText("Section 1 moved down.");
    await page.getByLabel("Complete sections in order").check();
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(notice).toContainText("Trail details saved.");
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(notice).toContainText("Trail published.");

    // Preview as a learner: the first section shows and the second is locked.
    await page.getByRole("button", { name: "Preview as learner" }).click();
    await expect(sectionHeading(page, "Section 1 of 2: Welcome")).toBeVisible();
    await expect(main(page).getByText("Read the syllabus before the first lab.")).toBeVisible();
    await expect(sections(page).getByText("Locked")).toHaveCount(1);

    // The dashboard lists the Trail and keeps the questions lesson out of the lesson list.
    await page.goto("/dashboard");
    await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Lab safety check", exact: true })).toHaveCount(0);
  });

  test("Trail grades are closed to visitors who are not signed in", async ({ page }) => {
    await page.goto("/dashboard/trails/anything/grades");
    await expect(page).toHaveURL(/\/signin/);
    const response = await page.request.get("/dashboard/trails/anything/grades/export?format=canvas");
    expect(response.status()).toBe(401);
    await page.goto("/t/no-such-trail");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });
});
