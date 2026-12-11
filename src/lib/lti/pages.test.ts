import { describe, expect, it } from "vitest";
import { errorPage, pickerPage, returnPage } from "./pages";

describe("LTI pages", () => {
  it("escapes text from outside in every page", () => {
    const nasty = `"><script>alert(1)</script>`;
    expect(errorPage(nasty)).not.toContain("<script>alert");
    const picker = pickerPage({
      action: "https://tool.example/api/lti/deeplink",
      ticket: nasty,
      lessons: [{ value: "lesson:abc", title: nasty, points: 1 }],
      trails: [],
    });
    expect(picker).not.toContain("<script>alert");
    expect(picker).toContain("(1 point)");
    expect(returnPage(`https://lms.example/return?a=1&b="x"`, nasty)).not.toContain("<script>alert");
  });

  it("groups lessons and Trails with labels and one submit button", () => {
    const html = pickerPage({
      action: "/api/lti/deeplink",
      ticket: "t",
      lessons: [{ value: "lesson:a", title: "Carbon cycle", points: 4 }],
      trails: [{ value: "trail:b", title: "Unit 1", points: 0 }],
    });
    expect(html).toContain("<legend>Lessons</legend>");
    expect(html).toContain("<legend>Trails</legend>");
    expect(html).toContain("(4 points)");
    expect(html).toContain("(no points)");
    expect(html.match(/type="submit"/g)).toHaveLength(1);
    expect(html).toContain('<html lang="en">');
  });

  it("explains an empty list in place of an empty form", () => {
    const html = pickerPage({ action: "/x", ticket: "t", lessons: [], trails: [] });
    expect(html).toContain("Nothing is published yet");
    expect(html).not.toContain("<form");
  });

  it("posts the answer back to the LMS under the name JWT", () => {
    const html = returnPage("https://lms.example/return", "aaa.bbb.ccc");
    expect(html).toContain('action="https://lms.example/return"');
    expect(html).toContain('name="JWT" value="aaa.bbb.ccc"');
  });
});
