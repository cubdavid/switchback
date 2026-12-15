import { readFile, rm } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { E2E_INSTRUCTOR, MAGIC_LINK_FILE } from "../playwright.config";
import { h5pInteractiveVideo } from "./support/h5p";

// The automated part of the accessibility audit: axe checks every screen against WCAG 2.1 A and
// AA. Keyboard and screen reader behavior is covered by the
// other specs (focus moves, live regions) and by a manual review.

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const problems: string[] = [];

async function scan(page: Page, screen: string) {
  // The title streams in a moment after a page change. A scan in that moment reports no title.
  await expect.poll(() => page.title(), { timeout: 10_000 }).not.toBe("");
  const results = await new AxeBuilder({ page })
    .withTags(TAGS)
    // The stand-in video player exists only in tests.
    .exclude('[data-testid="fake-player"]')
    .analyze();
  for (const v of results.violations) {
    const where = v.nodes
      .slice(0, 3)
      .map((n) => `${n.target.join(" ")} :: ${n.failureSummary?.split("\n")[1]?.trim() ?? ""}`)
      .join(" | ");
    problems.push(`[${screen}] ${v.id} (${v.impact}): ${v.help} -> ${where}`);
  }
}

function report() {
  const found = [...problems];
  problems.length = 0;
  expect(found, found.join("\n")).toEqual([]);
}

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

test("public and learner screens pass the automated accessibility checks", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await scan(page, "home");
  await page.goto("/signin");
  await scan(page, "sign in");
  await page.goto("/signin/check-email");
  await scan(page, "check email");
  await page.goto("/privacy");
  await expect(main(page).getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await scan(page, "privacy");
  await page.goto("/l/no-such-lesson");
  await scan(page, "not found");

  // Learner lesson: the join form, a question open, captions and the transcript.
  await page.goto("/l/e2e");
  await expect(page.getByLabel("Your name")).toBeVisible();
  await scan(page, "lesson join form");
  await page.getByLabel("Your name").fill("Axe Auditor");
  await page.getByLabel("Email").fill("axe.auditor@example.com");
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.getByTestId("fake-player")).toBeVisible();
  await scan(page, "lesson playing");
  await page.getByTestId("fake-toggle").click();
  await expect(page.getByRole("heading", { name: "Poll", exact: true })).toBeFocused();
  await scan(page, "lesson question open");

  await page.goto("/l/e2e-captions");
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.getByTestId("fake-player")).toBeVisible();
  await page.getByRole("button", { name: "Captions under the video" }).click();
  await page.getByRole("button", { name: "Show transcript" }).click();
  await page.getByLabel("Search the transcript").fill("water");
  await expect(page.getByTestId("transcript-status")).toContainText("match");
  await scan(page, "captions and transcript");

  await page.goto("/l/e2e-notes-a11y");
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await page.getByLabel("Add a note at the current video time").fill("What is a watershed?");
  await page.getByLabel("This is a question").check();
  await page.getByRole("button", { name: "Post note" }).click();
  await expect(page.getByTestId("notes-list")).toBeVisible();
  await page.getByRole("button", { name: "Reply to Axe A." }).click();
  await scan(page, "class notes");

  await page.goto("/t/e2e-trail");
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await scan(page, "trail");
  report();
});

