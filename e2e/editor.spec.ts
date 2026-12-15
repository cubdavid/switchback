import { readFile, rm } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { E2E_INSTRUCTOR, MAGIC_LINK_FILE } from "../playwright.config";
import { h5pInteractiveVideo, h5pOtherType } from "./support/h5p";

async function signIn(page: Page) {
  await rm(MAGIC_LINK_FILE, { force: true });
  await page.goto("/signin");
  await page.getByLabel("Email").fill(E2E_INSTRUCTOR);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await readFile(MAGIC_LINK_FILE, "utf8"));
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();
}

async function createLesson(page: Page, title: string) {
  await page.getByRole("button", { name: "New lesson" }).click();
  await page.getByLabel("Lesson title").fill(title);
  await page.getByLabel("YouTube or Vimeo address").fill("https://youtu.be/dQw4w9WgXcQ");
  await page.getByRole("button", { name: "Create lesson" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByTestId("fake-player")).toBeVisible();
}

async function seekVideo(page: Page, seconds: number) {
  await page.getByTestId("fake-seek").fill(String(seconds));
  await page.getByTestId("fake-seek-go").click();
}

const alert = (page: Page) => page.locator("main").getByRole("alert");
const notice = (page: Page) => page.getByTestId("editor-notice");
const saveStatus = (page: Page) => page.getByTestId("save-status");

test("an instructor builds, publishes and previews a lesson", async ({ page }) => {
  await signIn(page);
  const title = `Watershed basics ${Date.now()}`;
  await createLesson(page, title);

  // A bad address is refused with a plain message.
  await page.getByLabel("Add another video (YouTube or Vimeo address)").fill("https://example.com/video");
  await page.getByRole("button", { name: "Add video part" }).click();
  await expect(alert(page)).toContainText(/YouTube or Vimeo/);

  // Multiple choice at 0:30.
  await seekVideo(page, 30);
  await expect(page.getByRole("button", { name: "Add at 0:30" })).toBeVisible();
  await page.getByLabel("Type", { exact: true }).selectOption("MULTIPLE_CHOICE");
  await page.getByRole("button", { name: "Add at 0:30" }).click();
  await expect(page.getByRole("heading", { name: "New Multiple Choice" })).toBeFocused();

  // Saving an empty question explains what is missing.
  await page.getByRole("button", { name: "Add to lesson" }).click();
  await expect(alert(page)).toBeVisible();

  await page.getByRole("textbox", { name: "Question" }).fill("Where does a watershed drain?");
  await page.getByRole("textbox", { name: "Choice 1", exact: true }).fill("To a shared outlet");
  await page.getByRole("textbox", { name: "Choice 2", exact: true }).fill("To the nearest road");
  await page.getByRole("radio", { name: "Correct answer: choice 1" }).check();
  await page
    .getByLabel("Feedback when a learner picks choice 2")
    .pressSequentially("Roads do not set the boundary.");
  await page.getByRole("button", { name: "Add to lesson" }).click();
  await expect(notice(page)).toContainText("Interaction added.");
  await expect(page.getByRole("heading", { name: "Edit Multiple Choice" })).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "Where does a watershed drain?" });
  await expect(row).toContainText("0:30");

  // Move the marker with the keyboard.
  const marker = page.getByRole("slider", { name: /Marker 1: Multiple Choice/ });
  await marker.focus();
  await marker.press("ArrowRight");
  await expect(marker).toHaveAttribute("aria-valuetext", "0:31");
  await expect(row).toContainText("0:31");

  // Drag the marker with the pointer.
  const bar = await page.getByTestId("timeline").boundingBox();
  const box = await marker.boundingBox();
  if (!bar || !box) throw new Error("timeline not laid out");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width * 0.1, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(marker).toHaveAttribute("aria-valuetext", "1:00");
  await expect(row).toContainText("1:00");

  // Fill in the blank with the bracket syntax.
  await page.getByRole("button", { name: "Close" }).click();
  await seekVideo(page, 90);
  await page.getByLabel("Type", { exact: true }).selectOption("FILL_BLANK");
  await page.getByRole("button", { name: "Add at 1:30" }).click();
  await page.getByRole("textbox", { name: "Question" }).fill("Complete the sentence.");
  await page
    .getByLabel("Sentence with blanks")
    .fill("Rain that soaks in becomes [groundwater|ground water].");
  await page.getByRole("button", { name: "Add to lesson" }).click();
  await expect(notice(page)).toContainText("Interaction added.");
  await expect(page.getByLabel("Sentence with blanks")).toHaveValue(
    "Rain that soaks in becomes [groundwater|ground water].",
  );
  await page.getByRole("button", { name: "Close" }).click();

  // Trim and a skipped part.
  await page.getByLabel("Start playing at").fill("0:05");
  await page.getByLabel("Stop playing at").fill("5:00");
  await page.getByRole("button", { name: "Add a part to skip" }).click();
  await page.getByLabel("Skip 1 from").fill("2:00");
  await page.getByLabel("Skip 1 to").fill("2:30");
  await page.getByLabel("Skip 1 to").blur();
  // No Save button: the editor saves by itself and says so.
  await expect(saveStatus(page)).toHaveText("All changes saved");

  // A trim that cuts off an interaction is refused, and the status says why.
  await page.getByLabel("Stop playing at").fill("0:40");
  await page.getByLabel("Stop playing at").blur();
  await expect(saveStatus(page)).toContainText("Not saved.");
  await page.getByLabel("Stop playing at").fill("5:00");
  await page.getByLabel("Stop playing at").blur();
  await expect(saveStatus(page)).toHaveText("All changes saved");
  // The saved trim survives a reload.
  await page.reload();
  await expect(page.getByLabel("Start playing at")).toHaveValue("0:05");
  await expect(page.getByLabel("Skip 1 from")).toHaveValue("2:00");

  // Captions.
  await page.getByLabel("Caption file").setInputFiles({
    name: "captions.vtt",
    mimeType: "text/vtt",
    buffer: Buffer.from(
      "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nA watershed is an area of land.\n\n00:00:04.000 --> 00:00:08.000\nWater in it drains to one outlet.\n",
    ),
  });
  await page.getByRole("button", { name: "Upload captions" }).click();
  await expect(page.getByText("English (en), 2 lines")).toBeVisible();

  // Settings. The skip-ahead block is labelled best-effort.
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText(/best-effort on YouTube and Vimeo/).first()).toBeVisible();
  await page.getByLabel("Description (learners see this under the title)").fill("How water moves.");
  await page.getByLabel("Let learners skip ahead").check();
  await expect(saveStatus(page)).toHaveText("All changes saved");

  // Share.
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("button", { name: "Publish lesson" }).click();
  await expect(page.getByText("This lesson is published.")).toBeVisible();
  await expect(page.getByLabel("Share link")).toHaveValue(/\/l\/[\w-]+$/);
  await expect(page.getByLabel("Embed code for a Canvas page")).toHaveValue(/<iframe src="http/);

  // Everything is still there after a reload.
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: "Complete the sentence." })).toContainText(
    "1:30",
  );
  await expect(page.getByLabel("Start playing at")).toHaveValue("0:05");
  await expect(page.getByText("English (en), 2 lines")).toBeVisible();

  // Preview as a learner. The question shows at its time and grades on the server.
  await page.getByRole("button", { name: "Preview as learner" }).click();
  await expect(page).toHaveURL(/\/l\//);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByText("How water moves.")).toBeVisible();
  await page.getByRole("button", { name: "Start lesson" }).click();
  await seekVideo(page, 59.5);
  await page.getByTestId("fake-toggle").click();
  const panel = page.getByRole("complementary", { name: "Lesson panel" });
  await expect(panel.getByText("Where does a watershed drain?")).toBeVisible();
  await panel.getByRole("radio", { name: "To the nearest road" }).check();
  await panel.getByRole("button", { name: "Submit" }).click();
  await expect(panel.getByText("Roads do not set the boundary.")).toBeVisible();

  // The preview does not count as a learner on the dashboard.
  await page.goto("/dashboard");
  const lessonRow = page.getByRole("listitem").filter({ hasText: title });
  await expect(lessonRow).toContainText("2 interactions");
  await expect(lessonRow).not.toContainText("1 learner");
});

