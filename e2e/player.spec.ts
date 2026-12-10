import { expect, type Page, test } from "@playwright/test";

const panel = (page: Page) => page.getByRole("complementary", { name: "Lesson panel" });
const time = async (page: Page) => Number(await page.getByTestId("fake-time").textContent());

async function join(page: Page, slug: string, name: string) {
  await page.goto(`/l/${slug}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase().replace(/\W+/g, ".")}@example.com`);
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.getByTestId("fake-player")).toBeVisible();
}

const heading = (page: Page, name: string) => panel(page).getByRole("heading", { name, exact: true });
const next = (page: Page) => panel(page).getByRole("button", { name: "Continue" }).click();

test("a learner works through all eight interaction types", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/l/e2e");

  // Nothing secret reaches the browser before the learner answers.
  const html = await page.content();
  expect(html).not.toContain("E2E-SECRET");
  expect(html).not.toContain("zebrafish");

  await join(page, "e2e", "Ada Learner");
  expect(await page.content()).not.toMatch(/E2E-SECRET|zebrafish|"correct":/);
  await page.getByTestId("fake-toggle").click();

  // Poll: the video pauses, focus moves to the panel and the pause is announced.
  await expect(heading(page, "Poll")).toBeFocused();
  await expect(page.getByTestId("announcer")).toContainText("Video paused. Poll in the panel.");
  await expect(page.getByTestId("fake-player")).toHaveAttribute("data-state", "paused");
  expect(await time(page)).toBeCloseTo(1, 0);
  // Pressing play while a question is open pauses again.
  await page.getByTestId("fake-toggle").click();
  await expect(page.getByTestId("fake-player")).toHaveAttribute("data-state", "paused");
  await panel(page).getByRole("button", { name: "Vote" }).click();
  await expect(panel(page).getByRole("alert")).toContainText("Choose an answer first.");
  await panel(page).getByRole("radio", { name: "North" }).check();
  await panel(page).getByRole("button", { name: "Vote" }).click();
  await expect(panel(page).getByText("100%")).toBeVisible();
  await expect(panel(page).getByText("(your vote)")).toBeVisible();
  await next(page);

  // Multiple choice: a wrong answer shows feedback and jumps back, then a retry is offered.
  await expect(heading(page, "Multiple Choice")).toBeFocused();
  await expect(panel(page).locator(".katex")).toBeVisible();
  await expect(panel(page).getByText("2 attempts left")).toBeVisible();
  await panel(page).getByRole("radio", { name: "Volcanoes" }).check();
  await panel(page).getByRole("button", { name: "Submit" }).click();
  await expect(panel(page).getByText("Not quite")).toBeVisible();
  await expect(panel(page).getByText("Volcanoes add CO2.")).toBeVisible();
  await expect(panel(page).getByText("Watch that part again.")).toBeVisible();
  await expect(panel(page).getByText("1 attempt left")).toBeVisible();
  await next(page);
  await expect(page.getByTestId("announcer")).toContainText("Moving to 0:01");
  await expect(heading(page, "Multiple Choice")).toBeFocused();
  await panel(page).getByRole("radio", { name: "Photosynthesis" }).check();
  await panel(page).getByRole("button", { name: "Submit" }).click();
  await expect(panel(page).getByText("Correct")).toBeVisible();
  await expect(panel(page).getByText("1 of 1 point")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Try again" })).toHaveCount(0);
  await next(page);

  // Check all: two of three correct picks earn partial credit.
  await expect(heading(page, "Check All That Apply")).toBeFocused();
  await panel(page).getByRole("checkbox", { name: "Fossil fuels" }).check();
  await panel(page).getByRole("checkbox", { name: "Wildfires" }).check();
  await panel(page).getByRole("button", { name: "Submit" }).click();
  await expect(panel(page).getByText("Partly correct")).toBeVisible();
  await expect(panel(page).getByText("0.67 of 1 point")).toBeVisible();
  await next(page);

  // Fill in the blank: a wrong try, then a retry with the previous answers still filled in.
  await expect(heading(page, "Fill in the Blank")).toBeFocused();
  await panel(page).getByLabel("Blank 1 of 2").fill(" MILLION ");
  await panel(page).getByLabel("Blank 2 of 2").fill("goldfish");
  await panel(page).getByRole("button", { name: "Submit" }).click();
  await expect(panel(page).getByText("0.5 of 1 point")).toBeVisible();
  await panel(page).getByRole("button", { name: "Try again" }).click();
  await expect(panel(page).getByLabel("Blank 1 of 2")).toHaveValue(" MILLION ");
  await panel(page).getByLabel("Blank 2 of 2").fill("Zebrafish");
  await panel(page).getByRole("button", { name: "Submit" }).click();
  await expect(panel(page).getByText("1 of 1 point")).toBeVisible();
  await next(page);

  // Reflective pause: nothing to answer.
  await expect(heading(page, "Reflective Pause")).toBeFocused();
  await next(page);

  // Free response: saved for manual grading.
  await expect(heading(page, "Free Response")).toBeFocused();
  await panel(page).getByRole("textbox").fill("Plants go dormant and respiration continues.");
  await panel(page).getByRole("button", { name: "Submit" }).click();
  await expect(panel(page).getByText("Your instructor will grade this response.")).toBeVisible();
  await next(page);

  // Discussion: post first, then see the thread and reply.
  await expect(heading(page, "Discussion")).toBeFocused();
  await expect(panel(page).getByText("Post first to see what classmates wrote.")).toBeVisible();
  await panel(page).getByLabel("Your post").fill("The seasonal swing surprised me.");
  await panel(page).getByRole("button", { name: "Post", exact: true }).click();
  await expect(panel(page).getByText("The seasonal swing surprised me.")).toBeVisible();
  await panel(page).getByRole("button", { name: "Reply to your post" }).click();
  await panel(page).getByLabel("Reply to your post").fill("Adding a reply.");
  await panel(page).getByRole("button", { name: "Post reply" }).click();
  await expect(panel(page).getByText("Adding a reply.")).toBeVisible();
  await next(page);

  // Web embed.
  await expect(heading(page, "Web Embed")).toBeFocused();
  await expect(panel(page).locator('iframe[title="Example data"]')).toBeVisible();
  await next(page);

  // The lesson completes when the video ends. Free response points wait on grading.
  await expect(heading(page, "Lesson complete")).toBeVisible({ timeout: 15_000 });
  await expect(panel(page).getByText("Score: 2.67 of 6 points.")).toBeVisible();
  await expect(panel(page).getByText("3 of those points wait on your instructor")).toBeVisible();
  await expect(panel(page).getByText("8 of 8 done")).toBeVisible();

  // The result survives a reload.
  await page.reload();
  await expect(heading(page, "Lesson complete")).toBeVisible();
  await expect(panel(page).getByText("Score: 2.67 of 6 points.")).toBeVisible();

  // A retake starts over with a score of zero.
  await panel(page).getByRole("button", { name: "Retake lesson" }).click();
  await expect(panel(page).getByText("0 of 8 done · 0 of 6 points")).toBeVisible();
  await expect(heading(page, "Lesson complete")).toHaveCount(0);
});

