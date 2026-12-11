import { expect, type Page, test } from "@playwright/test";

const time = async (page: Page) => Number(await page.getByTestId("fake-time").textContent());

async function join(page: Page, slug: string, name: string) {
  await page.goto(`/l/${slug}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase().replace(/\W+/g, ".")}@example.com`);
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.getByTestId("fake-player")).toBeVisible();
}

const lines = (page: Page) => page.getByTestId("transcript-list").getByRole("button");

test("a learner turns on captions, searches the transcript and jumps to a line", async ({ page }) => {
  await join(page, "e2e-captions", "Cora Captions");

  // Captions are off until the learner asks. They show under the video, never on top of it.
  const captions = page.getByRole("button", { name: "Captions under the video" });
  await expect(captions).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("caption-line")).toHaveCount(0);
  await captions.click();
  await expect(captions).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("caption-line")).toHaveText("Welcome to watershed science.");
  const player = await page.getByTestId("fake-player").boundingBox();
  const line = await page.getByTestId("caption-line").boundingBox();
  expect(line!.y).toBeGreaterThanOrEqual(player!.y + player!.height);

  // The transcript opens on request and lists every line.
  const toggle = page.getByRole("button", { name: "Show transcript" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(page.getByRole("heading", { name: "Transcript" })).toBeVisible();
  await expect(lines(page)).toHaveCount(5);
  await expect(lines(page).first()).toHaveAttribute("aria-current", "true");

  // Search ignores case and accents and marks the match.
  const search = page.getByLabel("Search the transcript");
  await search.fill("zebra");
  await expect(page.getByTestId("transcript-status")).toHaveText("No lines match.");
  await search.fill("CAFE");
  await expect(page.getByTestId("transcript-status")).toHaveText("1 line matches.");
  await expect(lines(page)).toHaveCount(1);
  await expect(page.getByTestId("transcript-list").locator("mark")).toHaveText("café");

  // Picking a line moves the video, by keyboard.
  await lines(page).first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("transcript-note")).toHaveText("Video moved to 1 minute 0 seconds.");
  expect(await time(page)).toBeCloseTo(60, 0);
  await expect(page.getByTestId("caption-line")).toHaveText("A café by the river depends on clean water.");
  await search.fill("");
  await expect(lines(page)).toHaveCount(5);
  await expect(lines(page).nth(3)).toHaveAttribute("aria-current", "true");

  // A second language.
  await page.getByLabel("Language").selectOption("es");
  await expect(lines(page)).toHaveCount(2);
  await expect(lines(page).first()).toContainText("Bienvenidos");
  await expect(page.getByTestId("transcript-list")).toHaveAttribute("lang", "es");

  // The caption choice is remembered on the next visit.
  await page.reload();
  await expect(page.getByTestId("caption-line")).toBeVisible();
});

test("the transcript follows the skip-ahead rule", async ({ page }) => {
  await join(page, "e2e-ai", "Sam Skipper");
  await page.getByRole("button", { name: "Show transcript" }).click();
  await lines(page).last().click();
  await expect(page.getByTestId("transcript-note")).toContainText("Skipping ahead is turned off");
  expect(await time(page)).toBeLessThan(1);
});

test("captions and the transcript stay hidden when the instructor turns them off", async ({ page }) => {
  await join(page, "e2e-captions-off", "Olive Off");
  await expect(page.getByTestId("transcript-panel")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show transcript" })).toHaveCount(0);
});
