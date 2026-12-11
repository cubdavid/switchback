import { readFile, rm } from "node:fs/promises";
import { expect, type FrameLocator, type Page, test } from "@playwright/test";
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

/** Pulls one file out of a zip that stores its files without compression. */
function fileFromZip(zip: Buffer, name: string): string {
  let at = 0;
  while (zip.readUInt32LE(at) === 0x04034b50) {
    const size = zip.readUInt32LE(at + 18);
    const nameLength = zip.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + zip.readUInt16LE(at + 28);
    if (zip.toString("utf8", at + 30, at + 30 + nameLength) === name) {
      return zip.toString("utf8", start, start + size);
    }
    at = start + size;
  }
  throw new Error(`${name} is not in the zip`);
}

// A stand-in LMS: a page that offers the SCORM 1.2 API and frames the package's launcher.
const lmsPage = (id = "9001", name = "Sam Scorm") => `<!doctype html><html><body><script>
  window.scorm = { values: { "cmi.core.student_id": "${id}", "cmi.core.student_name": "${name}", "cmi.core.lesson_status": "not attempted" }, calls: [] };
  window.API = {
    LMSInitialize: function () { window.scorm.calls.push("init"); return "true"; },
    LMSGetValue: function (key) { return window.scorm.values[key] || ""; },
    LMSSetValue: function (key, value) { window.scorm.values[key] = value; return "true"; },
    LMSCommit: function () { window.scorm.calls.push("commit"); return "true"; },
    LMSFinish: function () { window.scorm.calls.push("finish"); return "true"; },
    LMSGetLastError: function () { return "0"; },
  };
</script><iframe id="sco" src="/__scorm/index.html" style="width:100%;height:900px"></iframe></body></html>`;

const value = (page: Page, key: string) =>
  page.evaluate(
    (k) => (window as unknown as { scorm: { values: Record<string, string> } }).scorm.values[k],
    key,
  );

async function openInLms(page: Page, launcher: string, student?: [string, string]): Promise<FrameLocator> {
  await page.unroute("**/__scorm/host.html");
  await page.unroute("**/__scorm/index.html");
  await page.route("**/__scorm/host.html", (route) =>
    route.fulfill({ contentType: "text/html", body: lmsPage(...(student ?? [])) }),
  );
  await page.route("**/__scorm/index.html", (route) =>
    route.fulfill({ contentType: "text/html", body: launcher }),
  );
  await page.goto("/__scorm/host.html");
  return page.frameLocator("#sco").frameLocator("#activity");
}

