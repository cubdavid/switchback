import { describe, expect, it } from "vitest";
import { poolerSafeUrl } from "./db-url";

describe("poolerSafeUrl", () => {
  it("adds pgbouncer=true to a transaction pooler URL", () => {
    const out = poolerSafeUrl("postgresql://u:p%40ss@aws-1-us-west-2.pooler.supabase.com:6543/postgres");
    expect(out).toBe(
      "postgresql://u:p%40ss@aws-1-us-west-2.pooler.supabase.com:6543/postgres?pgbouncer=true",
    );
  });
  it("keeps other parameters and an existing flag", () => {
    expect(poolerSafeUrl("postgresql://u:p@h:6543/db?connection_limit=1")).toBe(
      "postgresql://u:p@h:6543/db?connection_limit=1&pgbouncer=true",
    );
    const set = "postgresql://u:p@h:6543/db?pgbouncer=true&connection_limit=1";
    expect(poolerSafeUrl(set)).toBe(set);
  });
  it("leaves local, session pooler and unreadable URLs alone", () => {
    const local = "postgresql://switchback:switchback@localhost:5432/switchback";
    expect(poolerSafeUrl(local)).toBe(local);
    const session = "postgresql://u:p@aws-1-us-west-2.pooler.supabase.com:5432/postgres";
    expect(poolerSafeUrl(session)).toBe(session);
    expect(poolerSafeUrl("not a url")).toBe("not a url");
    expect(poolerSafeUrl(undefined)).toBeUndefined();
  });
});