test("folders, copies, the colleague copy link and removal", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  const stamp = Date.now();
  const title = `Soil horizons ${stamp}`;
  const folder = `Unit ${stamp}`;
  await createLesson(page, title);

  // A copy link for a colleague.
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("button", { name: "Create a copy link" }).click();
  const copyLink = await page.getByLabel("Copy link").inputValue();
  expect(copyLink).toMatch(/\/copy\/[\w-]{20,}$/);
  await page.goto(copyLink);
  await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  await page.getByRole("button", { name: "Add a copy to my lessons" }).click();
  await expect(page).toHaveURL(/\/dashboard\/lessons\//);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  // Folders on the dashboard.
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByLabel("Folder name").fill(folder);
  await page.getByRole("button", { name: "Create folder" }).click();
  await expect(page.getByRole("heading", { name: folder })).toBeVisible();
  const section = page.getByRole("region", { name: folder });
  // Next.js keeps the page before this one hidden in the document, so look in the visible one.
  const more = (name: string) =>
    page
      .locator("main:visible")
      .getByRole("button", { name: `More for ${name}`, exact: true })
      .first();

  // Move with the menu (the keyboard and touch way).
  await more(title).click();
  await page.getByRole("menuitem", { name: folder, exact: true }).click();
  await expect(section.getByRole("link", { name: title, exact: true })).toHaveCount(1);
  await expect(page.getByTestId("dashboard-notice")).toContainText(`Moved ${title} to ${folder}.`);

  // Move by dragging: the other copy of the lesson goes onto the folder.
  const row = page
    .getByRole("region", { name: "Not in a folder" })
    .getByTestId("lesson-row")
    .filter({ hasText: title });
  // Real mouse steps: a browser starts a drag only after the pointer has moved a little.
  // The test database holds lessons from many runs. A tall window shows the row and the folder at once.
  await page.setViewportSize({ width: 1280, height: 30_000 });
  await row.first().scrollIntoViewIfNeeded();
  const from = (await row.first().boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + from.height / 2 - 10, { steps: 5 });
  const to = (await section.boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + 24, { steps: 10 });
  await page.mouse.up();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(section.getByRole("link", { name: title, exact: true })).toHaveCount(2);

  // A folder closes and opens like an accordion, and the choice survives a reload.
  const toggle = section.getByRole("button", { name: new RegExp(`^${folder}`) });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(section.getByRole("link", { name: title, exact: true })).toHaveCount(0);
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(section.getByRole("link", { name: title, exact: true })).toHaveCount(2);

  // Export a lesson to a file, then import the file as a new draft.
  await more(title).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "Export to a file" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^soil-horizons-\d+\.switchback\.json$/);
  const exported = await readFile(await download.path(), "utf8");
  expect(JSON.parse(exported)).toMatchObject({ kind: "switchback-lesson", version: 1, lesson: { title } });
  expect(exported).not.toMatch(/learner|shareSlug|copyToken|ownerId/i);
  const renamed = exported.replace(title, `Imported ${title}`);
  await page.getByTestId("import-file").setInputFiles({
    name: "lesson.switchback.json",
    mimeType: "application/json",
    buffer: Buffer.from(renamed),
  });
  await expect(page.getByRole("heading", { level: 1, name: `Imported ${title}` })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
  // A file that is not a lesson is refused with a plain message.
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();
  await page.getByTestId("import-file").setInputFiles({
    name: "notes.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"hello":"world"}'),
  });
  await expect(alert(page)).toContainText("This is not a Switchback lesson file.");

  // Copy and remove.
  await more(title).click();
  await page.getByRole("menuitem", { name: "Copy", exact: true }).click();
  await expect(page.getByRole("link", { name: `Copy of ${title}`, exact: true })).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await more(`Copy of ${title}`).click();
  await page.getByRole("menuitem", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("link", { name: `Copy of ${title}`, exact: true })).toHaveCount(0);

  // A turned-off or made-up copy link shows a plain message.
  await page.goto("/copy/not-a-real-token-0000000000000000");
  await expect(page.getByText("This copy link is not valid or was turned off.")).toBeVisible();
});