test("instructor screens pass the automated accessibility checks", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  await scan(page, "dashboard");
  // Dashboard states: the new lesson panel, a lesson's More menu, a closed folder group.
  await main(page).getByRole("button", { name: "New lesson", exact: true }).click();
  await expect(main(page).getByLabel("Lesson title")).toBeVisible();
  await scan(page, "dashboard new lesson panel");
  await main(page).getByRole("button", { name: "New lesson", exact: true }).click();
  await main(page).getByRole("button", { name: "More for E2E AI lesson", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Export to a file" })).toBeVisible();
  // The menu fades in over 150 ms. A scan during the fade reads half-faded text.
  await expect(page.getByRole("menu")).toHaveCSS("opacity", "1");
  await scan(page, "dashboard lesson menu");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  // The list of parts an H5P import left out.
  await page.getByTestId("import-file").setInputFiles({
    name: "axe.h5p",
    mimeType: "application/zip",
    buffer: h5pInteractiveVideo("Axe H5P import"),
  });
  await expect(page.getByTestId("import-report")).toBeVisible();
  await scan(page, "dashboard H5P import report");
  await page.getByRole("button", { name: "Close this list" }).click();

  // Lesson editor: every section, with a question open in Build.
  await page.getByRole("link", { name: "E2E AI lesson", exact: true }).click();
  await expect(page.getByTestId("fake-player")).toBeVisible();
  const lessonUrl = page.url();
  await scan(page, "editor build");
  await main(page)
    .getByRole("button", { name: /Multiple Choice/ })
    .first()
    .click();
  await expect(main(page).getByRole("heading", { name: "Edit Multiple Choice" })).toBeVisible();
  await scan(page, "editor question form");
  await main(page).getByRole("button", { name: "Close" }).click();
  for (const section of ["AI drafts", "Settings", "Share"]) {
    await page.getByRole("button", { name: section, exact: true }).click();
    await scan(page, `editor ${section}`);
  }

  // Class notes section, with a group, the roster, a post and the report prompt.
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "E2E notes screens", exact: true }).click();
  await page.getByRole("button", { name: "Class notes", exact: true }).click();
  await expect(page.getByTestId("mod-list")).toBeVisible();
  await page.getByLabel("New group name").fill("Ridge");
  await page.getByRole("button", { name: "Add group" }).click();
  await expect(page.getByTestId("group-list")).toBeVisible();
  await page.getByRole("button", { name: "Copy the report prompt (free)" }).click();
  await expect(page.getByTestId("report-prompt")).toBeVisible();
  await page.getByRole("button", { name: "Reply to Axe Auditor" }).click();
  await scan(page, "editor Class notes");

  await page.goto(`${lessonUrl}/grades`);
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await scan(page, "lesson grades (empty)");
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "E2E grades lesson", exact: true }).click();
  await page.goto(`${page.url()}/grades`);
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await scan(page, "lesson grades");

  await page.goto("/dashboard/canvas");
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await scan(page, "canvas connection");
  await page.goto("/dashboard/lti");
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await scan(page, "lti connection");
  await page.goto("/dashboard/data");
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await scan(page, "data and backup");
  await page.getByLabel("Name or email").fill("example.com");
  await page.getByRole("button", { name: "Find learners" }).click();
  await expect(page.getByTestId("records-list")).toBeVisible();
  await page
    .getByRole("button", { name: /^Delete record: / })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "Keep it" })).toBeVisible();
  await scan(page, "learner records with a delete question open");
  await page.getByRole("button", { name: "Keep it" }).click();

  // Trail editor and Trail grades.
  await page.goto("/dashboard");
  await page.locator('main:visible a[href^="/dashboard/trails/"]').first().click();
  await expect(page).toHaveURL(/\/dashboard\/trails\/[^/]+$/);
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  const trailUrl = page.url();
  await scan(page, "trail editor");
  await page.goto(`${trailUrl}/grades`);
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await scan(page, "trail grades");
  report();
});

// The dark appearance follows the device. Contrast changes with it, so the main screens get a
// second scan.
test.describe("dark appearance", () => {
  test.use({ colorScheme: "dark" });

  test("main screens pass the automated accessibility checks", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/");
    await scan(page, "dark home");
    await page.goto("/privacy");
    await expect(main(page).getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
    await scan(page, "dark privacy");
    await page.goto("/l/e2e");
    await expect(page.getByLabel("Your name")).toBeVisible();
    await scan(page, "dark lesson join form");
    await page.getByLabel("Your name").fill("Axe Night");
    await page.getByLabel("Email").fill("axe.night@example.com");
    await page.getByRole("button", { name: "Start lesson" }).click();
    await expect(page.getByTestId("fake-player")).toBeVisible();
    await page.getByTestId("fake-toggle").click();
    await expect(page.getByRole("heading", { name: "Poll", exact: true })).toBeFocused();
    await scan(page, "dark lesson question open");
    await page.goto("/t/e2e-trail");
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page, "dark trail");

    await signIn(page);
    await scan(page, "dark dashboard");
    await main(page).getByRole("button", { name: "More for E2E AI lesson", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Export to a file" })).toBeVisible();
    // The menu fades in over 150 ms. A scan during the fade reads half-faded text.
    await expect(page.getByRole("menu")).toHaveCSS("opacity", "1");
    await scan(page, "dark dashboard lesson menu");
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "E2E AI lesson", exact: true }).click();
    await expect(page.getByTestId("fake-player")).toBeVisible();
    await scan(page, "dark editor build");
    for (const section of ["AI drafts", "Class notes", "Settings", "Share"]) {
      await page.getByRole("button", { name: section, exact: true }).click();
      await scan(page, `dark editor ${section}`);
    }
    await page.goto("/dashboard");
    await page.getByRole("link", { name: "E2E grades lesson", exact: true }).click();
    await page.goto(`${page.url()}/grades`);
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page, "dark lesson grades");
    for (const path of ["/dashboard/canvas", "/dashboard/lti", "/dashboard/data"]) {
      await page.goto(path);
      await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
      await scan(page, `dark ${path}`);
    }
    await page.goto("/dashboard");
    await page.locator('main:visible a[href^="/dashboard/trails/"]').first().click();
    await expect(page).toHaveURL(/\/dashboard\/trails\/[^/]+$/);
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page, "dark trail editor");
    report();
  });
});