test("skipping ahead and speed changes are sent back when the lesson blocks them", async ({ page }) => {
  await join(page, "e2e", "Sam Skipper");
  await page.getByTestId("fake-seek").fill("9");
  await page.getByTestId("fake-seek-go").click();
  await expect(page.getByTestId("announcer")).toContainText("Skipping ahead is turned off");
  expect(await time(page)).toBeLessThan(1);

  await page.getByTestId("fake-rate").click();
  await expect(page.getByTestId("announcer")).toContainText("Playback speed is locked");
  await expect(page.getByTestId("fake-player")).toHaveAttribute("data-rate", "1");
});

test("progress resumes after a reload", async ({ page }) => {
  await join(page, "e2e", "Rae Resume");
  await page.getByTestId("fake-toggle").click();
  await expect(heading(page, "Poll")).toBeFocused();
  await panel(page).getByRole("radio", { name: "South" }).check();
  await panel(page).getByRole("button", { name: "Vote" }).click();
  await next(page);
  await expect(heading(page, "Multiple Choice")).toBeFocused();

  await page.reload();
  // Same learner, no join form. The save of the pause point is in flight when the page reloads,
  // so the question is either open already or opens as soon as playback reaches it again.
  await expect(page.getByTestId("fake-player")).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveCount(0);
  if (!(await heading(page, "Multiple Choice").isVisible())) await page.getByTestId("fake-toggle").click();
  await expect(heading(page, "Multiple Choice")).toBeVisible();
  expect(await time(page)).toBeCloseTo(2, 0);
  await panel(page).getByRole("radio", { name: "Photosynthesis" }).check();
  await panel(page).getByRole("button", { name: "Submit" }).click();
  await expect(panel(page).getByText("Correct")).toBeVisible();
  await next(page);
  await expect(panel(page).getByText("2 of 8 done · 1 of 6 points")).toBeVisible();
});

