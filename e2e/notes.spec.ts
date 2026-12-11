import { readFile, rm } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { E2E_INSTRUCTOR, FAKE_AI_PORT, MAGIC_LINK_FILE, TEST_DB } from "../playwright.config";

const AI = `http://localhost:${FAKE_AI_PORT}`;
const main = (page: Page) => page.locator("main:visible");
const notes = (page: Page) => page.getByTestId("notes-panel");
const noteList = (page: Page) => page.getByTestId("notes-list").locator("> li");

async function signIn(page: Page) {
  await rm(MAGIC_LINK_FILE, { force: true });
  await page.goto("/signin");
  await page.getByLabel("Email").fill(E2E_INSTRUCTOR);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await readFile(MAGIC_LINK_FILE, "utf8"));
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();
}

async function join(page: Page, slug: string, name: string) {
  await page.goto(`/l/${slug}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase().replace(/\W+/g, ".")}@notes.example.com`);
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.getByTestId("fake-player")).toBeVisible();
  await expect(notes(page)).toBeVisible();
}

/** A second learner in a separate browser profile. */
async function learner(browser: Browser, slug: string, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await join(page, slug, name);
  return page;
}

async function seek(page: Page, sec: number) {
  await page.getByTestId("fake-seek").fill(String(sec));
  await page.getByTestId("fake-seek-go").click();
}

async function post(page: Page, text: string, question = false) {
  await page.getByLabel("Add a note at the current video time").fill(text);
  if (question) await page.getByLabel("This is a question").check();
  await page.getByRole("button", { name: "Post note" }).click();
}

async function openNotesAdmin(page: Page, lesson: string) {
  await page.getByRole("link", { name: lesson, exact: true }).click();
  await page.getByRole("button", { name: "Class notes", exact: true }).click();
  await expect(page.getByTestId("notes-admin")).toBeVisible();
}

