import { readFile, rm } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { E2E_INSTRUCTOR, FAKE_CANVAS_PORT, FAKE_CANVAS_TOKEN, MAGIC_LINK_FILE } from "../playwright.config";

const CANVAS = `http://localhost:${FAKE_CANVAS_PORT}`;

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
const canvasState = async (page: Page) => (await page.request.get(`${CANVAS}/_state`)).json();

test.describe.serial("Send to Canvas", () => {
  test("an instructor connects Canvas, sends a lesson and sends grades", async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page);

    // Before connecting, the lesson points at the connection page.
    await page.getByRole("link", { name: "E2E Canvas lesson", exact: true }).click();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await expect(page.getByLabel("Embed code for a Canvas page")).toHaveValue(
      /<iframe src="http[^"]+\/l\/e2e-canvas"/,
    );
    await main(page).getByRole("link", { name: "Connect your Canvas account" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Canvas connection" })).toBeVisible();

    // Only a Canvas address is accepted, and Canvas must accept the token.
    await page.getByLabel("Canvas address").fill("https://example.com");
    await page.getByLabel("Access token").fill("some-token-value");
    await page.getByRole("button", { name: "Connect Canvas" }).click();
    await expect(main(page).getByRole("alert")).toContainText("Enter your school's Canvas address");
    await page.getByLabel("Canvas address").fill(CANVAS);
    await page.getByLabel("Access token").fill("wrong-token-value");
    await page.getByRole("button", { name: "Connect Canvas" }).click();
    await expect(main(page).getByRole("alert")).toContainText("Canvas refused the access token");
    await page.getByLabel("Access token").fill(FAKE_CANVAS_TOKEN);
    await page.getByRole("button", { name: "Connect Canvas" }).click();
    await expect(page.getByTestId("canvas-connected")).toContainText(`localhost:${FAKE_CANVAS_PORT}`);
    // The token never comes back to the browser.
    expect(await page.content()).not.toContain(FAKE_CANVAS_TOKEN);

    // Send the lesson as a graded activity into a module.
    await page.getByRole("link", { name: "Dashboard", exact: true }).click();
    await page.getByRole("link", { name: "E2E Canvas lesson", exact: true }).click();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await main(page).getByRole("button", { name: "Send to Canvas" }).click();
    const course = page.getByLabel("Canvas course");
    await expect(course.getByRole("option")).toHaveCount(3);
    // Sending needs a course and a choice between graded and ungraded.
    await main(page).getByRole("button", { name: "Send", exact: true }).click();
    await expect(main(page).getByRole("alert")).toContainText("Choose a course.");
    await course.selectOption({ label: "Watershed Science (WATS 1200)" });
    await expect(page.getByLabel("Module (optional)").getByRole("option")).toHaveCount(2);
    await page.getByLabel("Module (optional)").selectOption({ label: "Week 1" });
    await main(page).getByRole("button", { name: "Send", exact: true }).click();
    await expect(main(page).getByRole("alert")).toContainText("Choose graded or ungraded.");
    await page.getByRole("radio", { name: /^Graded\./ }).check();
    await main(page).getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByTestId("canvas-notice").filter({ visible: true })).toContainText(
      "Sent to Watershed Science. The new items are unpublished drafts in Canvas.",
    );

    let state = await canvasState(page);
    expect(state.pages).toHaveLength(1);
    expect(state.pages[0].title).toBe("E2E Canvas lesson");
    expect(state.pages[0].published).toBe(false);
    expect(state.pages[0].body).toContain("/l/e2e-canvas");
    expect(state.pages[0].body).toContain("<iframe");
    expect(state.assignments).toHaveLength(1);
    expect(state.assignments[0]).toMatchObject({
      name: "E2E Canvas lesson",
      points_possible: 1,
      submission_types: ["none"],
      published: false,
    });
    expect(state.moduleItems).toEqual([{ type: "Page", page_url: "page-1", title: "E2E Canvas lesson" }]);

    const sent = page.getByTestId("canvas-send").filter({ visible: true });
    await expect(sent).toHaveCount(1);
    await expect(sent).toContainText("Watershed Science, module Week 1 · Graded");
    await expect(sent.getByRole("link", { name: /Open the Canvas page/ })).toHaveAttribute(
      "href",
      `${CANVAS}/courses/101/pages/page-1`,
    );
    await expect(sent).toContainText("No grades sent yet.");

    // An ungraded send creates a page and no gradebook column.
    await main(page).getByRole("button", { name: "Send to Canvas" }).click();
    await page.getByLabel("Canvas course").selectOption({ label: "Watershed Science (WATS 1200)" });
    await page.getByRole("radio", { name: /^Ungraded\./ }).check();
    await page.getByRole("checkbox", { name: /Publish in Canvas right away/ }).check();
    await main(page).getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByTestId("canvas-notice").filter({ visible: true })).toContainText(
      "The new items are published.",
    );
    state = await canvasState(page);
    expect(state.pages).toHaveLength(2);
    expect(state.pages[1].published).toBe(true);
    expect(state.assignments).toHaveLength(1);
    await expect(page.getByTestId("canvas-send").filter({ visible: true })).toHaveCount(2);

    // Grades: only the graded send shows on the grades screen.
    await page.getByRole("link", { name: "Grades", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Grades: E2E Canvas lesson" })).toBeVisible();
    const column = page.getByTestId("canvas-send").filter({ visible: true });
    await expect(column).toHaveCount(1);
    await column.getByRole("button", { name: /Send grades to Canvas/ }).click();
    const report = page.getByTestId("canvas-grades-report");
    await expect(report).toContainText("Canvas recorded 2 scores.");
    await expect(report).toContainText("1 learner is unfinished or waiting on a grade.");
    await expect(report).toContainText("Una Unmatched (una@canvas.test)");
    await expect(report).not.toContainText("Casey");
    await expect(column).toContainText("2 scores.");

    state = await canvasState(page);
    expect(state.grades["701"]).toEqual({ "501": { posted_grade: "1" }, "502": { posted_grade: "0" } });
  });

  test("disconnecting removes the token and keeps the record of sends", async ({ page }) => {
    await signIn(page);
    await page.getByRole("link", { name: "Canvas connection" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Disconnect Canvas" }).click();
    await expect(page.getByTestId("canvas-connected")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Connect Canvas" })).toBeVisible();

    await page.getByRole("link", { name: "Dashboard", exact: true }).click();
    await page.getByRole("link", { name: "E2E Canvas lesson", exact: true }).click();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await expect(main(page).getByRole("link", { name: "Connect your Canvas account" })).toBeVisible();
    const sent = page.getByTestId("canvas-send").filter({ visible: true });
    await expect(sent).toHaveCount(2);
    await expect(sent.getByRole("button", { name: /Send grades to Canvas/ })).toHaveCount(0);
  });

  test("the Canvas pages are closed to visitors, and only learner pages load in a frame", async ({
    page,
  }) => {
    await page.goto("/dashboard/canvas");
    await expect(page).toHaveURL(/\/signin/);
    const dashboard = await page.request.get("/signin");
    expect(dashboard.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
    const lesson = await page.request.get("/l/e2e-canvas");
    expect(lesson.headers()["content-security-policy"] ?? "").not.toContain("frame-ancestors");
    expect(lesson.headers()["x-frame-options"]).toBeUndefined();
    const trail = await page.request.get("/t/e2e-trail");
    expect(trail.headers()["x-frame-options"]).toBeUndefined();
  });
});