test("the editor is closed to visitors who are not signed in", async ({ page }) => {
  await page.goto("/dashboard/lessons/anything");
  await expect(page).toHaveURL(/\/signin/);
});

test("the Dashboard button is on every instructor page and on learner pages for the instructor", async ({
  page,
  browser,
}) => {
  await signIn(page);
  for (const path of ["/dashboard", "/dashboard/canvas", "/dashboard/lti", "/dashboard/data"]) {
    await page.goto(path);
    await expect(page.locator("header:visible").getByTestId("dashboard-button")).toBeVisible();
  }
  // A learner page opened by the signed-in instructor has the same way home.
  for (const path of ["/l/e2e", "/t/e2e-trail", "/privacy"]) {
    await page.goto(path);
    await expect(page.locator("header:visible").getByTestId("dashboard-button")).toBeVisible();
  }
  await page.goto("/l/e2e");
  await page.locator("header:visible").getByTestId("dashboard-button").click();
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();

  // A learner never sees it.
  const context = await browser.newContext();
  const learner = await context.newPage();
  await learner.goto("/l/e2e");
  await expect(learner.getByLabel("Your name")).toBeVisible();
  await expect(learner.getByTestId("dashboard-button")).toHaveCount(0);
  await context.close();
});

test("closing a question with a change the server refuses asks first", async ({ page }) => {
  await signIn(page);
  await createLesson(page, `Leave guard ${Date.now()}`);
  await page.getByLabel("Type", { exact: true }).selectOption("MULTIPLE_CHOICE");
  await page.getByRole("button", { name: /^Add at / }).click();
  await page.getByRole("textbox", { name: "Question" }).fill("Which way does water run?");
  await page.getByRole("textbox", { name: "Choice 1", exact: true }).fill("Downhill");
  await page.getByRole("textbox", { name: "Choice 2", exact: true }).fill("Uphill");
  await page.getByRole("radio", { name: "Correct answer: choice 1" }).check();
  await page.getByRole("button", { name: "Add to lesson" }).click();
  await expect(page.getByRole("heading", { name: "Edit Multiple Choice" })).toBeVisible();

  // An empty choice does not pass. Done comes before the save timer, and the editor still asks.
  await page.getByRole("textbox", { name: "Choice 2", exact: true }).fill("");
  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    void dialog.dismiss();
  });
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect.poll(() => asked).toContain("not saved");
  await expect(page.getByRole("heading", { name: "Edit Multiple Choice" })).toBeVisible();
  await expect(saveStatus(page)).toHaveAttribute("data-state", "error");

  // Fixing the field saves, and Done closes without a question.
  await page.getByRole("textbox", { name: "Choice 2", exact: true }).fill("Sideways");
  await expect(saveStatus(page)).toHaveText("All changes saved");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Edit Multiple Choice" })).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "Which way does water run?" })).toBeVisible();
});

