import { readFile, rm } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { E2E_INSTRUCTOR, FAKE_AI_PORT, MAGIC_LINK_FILE } from "../playwright.config";

const AI = `http://localhost:${FAKE_AI_PORT}`;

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
const drafts = (page: Page) =>
  page
    .getByTestId("ai-draft-list")
    .getByRole("listitem")
    .filter({ hasText: /^Draft \d/ });

async function openAi(page: Page, lesson: string) {
  await page.getByRole("link", { name: lesson, exact: true }).click();
  await page.getByRole("button", { name: "AI drafts", exact: true }).click();
  await expect(main(page).getByRole("heading", { name: "AI question drafts" })).toBeVisible();
}

test.describe.serial("AI question drafts", () => {
  test("a lesson with no captions explains what to do", async ({ page }) => {
    await signIn(page);
    await openAi(page, "E2E Canvas lesson");
    await expect(page.getByTestId("ai-no-captions")).toContainText("no captions yet");
    await expect(page.getByRole("button", { name: "Copy the prompt" })).toHaveCount(0);
  });

  test("the copy and paste path: prompt, import, review, add and discard", async ({ page }) => {
    await signIn(page);
    await openAi(page, "E2E AI lesson");

    // The prompt holds the transcript and the options.
    await page.getByLabel(/Number of questions/).fill("2");
    await page.getByLabel("Focus (optional)").fill("groundwater");
    await page.getByRole("button", { name: "Copy the prompt" }).click();
    const prompt = page.getByLabel("The prompt");
    await expect(prompt).toHaveValue(/Write 2 questions/);
    await expect(prompt).toHaveValue(/groundwater feeds the stream/);
    await expect(prompt).toHaveValue(/focus on: groundwater/);
    await expect(prompt).toHaveValue(/already has these questions/);

    // Text with no questions is refused beside the button.
    await page.getByLabel("Claude's answer").fill("Sorry, here is a poem instead.");
    await page.getByRole("button", { name: "Import drafts" }).click();
    await expect(page.getByTestId("ai-paste-note")).toContainText("No questions found");

    // A pasted answer with a code fence, one good question, one bad one and a script tag.
    const answer = {
      questions: [
        {
          video: 1,
          time: "0:50",
          type: "multiple_choice",
          question: "What is a watershed? <script>window.hacked = 1</script>",
          choices: [
            { text: "Land that drains to one stream", correct: true },
            { text: "A shed for water tanks", correct: false, feedback: "Not a building." },
          ],
          explanation: "The video defines it at the start.",
        },
        { video: 1, time: "0:55", type: "free_response", question: "Describe your watershed." },
        { video: 3, time: "0:10", type: "free_response", question: "Wrong video." },
      ],
    };
    await page
      .getByLabel("Claude's answer")
      .fill("Here you go:\n```json\n" + JSON.stringify(answer) + "\n```");
    await page.getByRole("button", { name: "Import drafts" }).click();
    await expect(page.getByTestId("ai-paste-note")).toContainText("2 drafts added");
    await expect(page.getByTestId("ai-paste-note")).toContainText("1 left out");
    await expect(drafts(page)).toHaveCount(2);
    await expect(drafts(page).first()).toContainText("Multiple Choice");
    await expect(drafts(page).first()).toContainText("at 0:50");
    await expect(drafts(page).first()).toContainText("<script>");
    expect(await page.evaluate(() => (window as { hacked?: number }).hacked)).toBeUndefined();

    // Learners see nothing yet.
    const before = await page.request.get("/l/e2e-ai");
    expect(await before.text()).not.toContain("What is a watershed");

    // Discard one, add the other. Drafts survive a reload until then.
    await page.getByRole("button", { name: "Discard: draft 2" }).click();
    await expect(page.getByTestId("ai-list-note")).toContainText("Draft discarded");
    // The list is the same after a visit to another section.
    await page.getByRole("button", { name: "Build", exact: true }).click();
    await page.getByRole("button", { name: "AI drafts", exact: true }).click();
    await expect(drafts(page)).toHaveCount(1);
    await page.reload();
    await page.getByRole("button", { name: "AI drafts", exact: true }).click();
    await expect(drafts(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Add and edit: draft 1" }).click();

    // "Add and edit" lands in Build with the question open.
    await expect(main(page).getByRole("heading", { name: "Edit Multiple Choice" })).toBeVisible();
    await page.getByRole("button", { name: "AI drafts", exact: true }).click();
    await expect(main(page).getByText("No drafts are waiting.")).toBeVisible();
  });

  test("the one-click path drafts through the API and stops at the daily limit", async ({ page }) => {
    test.setTimeout(60_000);
    await signIn(page);
    await openAi(page, "E2E AI lesson");

    await page.getByRole("button", { name: "Draft questions" }).click();
    await expect(page.getByTestId("ai-api-note")).toContainText("2 drafts added");
    await expect(page.getByTestId("ai-api-note")).toContainText("1 left out");
    await expect(drafts(page)).toHaveCount(2);

    // The request carried the model, the transcript and no learner data.
    const state = await (await page.request.get(`${AI}/_state`)).json();
    expect(state.calls).toBe(1);
    expect(state.last.model).toBe("claude-opus-5-5");
    expect(state.last.fallbacks).toBe("default");
    expect(JSON.stringify(state.last.messages)).toContain("groundwater feeds the stream");
    expect(JSON.stringify(state.last)).not.toContain("@");

    await page.getByRole("button", { name: "Add to lesson: draft 1" }).click();
    await expect(page.getByTestId("ai-list-note")).toContainText("Question added to the lesson at 0:40");
    await expect(drafts(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Build", exact: true }).click();
    await expect(main(page).getByText("Where does most stream water come from")).toBeVisible();

    // Second run works. The third meets the limit of two set for the tests.
    await page.getByRole("button", { name: "AI drafts", exact: true }).click();
    await page.getByRole("button", { name: "Draft questions" }).click();
    await expect(page.getByTestId("ai-api-note")).toContainText("2 drafts added");
    await page.getByRole("button", { name: "Draft questions" }).click();
    await expect(page.getByTestId("ai-api-note")).toContainText("limit of 2");
    expect((await (await page.request.get(`${AI}/_state`)).json()).calls).toBe(2);
  });
});
