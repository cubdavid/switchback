import { describe, expect, it } from "vitest";
import { clientAddress, retryAfterSec, RULES, waitText, windowStart } from "./rate-limit";

describe("rate limit windows", () => {
  it("puts every moment of a window on the same start", () => {
    const a = windowStart(Date.UTC(2026, 11, 12, 10, 0, 1), 600);
    const b = windowStart(Date.UTC(2026, 11, 12, 10, 9, 59), 600);
    const c = windowStart(Date.UTC(2026, 11, 12, 10, 10, 0), 600);
    expect(a.toISOString()).toBe("2026-12-12T10:00:00.000Z");
    expect(b.getTime()).toBe(a.getTime());
    expect(c.getTime()).toBe(a.getTime() + 600_000);
  });
  it("says how long until the window ends", () => {
    expect(retryAfterSec(Date.UTC(2026, 11, 12, 10, 9, 30), 600)).toBe(30);
    expect(retryAfterSec(Date.UTC(2026, 11, 12, 10, 10, 0), 600)).toBe(600);
    expect(waitText(30)).toBe("a minute");
    expect(waitText(61)).toBe("about 2 minutes");
  });
});

describe("client address", () => {
  const headers = (map: Record<string, string>) => ({ get: (name: string) => map[name] ?? null });
  it("prefers the address the host reports", () => {
    expect(clientAddress(headers({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1" }))).toBe(
      "203.0.113.9",
    );
  });
  it("takes the first forwarded address", () => {
    expect(clientAddress(headers({ "x-forwarded-for": "198.51.100.7, 10.0.0.1" }))).toBe("198.51.100.7");
  });
  it("falls back to one shared bucket", () => {
    expect(clientAddress(headers({}))).toBe("unknown");
  });
});

describe("rules", () => {
  it("leaves room for a whole class behind one campus address", () => {
    expect(RULES.join.limit).toBeGreaterThanOrEqual(300);
    expect(RULES.ltiLogin.limit).toBeGreaterThanOrEqual(300);
  });
});