test("an H5P Interactive Video imports as a draft and lists what did not come over", async ({ page }) => {
  await signIn(page);
  const title = `H5P soil ${Date.now()}`;
  await page.getByTestId("import-file").setInputFiles({
    name: "soil.h5p",
    mimeType: "application/zip",
    buffer: h5pInteractiveVideo(title),
  });
  const report = page.getByTestId("import-report");
  await expect(report.getByRole("heading")).toContainText(title);
  await expect(report.getByRole("heading")).toBeFocused();
  await expect(report).toContainText("1 part of the H5P file did not come over");
  await expect(report.getByRole("listitem")).toHaveText([
    "Sort the horizons at 1:00: Switchback has no matching question type.",
  ]);
  await report.getByRole("link", { name: "Open the lesson" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
  const rows = page.locator("main:visible ol").getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("0:12");
  await expect(rows.nth(0)).toContainText("Which layer holds the most roots?");
  await expect(rows.nth(1)).toContainText("Fill in the Blank");
  await expect(rows.nth(2)).toContainText("Clay drains fast.");
  // The blank kept its two accepted answers.
  await rows.nth(1).getByRole("button").click();
  await expect(page.getByRole("heading", { name: "Edit Fill in the Blank" })).toBeVisible();
  await expect(page.locator("main:visible textarea").first()).toHaveValue("Water runs [downhill|down].");

  // Another H5P type is refused by name.
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();
  // The list is still on the dashboard, for rebuilding the missing part.
  await expect(page.locator("main:visible").getByTestId("import-report")).toContainText("Sort the horizons");
  await page.getByTestId("import-file").setInputFiles({
    name: "slides.h5p",
    mimeType: "application/zip",
    buffer: h5pOtherType(),
  });
  await expect(alert(page)).toContainText(
    "This H5P file is CoursePresentation. Switchback imports the Interactive Video type only.",
  );
});