test.describe.serial("SCORM package", () => {
  let lessonLauncher = "";
  let trailLauncher = "";

  test("an instructor downloads SCORM packages for a lesson and a Trail", async ({ page, browser }) => {
    await signIn(page);
    await page.getByRole("link", { name: "E2E Canvas lesson", exact: true }).click();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const link = page.getByRole("link", { name: "Download SCORM package (.zip)" });
    const href = (await link.getAttribute("href"))!;
    expect(href).toMatch(/^\/dashboard\/lessons\/[\w-]+\/scorm$/);
    const response = await page.request.get(href);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("application/zip");
    expect(response.headers()["content-disposition"]).toContain('filename="e2e-canvas-lesson-scorm.zip"');
    const zip = await response.body();
    const manifest = fileFromZip(zip, "imsmanifest.xml");
    expect(manifest).toContain("<schemaversion>1.2</schemaversion>");
    expect(manifest).toContain("<title>E2E Canvas lesson</title>");
    lessonLauncher = fileFromZip(zip, "index.html");
    expect(lessonLauncher).toContain("/l/e2e-canvas?scorm=1");

    // A visitor who is not signed in gets no package.
    const visitor = await browser.newContext();
    expect((await visitor.request.get(href)).status()).toBe(401);
    await visitor.close();

    await page.goto("/dashboard");
    await page.getByRole("link", { name: "E2E Trail", exact: true }).click();
    const trailHref = (await page
      .locator("main:visible")
      .getByRole("link", { name: "Download SCORM package (.zip)" })
      .getAttribute("href"))!;
    trailLauncher = fileFromZip(await (await page.request.get(trailHref)).body(), "index.html");
    expect(trailLauncher).toContain("/t/e2e-trail?scorm=1");
  });

  test("a student starts with the LMS name and the score reaches the LMS", async ({ page }) => {
    test.setTimeout(90_000);
    const activity = await openInLms(page, lessonLauncher);

    // No form: the launcher passes the name on and the lesson is ready to start.
    await expect(activity.getByText("Sam Scorm").first()).toBeVisible({ timeout: 15_000 });
    await expect(activity.getByLabel("Email")).toHaveCount(0);
    expect(await value(page, "cmi.core.lesson_status")).toBe("incomplete");
    expect(await value(page, "cmi.core.score.raw")).toBeUndefined();

    const panel = activity.getByRole("complementary", { name: "Lesson panel" });
    await panel.getByRole("button", { name: "Start lesson" }).click();
    await activity.getByTestId("fake-toggle").click();
    await panel.getByRole("radio", { name: "Photosynthesis" }).check();
    await panel.getByRole("button", { name: "Submit" }).click();
    await panel.getByRole("button", { name: "Continue" }).click();
    await expect(panel.getByRole("heading", { name: "Lesson complete" })).toBeVisible({ timeout: 30_000 });

    await expect.poll(() => value(page, "cmi.core.lesson_status"), { timeout: 15_000 }).toBe("completed");
    expect(await value(page, "cmi.core.score.raw")).toBe("100");
    expect(await value(page, "cmi.core.score.max")).toBe("100");

    // Opening the package again reports the score of record with no new work.
    await page.evaluate(() => {
      const scorm = (window as unknown as { scorm: { values: Record<string, string> } }).scorm;
      delete scorm.values["cmi.core.score.raw"];
      scorm.values["cmi.core.lesson_status"] = "not attempted";
    });
    await page.reload();
    await expect.poll(() => value(page, "cmi.core.score.raw"), { timeout: 15_000 }).toBe("100");
    expect(await value(page, "cmi.core.lesson_status")).toBe("completed");

    // A shared computer: the next student gets their own fresh start, and the first student's
    // score never reaches the second student's record.
    const second = await openInLms(page, lessonLauncher, ["9002", "Pat Other"]);
    await expect(second.getByText("Pat Other").first()).toBeVisible({ timeout: 15_000 });
    await expect(second.getByText("Sam Scorm")).toHaveCount(0);
    await expect(
      second
        .getByRole("complementary", { name: "Lesson panel" })
        .getByRole("button", { name: "Start lesson" }),
    ).toBeVisible();
    expect(await value(page, "cmi.core.score.raw")).toBeUndefined();
    expect(await value(page, "cmi.core.lesson_status")).toBe("incomplete");

    // The first student comes back on the same computer and also starts fresh: a sign-in kept
    // by the browser is trusted only for the student it was made for.
    const back = await openInLms(page, lessonLauncher);
    await expect(back.getByText("Sam Scorm").first()).toBeVisible({ timeout: 15_000 });
    expect(await value(page, "cmi.core.score.raw")).toBeUndefined();
  });

  test("a Trail in a package starts with no form and reports nothing until it is finished", async ({
    page,
  }) => {
    const activity = await openInLms(page, trailLauncher);
    await expect(activity.getByTestId("trail-score")).toContainText("0 of 4 sections done", {
      timeout: 15_000,
    });
    await expect(activity.getByLabel("Email")).toHaveCount(0);
    await activity.getByRole("button", { name: "Mark as read and continue" }).click();
    await expect(activity.getByTestId("trail-score")).toContainText("1 of 4 sections done");
    expect(await value(page, "cmi.core.lesson_status")).toBe("incomplete");
    expect(await value(page, "cmi.core.score.raw")).toBeUndefined();
  });

  test("the launcher explains itself when no gradebook is connected", async ({ page }) => {
    await page.route("**/__scorm/index.html", (route) =>
      route.fulfill({ contentType: "text/html", body: lessonLauncher }),
    );
    await page.goto("/__scorm/index.html");
    await expect(page.locator("#note")).toContainText("not connected to a gradebook");
    await expect(page.getByRole("heading", { level: 1, name: "E2E Canvas lesson" })).toBeVisible();
    // With no name from an LMS, the usual form shows.
    await expect(page.frameLocator("#activity").getByLabel("Email")).toBeVisible();
  });
});
