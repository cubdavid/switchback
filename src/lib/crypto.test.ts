import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./crypto";

const key = randomBytes(32).toString("base64");

describe("secret encryption", () => {
  it("round-trips a secret", () => {
    const sealed = encryptSecret("canvas-token-123", key);
    expect(sealed).not.toContain("canvas-token-123");
    expect(decryptSecret(sealed, key)).toBe("canvas-token-123");
  });

  it("produces a different ciphertext each time", () => {
    expect(encryptSecret("same", key)).not.toBe(encryptSecret("same", key));
  });

  it("rejects tampered ciphertext", () => {
    const parts = encryptSecret("secret", key).split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
  });

  it("rejects a truncated auth tag", () => {
    const parts = encryptSecret("secret", key).split(".");
    parts[2] = Buffer.from(parts[2], "base64url").subarray(0, 4).toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow(/format/);
  });

  it("rejects the wrong key", () => {
    const other = randomBytes(32).toString("base64");
    expect(() => decryptSecret(encryptSecret("secret", key), other)).toThrow();
  });

  it("rejects a key of the wrong length", () => {
    expect(() => encryptSecret("secret", Buffer.from("short").toString("base64"))).toThrow(/32 bytes/);
  });
});
