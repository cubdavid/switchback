import { describe, expect, it } from "vitest";
import {
  canvasConfig,
  CLAIMS,
  contentItem,
  deepLinkClaims,
  isStaff,
  launchName,
  launchSchema,
  parseTarget,
  platformSchema,
  scoreMessage,
  scoresUrl,
  syncStatus,
  targetText,
} from "./lti";

const base = {
  iss: "https://canvas.instructure.com",
  sub: "user-1",
  nonce: "n-1",
  [CLAIMS.messageType]: "LtiResourceLinkRequest",
  [CLAIMS.version]: "1.3.0",
  [CLAIMS.deploymentId]: "dep-1",
};

describe("launchSchema", () => {
  it("reads a resource link launch", () => {
    const launch = launchSchema.parse({
      ...base,
      name: "Ana Rivers",
      [CLAIMS.roles]: ["http://purl.imsglobal.org/vocab/lis/v2/membership#Learner"],
      [CLAIMS.resourceLink]: { id: "rl-1", title: null },
      [CLAIMS.custom]: { switchback: "lesson:abc" },
      [CLAIMS.ags]: { lineitem: "https://lms.test/li/1", scope: [], extra: true },
    });
    expect(launch[CLAIMS.resourceLink]?.id).toBe("rl-1");
    expect(launch[CLAIMS.ags]?.lineitem).toBe("https://lms.test/li/1");
  });

  it("refuses another LTI version, an unknown message and a missing deployment", () => {
    expect(launchSchema.safeParse({ ...base, [CLAIMS.version]: "1.1" }).success).toBe(false);
    expect(launchSchema.safeParse({ ...base, [CLAIMS.messageType]: "Other" }).success).toBe(false);
    expect(launchSchema.safeParse({ ...base, [CLAIMS.deploymentId]: "" }).success).toBe(false);
    expect(launchSchema.safeParse({ ...base, nonce: undefined }).success).toBe(false);
  });
});

describe("isStaff", () => {
  const role = (tail: string) => `http://purl.imsglobal.org/vocab/lis/v2/${tail}`;
  it("spots teachers and admins", () => {
    expect(isStaff([role("membership#Instructor")])).toBe(true);
    expect(isStaff([role("membership/Instructor#TeachingAssistant")])).toBe(true);
    expect(isStaff([role("institution/person#Administrator")])).toBe(true);
    expect(isStaff([role("membership#Learner"), role("membership#Instructor")])).toBe(true);
  });
  it("treats students and unknown roles as learners", () => {
    expect(isStaff([role("membership#Learner")])).toBe(false);
    expect(isStaff([role("institution/person#Student")])).toBe(false);
    // A student here who teaches or assists in another course is still a student here.
    expect(isStaff([role("membership#Learner"), role("institution/person#Instructor")])).toBe(false);
    expect(isStaff([role("membership#Learner"), role("institution/person#Administrator")])).toBe(false);
    expect(isStaff([role("institution/person#Instructor")])).toBe(false);
    expect(isStaff([role("membership#Mentor")])).toBe(false);
    expect(isStaff([])).toBe(false);
  });
});

describe("launchName", () => {
  it("prefers the full name and falls back", () => {
    expect(launchName({ name: " Ana Rivers " })).toBe("Ana Rivers");
    expect(launchName({ given_name: "Ana", family_name: "Rivers" })).toBe("Ana Rivers");
    expect(launchName({})).toBe("Student");
  });
});

describe("targets", () => {
  it("round-trips and refuses odd input", () => {
    expect(parseTarget(targetText({ kind: "trail", id: "t_1-x" }))).toEqual({ kind: "trail", id: "t_1-x" });
    expect(parseTarget("lesson:")).toBeNull();
    expect(parseTarget("lesson:a/b")).toBeNull();
    expect(parseTarget("folder:abc")).toBeNull();
    expect(parseTarget(42)).toBeNull();
  });
});

describe("Deep Linking", () => {
  it("adds a gradebook column only when there are points", () => {
    const graded = contentItem({ kind: "lesson", id: "l1" }, "Rivers", 5, "https://sb.test/api/lti/launch");
    expect(graded.lineItem).toEqual({ scoreMaximum: 5, label: "Rivers" });
    expect(graded.custom).toEqual({ switchback: "lesson:l1" });
    expect(contentItem({ kind: "trail", id: "t1" }, "Walk", 0, "https://sb.test/x")).not.toHaveProperty(
      "lineItem",
    );
  });

  it("builds the answer claims and echoes data only when given", () => {
    const claims = deepLinkClaims({
      clientId: "c1",
      issuer: "https://lms.test",
      deploymentId: "d1",
      items: [],
    });
    expect(claims.iss).toBe("c1");
    expect(claims.aud).toBe("https://lms.test");
    expect(claims[CLAIMS.messageType]).toBe("LtiDeepLinkingResponse");
    expect(claims).not.toHaveProperty(CLAIMS.dlData);
    expect(
      deepLinkClaims({ clientId: "c1", issuer: "i", deploymentId: "d1", items: [], data: "" })[CLAIMS.dlData],
    ).toBe("");
  });
});