// WCAG 1.4.10 Reflow: at 320 CSS pixels wide (a phone, or a desktop at 400% zoom) no screen
// scrolls sideways. Wide tables scroll inside their own box.
test.describe("reflow at 320 pixels", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  async function fits(page: Page, screen: string) {
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    if (width > 321) problems.push(`[${screen}] the page is ${width}px wide at a 320px viewport`);
  }

  test("learner screens fit", async ({ page }) => {
    await page.goto("/");
    await fits(page, "home");
    await page.goto("/signin");
    await fits(page, "sign in");
    await page.goto("/privacy");
    await fits(page, "privacy");
    await page.goto("/l/e2e-captions");
    await expect(page.getByLabel("Your name")).toBeVisible();
    await fits(page, "lesson join form");
    await page.getByLabel("Your name").fill("Rhea Reflow");
    await page.getByLabel("Email").fill("rhea.reflow@example.com");
    await page.getByRole("button", { name: "Start lesson" }).click();
    await expect(page.getByTestId("fake-player")).toBeVisible();
    await page.getByRole("button", { name: "Captions under the video" }).click();
    await page.getByRole("button", { name: "Show transcript" }).click();
    await fits(page, "captions and transcript");
    await page.goto("/l/e2e-notes-a11y");
    await page.getByRole("button", { name: "Start lesson" }).click();
    await expect(page.getByTestId("notes-panel")).toBeVisible();
    await fits(page, "class notes");
    await page.goto("/l/e2e");
    await page.getByRole("button", { name: "Start lesson" }).click();
    await page.getByTestId("fake-toggle").click();
    await expect(page.getByRole("heading", { name: "Poll", exact: true })).toBeVisible();
    await fits(page, "lesson question open");
    await page.goto("/t/e2e-trail");
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await fits(page, "trail");
    report();
  });

  test("instructor screens fit", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await fits(page, "dashboard");
    await page.getByRole("link", { name: "E2E grades lesson", exact: true }).click();
    await expect(page.getByTestId("fake-player")).toBeVisible();
    const lessonUrl = page.url();
    await fits(page, "editor build");
    for (const section of ["AI drafts", "Settings", "Share"]) {
      await page.getByRole("button", { name: section, exact: true }).click();
      await fits(page, `editor ${section}`);
    }
    await page.goto("/dashboard");
    await page.getByRole("link", { name: "E2E notes screens", exact: true }).click();
    await page.getByRole("button", { name: "Class notes", exact: true }).click();
    await expect(page.getByTestId("mod-list")).toBeVisible();
    await fits(page, "editor Class notes");
    await page.goto(`${lessonUrl}/grades`);
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await fits(page, "lesson grades");
    await page.goto("/dashboard/canvas");
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await fits(page, "canvas connection");
    await page.goto("/dashboard/lti");
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await fits(page, "lti connection");
    await page.goto("/dashboard/data");
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByLabel("Name or email").fill("example.com");
    await page.getByRole("button", { name: "Find learners" }).click();
    await expect(page.getByTestId("records-status")).not.toBeEmpty();
    await fits(page, "data and backup");
    await page.goto("/dashboard");
    await page.locator('main:visible a[href^="/dashboard/trails/"]').first().click();
    await expect(page).toHaveURL(/\/dashboard\/trails\/[^/]+$/);
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    const trailUrl = page.url();
    await fits(page, "trail editor");
    await page.goto(`${trailUrl}/grades`);
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await fits(page, "trail grades");
    report();
  });
});
