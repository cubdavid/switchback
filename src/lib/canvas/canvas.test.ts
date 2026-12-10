import { describe, expect, it } from "vitest";
import { canvasBaseUrl, embedCode, nextPage, parsePushSummary, planGrades } from "./canvas";

describe("canvasBaseUrl", () => {
  it("accepts an instructure.com address with or without https", () => {
    expect(canvasBaseUrl("usu.instructure.com")).toBe("https://usu.instructure.com");
    expect(canvasBaseUrl(" https://usu.instructure.com/courses/12?x=1 ")).toBe("https://usu.instructure.com");
  });

  it("refuses other sites, plain http, ports and sign-in details", () => {
    expect(canvasBaseUrl("https://example.com")).toBeNull();
    expect(canvasBaseUrl("https://instructure.com.evil.test")).toBeNull();
    expect(canvasBaseUrl("https://evilinstructure.com")).toBeNull();
    expect(canvasBaseUrl("http://usu.instructure.com")).toBeNull();
    expect(canvasBaseUrl("https://usu.instructure.com:8443")).toBeNull();
    expect(canvasBaseUrl("https://user:pw@usu.instructure.com")).toBeNull();
    expect(canvasBaseUrl("http://localhost:4010")).toBeNull();
    expect(canvasBaseUrl("http://169.254.169.254")).toBeNull();
    expect(canvasBaseUrl("")).toBeNull();
    expect(canvasBaseUrl("javascript://usu.instructure.com")).toBeNull();
  });

  it("accepts a host the owner listed and the local stand-in during tests", () => {
    expect(canvasBaseUrl("canvas.school.edu", { extraHosts: ["canvas.school.edu"] })).toBe(
      "https://canvas.school.edu",
    );
    expect(canvasBaseUrl("http://localhost:4010", { allowLocal: true })).toBe("http://localhost:4010");
    expect(canvasBaseUrl("http://example.com", { allowLocal: true })).toBeNull();
  });
});

describe("nextPage", () => {
  const base = "https://usu.instructure.com";
  it("reads the next link and ignores other sites", () => {
    const header = `<${base}/api/v1/courses?page=1>; rel="current", <${base}/api/v1/courses?page=2>; rel="next"`;
    expect(nextPage(header, base)).toBe(`${base}/api/v1/courses?page=2`);
    expect(nextPage(`<https://evil.test/x>; rel="next"`, base)).toBeNull();
    expect(nextPage(`<${base}/x>; rel="last"`, base)).toBeNull();
    expect(nextPage(null, base)).toBeNull();
  });
});

describe("embedCode", () => {
  it("escapes the title and the link", () => {
    const code = embedCode("https://sb.test/l/abc?x=1&y=2", `Rivers "and" <streams>`);
    expect(code).toContain('src="https://sb.test/l/abc?x=1&amp;y=2"');
    expect(code).toContain('title="Rivers &quot;and&quot; &lt;streams&gt;"');
    expect(code).not.toContain("<streams>");
    expect(code).toContain('target="_blank"');
  });
});

describe("parsePushSummary", () => {
  it("reads a stored record and refuses a broken one", () => {
    const summary = parsePushSummary({
      kind: "lesson",
      targetId: "l1",
      title: "Rivers",
      courseName: "WATS 1200",
      moduleName: null,
      pageUrl: "https://usu.instructure.com/courses/1/pages/rivers",
      assignmentId: "7",
      assignmentUrl: null,
      points: 5,
    });
    expect(summary?.gradesSentAt).toBeNull();
    expect(summary?.gradesSentCount).toBe(0);
    expect(parsePushSummary({ kind: "lesson" })).toBeNull();
    expect(parsePushSummary(null)).toBeNull();
  });
});

describe("planGrades", () => {
  const students = [
    { id: "1", name: "Ana", email: "ana@usu.edu", loginId: "a0001" },
    { id: "2", name: "Ben", email: null, loginId: "Ben@usu.edu" },
    { id: "3", name: "Twin A", email: "twin@usu.edu", loginId: "t1" },
    { id: "4", name: "Twin B", email: "twin@usu.edu", loginId: "t2" },
  ];

  it("matches by email or login name, without regard to case", () => {
    const plan = planGrades(
      [
        { name: "Ana", email: "ANA@usu.edu ", score: 4, final: true },
        { name: "Ben", email: "ben@usu.edu", score: 2.5, final: true },
      ],
      students,
    );
    expect(plan.grades).toEqual([
      { userId: "1", score: 4 },
      { userId: "2", score: 2.5 },
    ]);
    expect(plan.unmatched).toEqual([]);
  });

  it("holds back unfinished work, strangers and ambiguous emails", () => {
    const plan = planGrades(
      [
        { name: "Ana", email: "ana@usu.edu", score: 1, final: false },
        { name: "Cy", email: "cy@usu.edu", score: 3, final: true },
        { name: "Twin", email: "twin@usu.edu", score: 3, final: true },
        { name: "No Email", email: null, score: 3, final: true },
      ],
      students,
    );
    expect(plan.grades).toEqual([]);
    expect(plan.waiting).toBe(1);
    expect(plan.unmatched.map((u) => u.name)).toEqual(["Cy", "Twin", "No Email"]);
  });

  it("holds back an email used by more than one sign-in", () => {
    const plan = planGrades(
      [
        { name: "Ana", email: "ana@usu.edu", score: 4, final: true, shared: true },
        { name: "Ben", email: "ben@usu.edu", score: 3, final: true },
        { name: "Not Ben", email: "BEN@usu.edu", score: 0, final: false },
      ],
      students,
    );
    expect(plan.grades).toEqual([]);
    expect(plan.waiting).toBe(0);
    expect(plan.review.map((r) => r.name)).toEqual(["Ana", "Ben", "Not Ben"]);
  });

  it("never sends two scores to one Canvas student", () => {
    const plan = planGrades(
      [
        { name: "Ana", email: "ana@usu.edu", score: 4, final: true },
        { name: "Ana again", email: "a0001", score: 1, final: true },
      ],
      students,
    );
    expect(plan.grades).toEqual([{ userId: "1", score: 4 }]);
    expect(plan.unmatched).toHaveLength(1);
  });
});
