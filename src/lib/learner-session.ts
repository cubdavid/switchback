import { jwtVerify, SignJWT } from "jose";

// Share-link learners carry a signed token naming their Learner row. The token travels in a
// cookie and, as a fallback for browsers that block cookies inside the Canvas iframe, in
// sessionStorage. It holds no personal data.

export const LEARNER_COOKIE = "sb_learner";
const AUDIENCE = "switchback-learner";
const MAX_AGE_DAYS = 180;
export const LEARNER_COOKIE_MAX_AGE = MAX_AGE_DAYS * 24 * 60 * 60;

function key(secret = process.env.AUTH_SECRET): Uint8Array {
  if (!secret || secret.length < 16) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(secret);
}

/**
 * A learner who arrives from an LMS gets a short session: the LMS signs them in again on every
 * launch, so a long-lived token would only be a risk.
 */
export const LMS_SESSION_MAX_AGE = 24 * 60 * 60;

export async function signLearnerToken(
  learnerId: string,
  secret?: string,
  maxAgeSec: number = LEARNER_COOKIE_MAX_AGE,
): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(learnerId)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${maxAgeSec}s`)
    .sign(key(secret));
}

/** Returns the learner ID, or null when the token is missing, forged or expired. */
export async function verifyLearnerToken(
  token: string | null | undefined,
  secret?: string,
): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { audience: AUDIENCE, algorithms: ["HS256"] });
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}