test("stitched clips play in order with trim, and an attempt limit holds", async ({ page }) => {
  await join(page, "e2e-clips", "Cleo Clips");
  await expect(page.getByTestId("fake-player")).toContainText("clip-0");
  expect(await time(page)).toBeCloseTo(1, 0);
  await page.getByTestId("fake-toggle").click();

  // The first clip ends at its trim point and the second clip starts on its own.
  await expect(page.getByTestId("fake-player")).toContainText("clip-1", { timeout: 10_000 });
  await expect(heading(page, "Multiple Choice")).toBeFocused();
  await panel(page).getByRole("radio", { name: "Wrong" }).check();
  await panel(page).getByRole("button", { name: "Submit" }).click();
  await expect(panel(page).getByText("Not quite")).toBeVisible();
  await expect(panel(page).getByText("0 attempts left")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Try again" })).toHaveCount(0);
  await next(page);

  await expect(heading(page, "Lesson complete")).toBeVisible({ timeout: 10_000 });
  await expect(panel(page).getByText("Score: 0 of 1 points.")).toBeVisible();
  // Retakes are off for this lesson.
  await expect(panel(page).getByRole("button", { name: "Retake lesson" })).toHaveCount(0);
});

test("draft lessons are hidden from learners", async ({ page }) => {
  await page.goto("/l/e2e-draft");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("dragging to the end of the video does not finish a lesson that blocks skipping", async ({ page }) => {
  await join(page, "e2e", "Edge Dragger");
  // Jump straight to the last moment, then play: the player reports its end at once.
  await page.getByTestId("fake-seek").fill("10");
  await page.getByTestId("fake-seek-go").click();
  await page.getByTestId("fake-toggle").click();
  await expect(page.getByTestId("announcer")).toContainText("Skipping ahead is turned off");
  await expect(panel(page).getByText("Lesson complete")).toHaveCount(0);
  expect(await time(page)).toBeLessThan(3);
});

test("the next person on a shared computer can start as themselves", async ({ page }) => {
  await join(page, "e2e", "First Person");
  await panel(page).getByRole("button", { name: "Not First Person? Start as someone else" }).click();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Your name")).toBeVisible();
});

test("moving the scrubber while a question is open does not skip ahead", async ({ page }) => {
  await join(page, "e2e", "Open Dragger");
  await page.getByTestId("fake-toggle").click();
  await expect(heading(page, "Poll")).toBeVisible();
  await page.getByTestId("fake-seek").fill("9");
  await page.getByTestId("fake-seek-go").click();
  await page.getByTestId("fake-toggle").click();
  await expect(page.getByTestId("fake-player")).toHaveAttribute("data-state", "paused");
  await expect.poll(() => time(page)).toBeLessThan(2);
  // Answering resumes from the question, not from where the scrubber was left.
  await page.getByTestId("fake-seek-go").click();
  await panel(page).getByRole("radio", { name: "North" }).check();
  await panel(page).getByRole("button", { name: "Vote" }).click();
  await next(page);
  await expect(heading(page, "Multiple Choice")).toBeVisible();
  expect(await time(page)).toBeLessThan(3);
});
