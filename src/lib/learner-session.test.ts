import { describe, expect, it } from "vitest";
import { signLearnerToken, verifyLearnerToken } from "./learner-session";

const secret = "a-test-secret-that-is-long-enough";

describe("learner tokens", () => {
  it("round-trips a learner ID", async () => {
    expect(await verifyLearnerToken(await signLearnerToken("learner_1", secret), secret)).toBe("learner_1");
  });
  it("rejects tampered, foreign and missing tokens", async () => {
    const token = await signLearnerToken("learner_1", secret);
    expect(await verifyLearnerToken(token.slice(0, -2) + "xx", secret)).toBeNull();
    expect(await verifyLearnerToken(token, "another-secret-entirely-123")).toBeNull();
    expect(await verifyLearnerToken("", secret)).toBeNull();
    expect(await verifyLearnerToken("not.a.jwt", secret)).toBeNull();
  });
});