test.describe.serial("class notes", () => {
  test("learners post, reply, upvote and mention, and earn the points", async ({ page, browser }) => {
    test.setTimeout(90_000);
    await join(page, "e2e-notes", "Mia Gonzalez");
    await expect(notes(page).getByRole("heading", { name: "Class notes (0)" })).toBeVisible();
    await expect(page.getByTestId("notes-progress")).toContainText("Worth 5 points");
    await expect(page.getByTestId("notes-progress")).toContainText("So far: 0 notes and 0 replies.");

    // The panel sits under the video, never on top of it.
    const player = await page.getByTestId("fake-player").boundingBox();
    const panel = await notes(page).boundingBox();
    expect(panel!.y).toBeGreaterThanOrEqual(player!.y + player!.height);

    // A question pinned to the current time.
    await seek(page, 42);
    await post(page, "Why does groundwater keep the stream flowing?", true);
    await expect(page.getByTestId("notes-status")).toHaveText("Posted at 42 seconds.");
    await expect(noteList(page)).toHaveCount(1);
    await expect(noteList(page).first()).toContainText("Mia G. (you)");
    await expect(noteList(page).first()).toContainText("Question");
    await expect(page.getByLabel("Add a note at the current video time")).toHaveValue("");

    // Posting again right away is refused.
    await post(page, "Too fast");
    await expect(page.getByTestId("notes-error")).toContainText("Wait a few seconds");

    // A classmate sees a first name and last initial, never the full name.
    const noah = await learner(browser, "e2e-notes", "Noah Whitaker");
    await expect(noteList(noah)).toHaveCount(1);
    await expect(noteList(noah).first()).toContainText("Mia G.");
    await expect(noah.locator("body")).not.toContainText("Gonzalez");

    // Upvote, with the pressed state.
    const upvote = noah.getByRole("button", { name: /Upvote \(\d\): note from Mia G\./ });
    await expect(upvote).toHaveAttribute("aria-pressed", "false");
    await upvote.click();
    await expect(noah.getByTestId("notes-status")).toHaveText("Upvoted.");
    await expect(upvote).toHaveAttribute("aria-pressed", "true");
    await expect(upvote).toContainText("1");

    // Reply, then a note that mentions the classmate through the picker.
    await noah.getByRole("button", { name: "Reply to Mia G." }).click();
    await noah
      .getByLabel("Your reply to Mia G.")
      .fill("It seeps in from the banks. My email is noah@notes.example.com");
    await noah.getByRole("button", { name: "Post reply" }).click();
    await expect(noah.getByTestId("notes-status")).toHaveText("Reply posted.");
    await noah.waitForTimeout(3200);
    await seek(noah, 15);
    await noah.getByLabel("Mention a classmate").selectOption("Mia G.");
    await noah.getByRole("button", { name: "Insert mention" }).click();
    await expect(noah.getByLabel("Add a note at the current video time")).toHaveValue("@Mia G. ");
    await noah.getByLabel("Add a note at the current video time").pressSequentially("good question");
    await noah.getByRole("button", { name: "Post note" }).click();
    await expect(noteList(noah)).toHaveCount(2);
    // Notes are listed in video order: 0:15 comes before 0:42.
    await expect(noteList(noah).first()).toContainText("good question");
    await expect(noah.getByTestId("notes-progress")).toContainText("You earned 5 of 5 points");

    // The first learner sees the reply and the mention after a reload, and jumps to a note.
    await page.reload();
    await expect(noteList(page)).toHaveCount(2);
    await expect(noteList(page).first()).toContainText("Mentions you");
    await expect(noteList(page).nth(1)).toContainText("It seeps in from the banks");
    await expect(noteList(page).nth(1)).toContainText("1 upvote");
    await page.getByRole("button", { name: "Go to 0:15" }).click();
    await expect(page.getByTestId("notes-status")).toHaveText("Moved to 15 seconds.");
    expect(Number(await page.getByTestId("fake-time").textContent())).toBeCloseTo(15, 0);

    // Mia still owes a reply. She writes one, then deletes her own extra note.
    await page.getByRole("button", { name: "Reply to Noah W." }).click();
    await page.getByLabel("Your reply to Noah W.").fill("Thanks");
    await page.getByRole("button", { name: "Post reply" }).click();
    await expect(page.getByTestId("notes-progress")).toContainText("You earned 5 of 5 points");
    await page.waitForTimeout(3200);
    await post(page, "Scratch note");
    await expect(noteList(page)).toHaveCount(3);
    const scratch = noteList(page).filter({ hasText: "Scratch note" });
    await scratch.getByRole("button", { name: "Delete your note" }).click();
    await scratch.getByRole("button", { name: "Yes, delete" }).click();
    await expect(page.getByTestId("notes-status")).toHaveText("Deleted.");
    await expect(noteList(page)).toHaveCount(2);
    // A note that a classmate replied to has no Delete button: the reply is their work.
    await expect(
      noteList(page)
        .filter({ hasText: "Why does groundwater" })
        .getByRole("button", { name: "Delete your note" }),
    ).toHaveCount(0);
    await noah.context().close();
  });

  test("the instructor moderates, sees the points in the gradebook and gets the report", async ({ page }) => {
    test.setTimeout(120_000);
    // The one-click report shares the daily limit with question drafts. Start from zero.
    const db = new PrismaClient({ datasources: { db: { url: TEST_DB } } });
    await db.aiDraftRun.deleteMany({});
    await db.$disconnect();

    await signIn(page);
    await openNotesAdmin(page, "E2E notes lesson");
    await expect(page.getByTestId("notes-summary")).toContainText("4 posts from 2 learners, 1 question.");
    await expect(page.getByTestId("notes-summary")).toContainText("Worth 5 points for 1 note and 1 reply.");

    // Full names for the instructor, and the roster with points.
    const list = page.getByTestId("mod-list");
    await expect(list).toContainText("Mia Gonzalez");
    await expect(list).toContainText("Noah Whitaker");
    const roster = page.getByTestId("notes-roster");
    await expect(roster.getByRole("row").filter({ hasText: "Noah Whitaker" })).toContainText("5 / 5");
    await expect(page.getByTestId("notes-spots")).toContainText("0:30 to 1:00: 1 question");

    // The gradebook total holds the participation points.
    await page.goto("/dashboard");
    await page.getByRole("link", { name: "Grades for E2E notes lesson" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Grades: E2E notes lesson" })).toBeVisible();
    await expect(main(page)).toContainText("6 points possible");
    await expect(page.getByRole("row").filter({ hasText: "Noah Whitaker" })).toContainText("5 / 6");
    await page.getByRole("button", { name: "Noah Whitaker" }).click();
    await expect(page.getByRole("region", { name: "Answers from Noah Whitaker" })).toContainText(
      "Class notes: 5 / 5 of those points.",
    );

    // Hiding Noah's reply takes his points away. Showing it gives them back.
    await page.goto("/dashboard");
    await openNotesAdmin(page, "E2E notes lesson");
    await page.getByRole("button", { name: "Hide the reply from Noah Whitaker" }).click();
    await expect(page.getByTestId("notes-admin-status")).toContainText("Hidden from learners");
    await expect(page.getByTestId("mod-list")).toContainText("Hidden from learners");
    await expect(
      page.getByTestId("notes-roster").getByRole("row").filter({ hasText: "Noah Whitaker" }),
    ).toContainText("0 / 5");
    await page.getByRole("button", { name: "Show the reply from Noah Whitaker" }).click();
    await expect(
      page.getByTestId("notes-roster").getByRole("row").filter({ hasText: "Noah Whitaker" }),
    ).toContainText("5 / 5");

    // The instructor replies and removes a post.
    await page.getByRole("button", { name: "Reply to Mia Gonzalez" }).click();
    await page.getByLabel("Your reply to Mia Gonzalez").fill("Great question. See the next section.");
    await page.getByRole("button", { name: "Post reply" }).click();
    await expect(page.getByTestId("notes-admin-status")).toHaveText("Reply posted.");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Remove the reply from Mia Gonzalez" }).click();
    await expect(page.getByTestId("notes-admin-status")).toHaveText("Post removed.");
    await expect(page.getByTestId("mod-list")).not.toContainText("Thanks");

    // The free path: a prompt with the note text and no names, emails or IDs.
    await page.getByRole("button", { name: "Copy the report prompt (free)" }).click();
    const prompt = page.getByTestId("report-prompt");
    await expect(prompt).toHaveValue(/Why does groundwater keep the stream flowing/);
    await expect(prompt).toHaveValue(/QUESTION \(1 upvotes, 2 replies\)/);
    const text = await prompt.inputValue();
    for (const secret of ["Mia", "Gonzalez", "Noah", "Whitaker", "notes.example.com", "Great question"]) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain("[name]");

    // The one-click path: Claude gets the same text and the report shows on the page.
    const before = (await (await page.request.get(`${AI}/_state`)).json()).calls;
    await page.getByRole("button", { name: "Write the report with Claude" }).click();
    await expect(page.getByTestId("report-text")).toContainText("Most confusing moments");
    await expect(page.getByTestId("report-status")).toContainText("It is not saved.");
    const state = await (await page.request.get(`${AI}/_state`)).json();
    expect(state.calls).toBe(before + 1);
    expect(state.last.model).toBe("claude-opus-5-5");
    const sent = JSON.stringify(state.last);
    expect(sent).toContain("Why does groundwater keep the stream flowing");
    for (const secret of ["Mia", "Gonzalez", "Noah", "Whitaker", "notes.example.com", "@"]) {
      expect(sent).not.toContain(secret);
    }

    // A learner sees the instructor's reply marked as such.
    await join(page, "e2e-notes", "Olive Park");
    await expect(noteList(page).filter({ hasText: "Great question. See the next section." })).toContainText(
      "Instructor",
    );
  });

  test("groups keep notes apart", async ({ page, browser }) => {
    test.setTimeout(90_000);
    await signIn(page);
    await openNotesAdmin(page, "E2E notes groups");
    await expect(page.getByTestId("notes-summary")).toContainText("Notes carry no points");
    for (const name of ["Ridge", "Valley"]) {
      await page.getByLabel("New group name").fill(name);
      await page.getByRole("button", { name: "Add group" }).click();
      await expect(page.getByTestId("group-list")).toContainText(name);
    }
    await page.getByLabel("New group name").fill("ridge");
    await page.getByRole("button", { name: "Add group" }).click();
    await expect(main(page).getByRole("alert")).toContainText("already exists");

    // Each learner picks a group before they see or post anything.
    const pia = await learner(browser, "e2e-notes-groups", "Pia Ridge");
    await expect(pia.getByLabel("Add a note at the current video time")).toHaveCount(0);
    await pia.getByLabel("Pick your group to see and post notes").selectOption({ label: "Ridge" });
    await pia.getByRole("button", { name: "Join group" }).click();
    await expect(pia.getByTestId("notes-status")).toHaveText("You joined the group.");
    await post(pia, "Ridge only note");
    await expect(noteList(pia)).toHaveCount(1);

    const quinn = await learner(browser, "e2e-notes-groups", "Quinn Vale");
    await quinn.getByLabel("Pick your group to see and post notes").selectOption({ label: "Valley" });
    await quinn.getByRole("button", { name: "Join group" }).click();
    await expect(quinn.getByLabel("Add a note at the current video time")).toBeVisible();
    await expect(quinn.locator("body")).not.toContainText("Ridge only note");

    // The instructor sees every group, cannot remove a group that has notes, and moves a learner.
    await page.reload();
    await page.getByRole("button", { name: "Class notes", exact: true }).click();
    await expect(page.getByTestId("mod-list")).toContainText("Ridge only note");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Remove group Ridge" }).click();
    await expect(main(page).getByRole("alert")).toContainText("This group has notes");
    await page.getByLabel("Group for Quinn Vale", { exact: true }).selectOption({ label: "Ridge" });
    await page.getByRole("button", { name: "Save group for Quinn Vale" }).click();
    await expect(page.getByTestId("notes-admin-status")).toHaveText("Group saved for Quinn Vale.");
    await quinn.reload();
    await expect(noteList(quinn)).toHaveCount(1);
    await expect(noteList(quinn).first()).toContainText("Pia R.");
    await pia.context().close();
    await quinn.context().close();
  });
});