describe("scores", () => {
  it("adds /scores before the query string", () => {
    expect(scoresUrl("https://lms.test/api/lti/courses/1/line_items/7")).toBe(
      "https://lms.test/api/lti/courses/1/line_items/7/scores",
    );
    expect(scoresUrl("https://lms.test/li/7/?type=a")).toBe("https://lms.test/li/7/scores?type=a");
    expect(scoresUrl("not a url")).toBeNull();
  });

  it("marks work that waits on a manual grade", () => {
    const at = new Date("2026-12-11T00:00:00Z");
    expect(scoreMessage({ userId: "u", score: 2, maxScore: 5, pendingManual: true, at })).toEqual({
      userId: "u",
      scoreGiven: 2,
      scoreMaximum: 5,
      activityProgress: "Completed",
      gradingProgress: "PendingManual",
      timestamp: "2026-12-11T00:00:00.000Z",
    });
    expect(
      scoreMessage({ userId: "u", score: 5, maxScore: 5, pendingManual: false, at }).gradingProgress,
    ).toBe("FullyGraded");
    expect(syncStatus(true)).toBe("SENT_PENDING");
    expect(syncStatus(false)).toBe("SENT_FINAL");
  });
});

describe("platformSchema", () => {
  const good = {
    name: "USU Canvas",
    issuer: "https://canvas.instructure.com",
    clientId: "10000000000001",
    authEndpoint: "https://sso.canvaslms.com/api/lti/authorize_redirect",
    tokenEndpoint: "https://sso.canvaslms.com/login/oauth2/token",
    jwksUri: "https://sso.canvaslms.com/api/lti/security/jwks",
  };
  it("accepts https addresses and refuses the rest", () => {
    expect(platformSchema().safeParse(good).success).toBe(true);
    expect(platformSchema().safeParse({ ...good, jwksUri: "http://sso.canvaslms.com/jwks" }).success).toBe(
      false,
    );
    expect(
      platformSchema().safeParse({ ...good, tokenEndpoint: "http://localhost:4020/token" }).success,
    ).toBe(false);
    expect(platformSchema().safeParse({ ...good, issuer: "https://a:b@lms.test" }).success).toBe(false);
    expect(platformSchema().safeParse({ ...good, clientId: " " }).success).toBe(false);
  });
  it("allows the local test platform only when asked", () => {
    expect(
      platformSchema(true).safeParse({ ...good, tokenEndpoint: "http://localhost:4020/token" }).success,
    ).toBe(true);
    expect(
      platformSchema(true).safeParse({ ...good, tokenEndpoint: "http://example.com/token" }).success,
    ).toBe(false);
  });
});

describe("canvasConfig", () => {
  it("points every address at this site", () => {
    const config = canvasConfig("https://sb.test");
    expect(config.oidc_initiation_url).toBe("https://sb.test/api/lti/login");
    expect(config.public_jwk_url).toBe("https://sb.test/api/lti/jwks");
    expect(config.extensions[0].settings.placements.map((p) => p.placement)).toEqual([
      "assignment_selection",
      "link_selection",
    ]);
    expect(config.extensions[0].privacy_level).toBe("public");
  });
});

describe("isPublicHost", () => {
  it("accepts public names and addresses", async () => {
    const { isPublicHost } = await import("./lti");
    for (const host of ["usu.instructure.com", "sso.canvaslms.com", "8.8.8.8"]) {
      expect(isPublicHost(host), host).toBe(true);
    }
  });
  it("refuses private, loopback and internal hosts", async () => {
    const { isPublicHost } = await import("./lti");
    for (const host of [
      "localhost",
      "db",
      "canvas.local",
      "vault.internal",
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.9",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "[::1]",
      "fd00::1",
      "fe80::1",
      "::ffff:10.0.0.1",
      "2606:4700::1111",
      "[::7f00:1]",
      "localhost..",
      "2130706433",
      "0x7f.0.0.1",
      "",
    ]) {
      expect(isPublicHost(host), host).toBe(false);
    }
  });
});
