import { readFile, rm } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { E2E_INSTRUCTOR, FAKE_LTI_PORT, MAGIC_LINK_FILE } from "../playwright.config";

const LMS = `http://localhost:${FAKE_LTI_PORT}`;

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
const lmsState = async (page: Page) => (await page.request.get(`${LMS}/_state`)).json();
const launch = (page: Page, params: Record<string, string>) =>
  page.goto(`${LMS}/_launch?${new URLSearchParams(params)}`);
const panel = (page: Page) => page.getByRole("complementary", { name: "Lesson panel" });

test.describe.serial("LTI 1.3", () => {
  let target = "";
  let trailTarget = "";

  test("the tool publishes its keys and settings, and only launch steps load in a frame", async ({
    page,
  }) => {
    const jwks = await page.request.get("/api/lti/jwks");
    expect(jwks.status()).toBe(200);
    const { keys } = await jwks.json();
    expect(keys.length).toBeGreaterThan(0);
    expect(keys[0]).toMatchObject({ kty: "RSA", alg: "RS256", use: "sig" });
    // The private half never leaves the server.
    expect(keys[0].d).toBeUndefined();
    expect(jwks.headers()["x-frame-options"]).toBeUndefined();

    const config = await (await page.request.get("/api/lti/config.json")).json();
    expect(config.oidc_initiation_url).toMatch(/\/api\/lti\/login$/);
    expect(config.public_jwk_url).toMatch(/\/api\/lti\/jwks$/);

    const dashboard = await page.request.get("/dashboard/lti", { maxRedirects: 0 });
    expect(dashboard.headers()["x-frame-options"]).toBe("SAMEORIGIN");
  });

  test("an instructor registers an LMS and sets the LMS email", async ({ page }) => {
    await signIn(page);
    await page.getByRole("link", { name: "LTI connection" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "LTI connection" })).toBeVisible();
    await expect(page.getByTestId("lti-platform")).toContainText("E2E LMS");
    await expect(main(page).getByText(/\/api\/lti\/config\.json$/)).toBeVisible();

    // Canvas hosted by Instructure needs a name and a client ID only.
    await page.getByLabel("LMS name").fill("Demo Canvas");
    await page.getByLabel("Client ID", { exact: true }).fill("e2e-ui-10000000000001");
    await page.getByRole("button", { name: "Register LMS" }).click();
    await expect(page.getByTestId("lti-notice-lms")).toContainText("The LMS is registered.");
    const row = page.getByTestId("lti-platform").filter({ hasText: "Demo Canvas" });
    await expect(row).toContainText("canvas.instructure.com, client ID e2e-ui-10000000000001");

    // The same LMS and client ID register once.
    await page.getByLabel("LMS name").fill("Demo Canvas again");
    await page.getByLabel("Client ID", { exact: true }).fill("e2e-ui-10000000000001");
    await page.getByRole("button", { name: "Register LMS" }).click();
    await expect(main(page).getByRole("alert")).toContainText("already registered");

    // Another LMS asks for its addresses, and plain web addresses are refused.
    await page.getByLabel("Another LMS").check();
    await page.getByLabel("LMS name").fill("Other LMS");
    await page.getByLabel("Client ID", { exact: true }).fill("e2e-ui-other");
    await page.getByLabel("Issuer", { exact: true }).fill("https://lms.example.edu");
    await page.getByLabel("Sign-in address (OIDC authorization)").fill("ftp://lms.example.edu/auth");
    await page.getByLabel("Access token address").fill("https://lms.example.edu/token");
    await page.getByLabel("Public keys address (JWKS)").fill("https://lms.example.edu/jwks");
    await page.getByRole("button", { name: "Register LMS" }).click();
    await expect(main(page).getByRole("alert")).toContainText("Enter a full https address.");

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Remove Demo Canvas" }).click();
    await expect(page.getByTestId("lti-notice-lms")).toContainText("Demo Canvas is removed.");
    await expect(page.getByTestId("lti-platform")).toHaveCount(1);

    await page.getByLabel("Your email in the LMS (optional)").fill("Prof@LMS.test");
    await page.getByRole("button", { name: "Save email" }).click();
    await expect(page.getByTestId("lti-notice-email")).toContainText("Your LMS email is saved.");
  });

  test("an instructor picks a lesson from the LMS (Deep Linking)", async ({ page }) => {
    await page.request.get(`${LMS}/_reset`);
    // A student never gets the picker.
    await launch(page, { kind: "deeplink", role: "student", sub: "stu-1", email: "prof@lms.test" });
    await expect(page.getByRole("alert")).toContainText("Only an instructor chooses");
    // An unknown email gets directions and no list.
    await launch(page, { kind: "deeplink", role: "teacher", sub: "t-9", email: "stranger@lms.test" });
    await expect(page.getByRole("alert")).toContainText("no instructor account for stranger@lms.test");

    await launch(page, { kind: "deeplink", role: "teacher", sub: "t-1", email: "prof@lms.test" });
    await expect(page.getByRole("heading", { level: 1, name: "Choose a lesson or Trail" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Trails" }).getByRole("radio")).not.toHaveCount(0);
    trailTarget = (await page.getByRole("radio", { name: /^E2E Trail \(/ }).getAttribute("value"))!;
    expect(trailTarget).toMatch(/^trail:/);
    // Drafts are not on offer.
    await expect(page.getByText("E2E draft lesson")).toHaveCount(0);
    await page.getByRole("radio", { name: /E2E LTI lesson \(4 points\)/ }).check();
    await page.getByRole("button", { name: "Add to course" }).click();
    await expect(page.getByRole("heading", { name: "Deep link received" })).toBeVisible();

    const { deepLinks } = await lmsState(page);
    expect(deepLinks).toHaveLength(1);
    expect(deepLinks[0]["https://purl.imsglobal.org/spec/lti-dl/claim/data"]).toBe("e2e-deep-link-data");
    const [item] = deepLinks[0]["https://purl.imsglobal.org/spec/lti-dl/claim/content_items"];
    expect(item).toMatchObject({
      type: "ltiResourceLink",
      title: "E2E LTI lesson",
      lineItem: { scoreMaximum: 4 },
    });
    expect(item.url).toMatch(/\/api\/lti\/launch$/);
    target = item.custom.switchback;
    expect(target).toMatch(/^lesson:/);
  });

  test("a forged or replayed launch is refused", async ({ page }) => {
    for (const tamper of ["nonce", "aud", "key"]) {
      await launch(page, { role: "student", sub: "stu-x", name: "Mallory", target, tamper });
      await expect(page.getByRole("alert")).toContainText("not able to verify this launch");
    }
    const replay = await page.request.post("/api/lti/launch", {
      form: { id_token: "a.b.c", state: "made-up-state" },
    });
    expect(replay.status()).toBe(400);
    expect(await replay.text()).toContain("expired or was already used");
    // A real launch works once. The same signed token and state are refused the second time.
    const auth = await page.request.get(
      `${LMS}/_launch?${new URLSearchParams({ role: "student", sub: "stu-replay", name: "Rae Replay", target })}`,
    );
    const html = await auth.text();
    const form = {
      id_token: /name="id_token" value="([^"]+)"/.exec(html)![1],
      state: /name="state" value="([^"]+)"/.exec(html)![1],
    };
    const first = await page.request.post("/api/lti/launch", { form, maxRedirects: 0 });
    expect(first.status()).toBe(303);
    expect(first.headers().location).toMatch(/\/l\/e2e-lti#lt=/);
    const second = await page.request.post("/api/lti/launch", { form, maxRedirects: 0 });
    expect(second.status()).toBe(400);
    expect(await second.text()).toContain("expired or was already used");
    const unknown = await page.request.get("/api/lti/login?iss=https://evil.example&login_hint=x");
    expect(unknown.status()).toBe(400);
    expect((await lmsState(page)).scores).toHaveLength(0);
  });

  test("a student launches with no form and the score reaches the LMS gradebook", async ({ page }) => {
    test.setTimeout(120_000);
    await launch(page, { role: "student", sub: "stu-1", name: "Sky Student", email: "sky@lms.test", target });
    await expect(page.getByRole("heading", { level: 1, name: "E2E LTI lesson" })).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveCount(0);
    // The LMS said who this is, so the page offers no way to start as someone else.
    await expect(page.getByText(/Start as someone else/)).toHaveCount(0);
    await expect(page.getByText("Sky Student").first()).toBeVisible();
    // The sign-in token left the address and sits in the tab for browsers that block cookies.
    expect(new URL(page.url()).hash).toBe("");
    expect(await page.evaluate(() => window.sessionStorage.getItem("sb_learner_token"))).toBeTruthy();

    await panel(page).getByRole("button", { name: "Start lesson" }).click();
    await page.getByTestId("fake-toggle").click();
    await panel(page).getByRole("radio", { name: "Photosynthesis" }).check();
    await panel(page).getByRole("button", { name: "Submit" }).click();
    await panel(page).getByRole("button", { name: "Continue" }).click();
    await panel(page).getByRole("textbox").fill("Leaves fall and decay.");
    await panel(page).getByRole("button", { name: "Submit" }).click();
    await panel(page).getByRole("button", { name: "Continue" }).click();
    await expect(panel(page).getByRole("heading", { name: "Lesson complete" })).toBeVisible({
      timeout: 30_000,
    });

    // The automatic points go out now, marked as waiting on a person.
    await expect.poll(async () => (await lmsState(page)).scores.length, { timeout: 20_000 }).toBe(1);
    const state = await lmsState(page);
    expect(state.scores[0]).toMatchObject({
      lineItem: "link-1",
      query: "?include=x",
      userId: "stu-1",
      scoreGiven: 1,
      scoreMaximum: 4,
      activityProgress: "Completed",
      gradingProgress: "PendingManual",
    });
    expect(state.refusedTokens).toBe(0);

    // Without the cookie, the token kept by the tab still opens the student's own work.
    await page.context().clearCookies();
    await page.reload();
    await expect(panel(page).getByRole("heading", { name: "Lesson complete" })).toBeVisible({
      timeout: 15_000,
    });

    // Opening the activity again sends nothing new.
    await launch(page, { role: "student", sub: "stu-1", name: "Sky Student", email: "sky@lms.test", target });
    await expect(panel(page).getByRole("heading", { name: "Lesson complete" })).toBeVisible();
    await page.waitForTimeout(1500);
    expect((await lmsState(page)).scores).toHaveLength(1);
  });

  test("a teacher who opens the activity previews and sends no score", async ({ page }) => {
    await launch(page, {
      role: "teacher",
      sub: "t-1",
      name: "Pat Professor",
      email: "prof@lms.test",
      target,
    });
    await expect(page.getByRole("heading", { level: 1, name: "E2E LTI lesson" })).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Start lesson" })).toBeVisible();
    await page.waitForTimeout(1000);
    expect((await lmsState(page)).scores).toHaveLength(1);
  });

  test("a student launches a Trail with no form, and nothing is sent before the Trail is finished", async ({
    page,
  }) => {
    await launch(page, {
      role: "student",
      sub: "stu-2",
      name: "Tess Trail",
      link: "link-trail",
      target: trailTarget,
    });
    await expect(page.getByRole("heading", { level: 1, name: "E2E Trail" })).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveCount(0);
    await expect(main(page).getByText("Tess Trail").first()).toBeVisible();
    // The Trail page reads the cookie. When the cookie is gone, the token kept by the tab signs
    // the student in again with no form.
    await page.context().clearCookies();
    await page.reload();
    await expect(main(page).getByText("Tess Trail").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel("Email")).toHaveCount(0);
    // A later launch with no custom field still opens the Trail the link was set up with.
    await launch(page, { role: "student", sub: "stu-2", name: "Tess Trail", link: "link-trail" });
    await expect(page.getByRole("heading", { level: 1, name: "E2E Trail" })).toBeVisible();
    // A link nobody set up explains itself.
    await launch(page, { role: "student", sub: "stu-2", name: "Tess Trail", link: "link-unknown" });
    await expect(page.getByRole("alert")).toContainText("This link is not set up yet");
    await page.waitForTimeout(1000);
    expect((await lmsState(page)).scores).toHaveLength(1);
  });

  test("a manual grade goes to the LMS and the button reports the state", async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page);
    await page.getByRole("link", { name: "Grades for E2E LTI lesson" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Grades: E2E LTI lesson" })).toBeVisible();
    // The previewing teacher is not on the roster.
    await expect(main(page).getByText("Pat Professor")).toHaveCount(0);
    await expect(main(page).getByRole("heading", { name: "Scores in your LMS (LTI)" })).toBeVisible();

    await page.getByRole("button", { name: "Needs grading (1)" }).click();
    await page.getByLabel("Score for Sky Student, question 2 (0 to 3)").fill("3");
    await page.getByRole("button", { name: "Save grade" }).first().click();
    await expect(page.getByTestId("grade-notice")).toContainText("Saved the grade for Sky Student.");

    await expect.poll(async () => (await lmsState(page)).scores.length, { timeout: 20_000 }).toBe(2);
    expect((await lmsState(page)).scores[1]).toMatchObject({
      userId: "stu-1",
      scoreGiven: 4,
      scoreMaximum: 4,
      gradingProgress: "FullyGraded",
    });

    await main(page).getByRole("button", { name: "Send scores to the LMS now" }).click();
    await expect(page.getByTestId("lti-sync-result")).toContainText("Sent 0. Already up to date: 1.");
    expect((await lmsState(page)).scores).toHaveLength(2);
  });

  test("an LMS that is turned off launches nothing, and turns back on", async ({ page }) => {
    await signIn(page);
    await page.goto("/dashboard/lti");
    const row = page.getByTestId("lti-platform").filter({ hasText: "E2E LMS" });
    await row.getByRole("button", { name: "Turn off E2E LMS" }).click();
    await expect(page.getByTestId("lti-notice-lms")).toContainText("E2E LMS is turned off.");
    await expect(row).toContainText("(turned off)");

    await launch(page, { role: "student", sub: "stu-1", name: "Sky Student", email: "sky@lms.test", target });
    await expect(page.getByText(/turned off in Switchback/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "E2E LTI lesson" })).toHaveCount(0);

    await page.goto("/dashboard/lti");
    await row.getByRole("button", { name: "Turn on E2E LMS" }).click();
    await expect(page.getByTestId("lti-notice-lms")).toContainText("E2E LMS is turned on.");
    await launch(page, { role: "student", sub: "stu-1", name: "Sky Student", email: "sky@lms.test", target });
    await expect(page.getByRole("heading", { level: 1, name: "E2E LTI lesson" })).toBeVisible();
  });
});
