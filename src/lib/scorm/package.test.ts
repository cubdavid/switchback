import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scormPercent } from "./messages";
import { fileSlug, scormLauncher, scormManifest, scormPackage, zipStore } from "./package";

describe("scormPercent", () => {
  it("turns points into a 0 to 100 number", () => {
    expect(scormPercent({ complete: true, score: 3, maxScore: 4 })).toBe(75);
    expect(scormPercent({ complete: true, score: 1, maxScore: 3 })).toBe(33.3);
    expect(scormPercent({ complete: true, score: 9, maxScore: 4 })).toBe(100);
    expect(scormPercent({ complete: true, score: -1, maxScore: 4 })).toBe(0);
  });

  it("counts an activity with no points as full marks", () => {
    expect(scormPercent({ complete: true, score: 0, maxScore: 0 })).toBe(100);
  });
});

describe("scormManifest", () => {
  it("declares a SCORM 1.2 package and escapes the title", () => {
    const manifest = scormManifest("abc123", `Rivers & "streams" <1>`);
    expect(manifest).toContain("<schemaversion>1.2</schemaversion>");
    expect(manifest).toContain('adlcp:scormtype="sco" href="index.html"');
    expect(manifest).toContain("<title>Rivers &amp; &quot;streams&quot; &lt;1&gt;</title>");
    expect(manifest).toContain('identifier="switchback-abc123"');
    expect(scormManifest("../x y", "")).toContain('identifier="switchback-xy"');
  });
});

describe("scormLauncher", () => {
  it("points at the activity and keeps the title from breaking the page", () => {
    const html = scormLauncher("https://sb.test/l/abc", `</script><script>alert(1)</script>`);
    expect(html).toContain('"url":"https://sb.test/l/abc?scorm=1"');
    expect(html).toContain('"origin":"https://sb.test"');
    expect(html).not.toContain("<script>alert(1)");
    expect(html.match(/<script>/g)).toHaveLength(1);
  });
});

describe("zipStore", () => {
  it("writes the zip signatures and one directory entry per file", () => {
    const zip = zipStore([
      { name: "a.txt", text: "hello" },
      { name: "b.txt", text: "wörld" },
    ]);
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    const end = zip.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    expect(view.getUint32(view.getUint32(end + 16, true), true)).toBe(0x02014b50);
  });

  it("makes a package a standard unzip tool reads back", () => {
    const dir = mkdtempSync(join(tmpdir(), "sb-scorm-"));
    const file = join(dir, "package.zip");
    writeFileSync(file, scormPackage("l1", "Rivers", "https://sb.test/l/abc"));
    let listing: string;
    try {
      listing = execFileSync("unzip", ["-t", file], { encoding: "utf8" });
    } catch {
      return; // No unzip tool on this machine. The signature test above still runs.
    }
    expect(listing).toContain("imsmanifest.xml");
    expect(listing).toContain("index.html");
    expect(listing).toContain("No errors detected");
    execFileSync("unzip", ["-o", "-q", file, "-d", dir]);
    expect(readFileSync(join(dir, "imsmanifest.xml"), "utf8")).toBe(scormManifest("l1", "Rivers"));
  });
});

describe("fileSlug", () => {
  it("makes a safe file name", () => {
    expect(fileSlug("Rivers & Streams: Part 1", "lesson")).toBe("rivers-streams-part-1");
    expect(fileSlug("???", "lesson")).toBe("lesson");
  });
});
