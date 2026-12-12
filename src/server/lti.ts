import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import {
  createRemoteJWKSet,
  exportJWK,
  generateKeyPair,
  importJWK,
  type JWK,
  jwtVerify,
  SignJWT,
} from "jose";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { attemptTotals } from "@/lib/gradebook/summary";
import { participationScorer } from "@/server/notes-score";
import { isAllowedInstructor } from "@/lib/instructors";
import { LMS_SESSION_MAX_AGE, signLearnerToken } from "@/lib/learner-session";
import {
  CANVAS_CLOUD,
  CLAIMS,
  contentItem,
  deepLinkClaims,
  isPublicHost,
  isStaff,
  type Launch,
  launchName,
  launchSchema,
  parseTarget,
  platformSchema,
  SCOPE_SCORE,
  scoreMessage,
  scoresUrl,
  syncStatus,
  type Target,
} from "@/lib/lti/lti";
import { roundScore } from "@/lib/player/grading";
import type { Instructor } from "./editor";
import { signInLearner } from "./play";
import { ensureTrailAttempt, getPublishedTrailById, trailView } from "./trail-play";

// Server side of LTI 1.3: the tool's signing key, the LMS platforms an instructor registered,
// the sign-in handshake, the launch, Deep Linking and sending scores (Assignment and Grade
// Services). A launch is trusted only after its signature, issuer, audience, one-time state and
// nonce all check out. ID tokens, access tokens and private keys are never logged.

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false, error }) as const;

/** Plain http is for the local test platform only. It can never apply on Vercel. */
const allowLocal = () => process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL;

function safeUrl(value: string | null | undefined): URL | null {
  try {
    const url = new URL(String(value));
    if (url.username || url.password) return null;
    if (url.protocol === "https:") return isPublicHost(url.hostname) ? url : null;
    const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    return local && allowLocal() ? url : null;
  } catch {
    return null;
  }
}

const TURNED_OFF = "The connection to this LMS is turned off in Switchback. Ask your instructor.";

const random = (bytes = 24) => randomBytes(bytes).toString("base64url");

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(secret);
}

// ---------- The tool's own key ----------

const publicJwkSchema = z.object({
  kty: z.literal("RSA"),
  n: z.string().min(1),
  e: z.string().min(1),
  kid: z.string().min(1),
  alg: z.literal("RS256"),
  use: z.literal("sig"),
});

type KeyRow = { kid: string; privateCiphertext: string };

async function makeKey(): Promise<void> {
  const pair = await generateKeyPair("RS256", { extractable: true, modulusLength: 2048 });
  const kid = random(12);
  const publicJwk = { ...(await exportJWK(pair.publicKey)), kid, alg: "RS256", use: "sig" };
  const privateJwk = await exportJWK(pair.privateKey);
  await db.ltiKey.create({
    data: {
      kid,
      publicJwk: publicJwkSchema.parse(publicJwk),
      privateCiphertext: encryptSecret(JSON.stringify(privateJwk)),
    },
  });
}

function readable(row: KeyRow): JWK | null {
  try {
    return JSON.parse(decryptSecret(row.privateCiphertext)) as JWK;
  } catch {
    return null;
  }
}

/**
 * The signing key: the oldest stored key this server can read. A key stored under an earlier
 * ENCRYPTION_KEY cannot be read, so after that secret is rotated a new key is made. Every key
 * stays published at the JWKS address, and the LMS fetches the new one from there.
 */
async function signingKey(): Promise<{ kid: string; jwk: JWK }> {
  for (let round = 0; round < 2; round++) {
    // Two first requests at once can each make a key. Both stay published and the oldest signs.
    const rows = await db.ltiKey.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    for (const row of rows) {
      const jwk = readable(row);
      if (jwk) return { kid: row.kid, jwk };
    }
    await makeKey();
  }
  throw new Error("The LTI signing key is not readable. Check ENCRYPTION_KEY.");
}

/** The public keys an LMS uses to check what Switchback signs. */
export async function toolJwks(): Promise<{ keys: JWK[] }> {
  await signingKey();
  const rows = await db.ltiKey.findMany({ orderBy: { createdAt: "asc" } });
  return {
    keys: rows.flatMap((row) => {
      const parsed = publicJwkSchema.safeParse(row.publicJwk);
      return parsed.success ? [parsed.data] : [];
    }),
  };
}

async function signWithToolKey(claims: Record<string, unknown>, lifetimeSec: number): Promise<string> {
  const row = await signingKey();
  const key = await importJWK(row.jwk, "RS256");
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ ...claims, jti: randomUUID() })
    .setProtectedHeader({ alg: "RS256", kid: row.kid, typ: "JWT" })
    .setIssuedAt(now)
    .setExpirationTime(now + lifetimeSec)
    .sign(key);
}

// ---------- Platforms ----------

export type PlatformRow = {
  id: string;
  name: string;
  issuer: string;
  clientId: string;
  active: boolean;
  links: number;
  learners: number;
};

export type LtiStatus = { platforms: PlatformRow[]; lmsEmail: string; allowLocal: boolean };

export async function getLtiStatus(instructor: Instructor): Promise<LtiStatus> {
  const [platforms, user] = await Promise.all([
    db.ltiPlatform.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        issuer: true,
        clientId: true,
        active: true,
        _count: { select: { resourceLinks: true, learners: true } },
      },
    }),
    db.user.findUnique({ where: { id: instructor.id }, select: { lmsEmail: true } }),
  ]);
  return {
    platforms: platforms.map((p) => ({
      id: p.id,
      name: p.name,
      issuer: p.issuer,
      clientId: p.clientId,
      active: p.active,
      links: p._count.resourceLinks,
      learners: p._count.learners,
    })),
    lmsEmail: user?.lmsEmail ?? "",
    allowLocal: allowLocal(),
  };
}

const FIELD_LABELS: Record<string, string> = {
  name: "LMS name",
  clientId: "Client ID",
  issuer: "Issuer",
  authEndpoint: "Sign-in address",
  tokenEndpoint: "Access token address",
  jwksUri: "Public keys address",
};

const addSchema = z.object({
  kind: z.enum(["canvas", "other"]),
  name: z.string().optional(),
  clientId: z.string().optional(),
  issuer: z.string().optional(),
  authEndpoint: z.string().optional(),
  tokenEndpoint: z.string().optional(),
  jwksUri: z.string().optional(),
});

export async function addPlatform(_instructor: Instructor, raw: unknown): Promise<Result> {
  const input = addSchema.safeParse(raw);
  if (!input.success) return fail("Check the form and try again.");
  const filled = input.data.kind === "canvas" ? { ...input.data, ...CANVAS_CLOUD } : input.data;
  const parsed = platformSchema(allowLocal()).safeParse(filled);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const label = FIELD_LABELS[String(issue?.path[0])] ?? "Form";
    return fail(`${label}: ${issue?.message ?? "Check this field."}`);
  }
  const taken = await db.ltiPlatform.findUnique({
    where: { issuer_clientId: { issuer: parsed.data.issuer, clientId: parsed.data.clientId } },
    select: { id: true },
  });
  if (taken) return fail("This LMS and client ID are already registered.");
  await db.ltiPlatform.create({ data: parsed.data });
  return { ok: true };
}

export async function removePlatform(_instructor: Instructor, id: string): Promise<Result> {
  const platform = await db.ltiPlatform.findUnique({
    where: { id },
    select: { _count: { select: { learners: true } } },
  });
  if (!platform) return { ok: true };
  // Learners who arrived through this LMS keep their work. Removing the LMS would orphan them.
  if (platform._count.learners > 0) {
    return fail("Learners already arrived through this LMS. Their work stays, so the LMS stays too.");
  }
  await db.ltiPlatform.delete({ where: { id } });
  return { ok: true };
}

/** The off switch: launches and score sync stop, and nothing is deleted. */
export async function setPlatformActive(
  _instructor: Instructor,
  id: string,
  active: boolean,
): Promise<Result> {
  const { count } = await db.ltiPlatform.updateMany({ where: { id }, data: { active } });
  return count ? { ok: true } : fail("That LMS is no longer registered.");
}

export async function setLmsEmail(instructor: Instructor, raw: unknown): Promise<Result> {
  const text = String(raw ?? "").trim();
  if (!text) {
    await db.user.update({ where: { id: instructor.id }, data: { lmsEmail: null } });
    return { ok: true };
  }
  const parsed = z.email().max(254).safeParse(text);
  if (!parsed.success) return fail("Enter a valid email address.");
  const email = parsed.data.toLowerCase();
  // An email that belongs to another instructor stays theirs.
  const other = await db.user.findFirst({
    where: { id: { not: instructor.id }, OR: [{ email }, { lmsEmail: email }] },
    select: { id: true },
  });
  if (other) return fail("Another Switchback account uses this email.");
  await db.user.update({ where: { id: instructor.id }, data: { lmsEmail: email } });
  return { ok: true };
}

// ---------- Step 1: the LMS asks to sign in ----------

const STATE_MINUTES = 10;
const STATE_AUDIENCE = "switchback-lti-state";
const stateSchema = z.object({ p: z.string(), n: z.string(), jti: z.string(), exp: z.number() });
const loginSchema = z.object({
  iss: z.string().min(1).max(500),
  login_hint: z.string().min(1).max(4000),
  client_id: z.string().max(200).optional(),
  lti_message_hint: z.string().max(8000).optional(),
});

/** Answers the LMS's sign-in request with the address to send the browser to. */
export async function startLogin(
  params: Record<string, string>,
  origin: string,
): Promise<Result<{ redirect: string }>> {
  const parsed = loginSchema.safeParse(params);
  if (!parsed.success) return fail("The LMS sent an incomplete sign-in request.");
  const platform = await db.ltiPlatform.findFirst({
    where: { issuer: parsed.data.iss, ...(parsed.data.client_id ? { clientId: parsed.data.client_id } : {}) },
    // A platform that is on comes before one that is off.
    orderBy: [{ active: "desc" }, { createdAt: "asc" }],
  });
  if (!platform) return fail("This LMS is not registered with Switchback yet.");
  if (!platform.active) return fail(TURNED_OFF);
  const auth = safeUrl(platform.authEndpoint);
  if (!auth) return fail("The registered LMS address is not valid.");

  // The state is signed and names the platform, so nothing is stored until a launch succeeds.
  const nonce = random();
  const state = await new SignJWT({ p: platform.id, n: nonce })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(STATE_AUDIENCE)
    .setJti(random(16))
    .setIssuedAt()
    .setExpirationTime(`${STATE_MINUTES}m`)
    .sign(secretKey());
  auth.searchParams.set("scope", "openid");
  auth.searchParams.set("response_type", "id_token");
  auth.searchParams.set("response_mode", "form_post");
  auth.searchParams.set("prompt", "none");
  auth.searchParams.set("client_id", platform.clientId);
  auth.searchParams.set("redirect_uri", `${origin}/api/lti/launch`);
  auth.searchParams.set("login_hint", parsed.data.login_hint);
  auth.searchParams.set("state", state);
  auth.searchParams.set("nonce", nonce);
  if (parsed.data.lti_message_hint) auth.searchParams.set("lti_message_hint", parsed.data.lti_message_hint);
  return { ok: true, redirect: auth.toString() };
}

// ---------- Step 2: the launch ----------

type Platform = {
  id: string;
  issuer: string;
  clientId: string;
  tokenEndpoint: string;
  jwksUri: string;
};

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function platformKeys(platform: Platform) {
  const url = safeUrl(platform.jwksUri);
  if (!url) return null;
  let set = keySets.get(url.toString());
  if (!set) {
    set = createRemoteJWKSet(url, { timeoutDuration: 5000 });
    keySets.set(url.toString(), set);
  }
  return set;
}

async function readLaunch(
  idToken: string,
  state: string,
): Promise<Result<{ platform: Platform; launch: Launch }>> {
  const expired = fail("This launch expired or was already used. Open the activity from your course again.");
  if (!idToken || !state || state.length > 2000) return expired;
  let ticket: z.infer<typeof stateSchema>;
  try {
    const checked = await jwtVerify(state, secretKey(), { audience: STATE_AUDIENCE, algorithms: ["HS256"] });
    ticket = stateSchema.parse(checked.payload);
  } catch {
    return expired;
  }
  const platform = await db.ltiPlatform.findUnique({ where: { id: ticket.p } });
  const keys = platform && platformKeys(platform);
  if (!platform || !keys) return fail("This LMS is not registered with Switchback.");
  if (!platform.active) return fail(TURNED_OFF);

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(idToken, keys, {
      issuer: platform.issuer,
      audience: platform.clientId,
      algorithms: ["RS256"],
      clockTolerance: 60,
      maxTokenAge: "10 minutes",
      requiredClaims: ["exp", "iat", "nonce"],
    });
    payload = verified.payload;
  } catch {
    return fail("Switchback was not able to verify this launch.");
  }
  const manyAudiences = Array.isArray(payload.aud) && payload.aud.length > 1;
  if (payload.azp === undefined ? manyAudiences : payload.azp !== platform.clientId) {
    return fail("Switchback was not able to verify this launch.");
  }
  const parsed = launchSchema.safeParse(payload);
  if (!parsed.success || parsed.data.nonce !== ticket.n) {
    return fail("Switchback was not able to verify this launch.");
  }
  // One use only: a verified launch records its state. A second use of the same state fails here.
  await db.ltiState.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const firstUse = await db.ltiState
    .create({
      data: { state: ticket.jti, nonce: ticket.n, expiresAt: new Date(ticket.exp * 1000 + 120_000) },
    })
    .then(() => true)
    .catch(() => false);
  if (!firstUse) return expired;
  await db.ltiDeployment.upsert({
    where: {
      platformId_deploymentId: { platformId: platform.id, deploymentId: parsed.data[CLAIMS.deploymentId] },
    },
    update: {},
    create: { platformId: platform.id, deploymentId: parsed.data[CLAIMS.deploymentId] },
  });
  return { ok: true, platform, launch: parsed.data };
}

export type PickerItem = { value: string; title: string; points: number };
export type LaunchResult =
  | { kind: "error"; message: string }
  /** A learner or a previewing teacher: send the browser to the lesson or Trail. */
  | { kind: "open"; url: string; sync: { linkId: string; learnerId: string } | null }
  /** An instructor choosing what to place in the course. */
  | { kind: "picker"; ticket: string; lessons: PickerItem[]; trails: PickerItem[] };

const error = (message: string): LaunchResult => ({ kind: "error", message });

export async function handleLaunch(
  form: { idToken: string; state: string },
  origin: string,
): Promise<LaunchResult> {
  const read = await readLaunch(form.idToken, form.state);
  if (!read.ok) return error(read.error);
  return read.launch[CLAIMS.messageType] === "LtiDeepLinkingRequest"
    ? openPicker(read.platform, read.launch)
    : openResource(read.platform, read.launch, origin);
}

async function findTarget(target: Target): Promise<{ slug: string } | null> {
  if (target.kind === "lesson") {
    const lesson = await db.lesson.findFirst({
      where: { id: target.id, kind: "VIDEO", status: "PUBLISHED", archivedAt: null },
      select: { shareSlug: true },
    });
    return lesson && { slug: lesson.shareSlug };
  }
  const trail = await db.trail.findFirst({
    where: { id: target.id, status: "PUBLISHED" },
    select: { shareSlug: true },
  });
  return trail && { slug: trail.shareSlug };
}

async function openResource(platform: Platform, launch: Launch, origin: string): Promise<LaunchResult> {
  const resource = launch[CLAIMS.resourceLink];
  if (!resource) return error("The LMS did not say which activity to open.");
  const stored = await db.ltiResourceLink.findUnique({
    where: { platformId_resourceLinkId: { platformId: platform.id, resourceLinkId: resource.id } },
  });
  const target: Target | null =
    parseTarget(launch[CLAIMS.custom]?.switchback) ??
    (stored?.lessonId
      ? { kind: "lesson", id: stored.lessonId }
      : stored?.trailId
        ? { kind: "trail", id: stored.trailId }
        : null);
  if (!target) {
    return error("This link is not set up yet. An instructor must choose a lesson or Trail for it.");
  }
  const found = await findTarget(target);
  if (!found) return error("This lesson or Trail is not published right now.");

  const ags = launch[CLAIMS.ags];
  const lineItem = ags?.lineitem && ags.scope?.includes(SCOPE_SCORE) ? safeUrl(ags.lineitem) : null;
  const data = {
    contextId: launch[CLAIMS.context]?.id.slice(0, 500) ?? null,
    lessonId: target.kind === "lesson" ? target.id : null,
    trailId: target.kind === "trail" ? target.id : null,
    // A launch with no line item keeps the one already known.
    ...(lineItem ? { lineItemUrl: lineItem.toString() } : {}),
  };
  const link = await db.ltiResourceLink.upsert({
    where: { platformId_resourceLinkId: { platformId: platform.id, resourceLinkId: resource.id } },
    update: data,
    create: { platformId: platform.id, resourceLinkId: resource.id, ...data },
  });

  if (!launch.sub) {
    return error("The LMS did not say who you are. Ask your instructor to check the tool's privacy setting.");
  }
  // Teachers, assistants and admins preview: their work stays out of the gradebook and no score
  // is sent. The same person as a student in another course keeps a separate learner record.
  const staff = isStaff(launch[CLAIMS.roles]);
  const ltiUserId = staff ? `staff:${launch.sub}` : launch.sub;
  const email = z.email().max(254).safeParse(launch.email?.trim().toLowerCase());
  const person = { name: launchName(launch), email: staff || !email.success ? null : email.data };
  const learner = await db.learner.upsert({
    where: { ltiPlatformId_ltiUserId: { ltiPlatformId: platform.id, ltiUserId } },
    update: person,
    create: { ...person, ltiPlatformId: platform.id, ltiUserId, isPreview: staff },
    select: { id: true },
  });

  if (target.kind === "trail") {
    const trail = await getPublishedTrailById(target.id);
    if (!trail) return error("This Trail is not published right now.");
    await ensureTrailAttempt(trail, learner);
  }
  if (!staff) {
    // The first launch through a link puts the student on the list of scores to send there.
    const known = await db.gradeSync.findFirst({
      where: { resourceLinkId: link.id, learnerId: learner.id },
      select: { id: true },
    });
    if (!known) {
      await db.gradeSync.create({
        data: { resourceLinkId: link.id, learnerId: learner.id, score: 0, maxScore: 0, status: "LINKED" },
      });
    }
  }

  await signInLearner(learner.id, LMS_SESSION_MAX_AGE);
  // Browsers that block the cookie inside the LMS frame read the token from the address. The
  // part after "#" never travels to a server, and the page removes it at once.
  const token = await signLearnerToken(learner.id, undefined, LMS_SESSION_MAX_AGE);
  return {
    kind: "open",
    url: `${origin}/${target.kind === "lesson" ? "l" : "t"}/${found.slug}#lt=${token}`,
    sync: staff ? null : { linkId: link.id, learnerId: learner.id },
  };
}

// ---------- Deep Linking: the instructor picks a lesson or Trail ----------

const TICKET_AUDIENCE = "switchback-lti-pick";
const ticketSchema = z.object({
  p: z.string(),
  d: z.string(),
  r: z.string(),
  u: z.string(),
  data: z.string().optional(),
});

async function pickerItems(ownerId: string): Promise<{ lessons: PickerItem[]; trails: PickerItem[] }> {
  const [lessons, trails] = await Promise.all([
    db.lesson.findMany({
      where: { ownerId, kind: "VIDEO", status: "PUBLISHED", archivedAt: null },
      orderBy: { title: "asc" },
      select: {
        id: true,
        title: true,
        interactions: { where: { archivedAt: null }, select: { points: true } },
      },
    }),
    db.trail.findMany({
      where: { ownerId, status: "PUBLISHED" },
      orderBy: { title: "asc" },
      select: { id: true },
    }),
  ]);
  const trailItems: PickerItem[] = [];
  for (const { id } of trails) {
    const trail = await getPublishedTrailById(id);
    if (!trail) continue;
    const view = await trailView(trail, null);
    trailItems.push({ value: `trail:${id}`, title: trail.title, points: view.summary.maxScore });
  }
  return {
    lessons: lessons.map((lesson) => ({
      value: `lesson:${lesson.id}`,
      title: lesson.title,
      points: roundScore(lesson.interactions.reduce((sum, i) => sum + i.points, 0)),
    })),
    trails: trailItems,
  };
}

async function openPicker(platform: Platform, launch: Launch): Promise<LaunchResult> {
  const settings = launch[CLAIMS.deepLinkSettings];
  const returnUrl = settings && safeUrl(settings.deep_link_return_url);
  if (!settings || !returnUrl) return error("The LMS did not say where to send your choice.");
  if (!isStaff(launch[CLAIMS.roles])) return error("Only an instructor chooses what to place in a course.");
  const email = launch.email?.trim().toLowerCase();
  // The sign-in email wins over an LMS email another account entered.
  const user = email
    ? ((await db.user.findUnique({ where: { email }, select: { id: true, email: true } })) ??
      (await db.user.findFirst({
        where: { lmsEmail: email },
        orderBy: { createdAt: "asc" },
        select: { id: true, email: true },
      })))
    : null;
  if (!user || !isAllowedInstructor(user.email)) {
    return error(
      email
        ? `Switchback has no instructor account for ${email}. Sign in to Switchback, open "LTI connection" and enter this email as the one your LMS uses. Then try again.`
        : "The LMS did not send your email, so Switchback is not able to find your account. Ask your admin to set the tool's privacy level to public.",
    );
  }
  const ticket = await new SignJWT({
    p: platform.id,
    d: launch[CLAIMS.deploymentId],
    r: returnUrl.toString(),
    u: user.id,
    ...(settings.data === undefined ? {} : { data: settings.data }),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(TICKET_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("30m")
    .sign(secretKey());
  return { kind: "picker", ticket, ...(await pickerItems(user.id)) };
}

/** Builds the signed answer the browser carries back to the LMS. */
export async function finishDeepLink(
  ticket: string,
  choice: string,
  origin: string,
): Promise<Result<{ returnUrl: string; jwt: string }>> {
  let claims: z.infer<typeof ticketSchema>;
  try {
    const { payload } = await jwtVerify(ticket, secretKey(), {
      audience: TICKET_AUDIENCE,
      algorithms: ["HS256"],
    });
    claims = ticketSchema.parse(payload);
  } catch {
    return fail("This page expired. Open the tool from your course again.");
  }
  const target = parseTarget(choice);
  if (!target) return fail("Choose a lesson or Trail first.");
  const platform = await db.ltiPlatform.findUnique({ where: { id: claims.p } });
  const returnUrl = safeUrl(claims.r);
  if (!platform || !returnUrl) return fail("This LMS is not registered with Switchback.");
  if (!platform.active) return fail(TURNED_OFF);
  // Only the instructor's own published work is on offer.
  const items = await pickerItems(claims.u);
  const item = [...items.lessons, ...items.trails].find((entry) => entry.value === choice);
  if (!item) return fail("This lesson or Trail is not published right now.");

  const jwt = await signWithToolKey(
    {
      ...deepLinkClaims({
        clientId: platform.clientId,
        issuer: platform.issuer,
        deploymentId: claims.d,
        data: claims.data,
        items: [contentItem(target, item.title, item.points, `${origin}/api/lti/launch`)],
      }),
      nonce: random(),
    },
    300,
  );
  return { ok: true, returnUrl: returnUrl.toString(), jwt };
}

// ---------- Scores (Assignment and Grade Services) ----------

const tokens = new Map<string, { token: string; expires: number }>();

async function accessToken(platform: Platform): Promise<string> {
  const cached = tokens.get(platform.id);
  if (cached && cached.expires > Date.now() + 30_000) return cached.token;
  const endpoint = safeUrl(platform.tokenEndpoint);
  if (!endpoint) throw new Error("The LMS token address is not valid.");
  const assertion = await signWithToolKey(
    { iss: platform.clientId, sub: platform.clientId, aud: endpoint.toString() },
    300,
  );
  const response = await fetch(endpoint, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: assertion,
      scope: SCOPE_SCORE,
    }),
  });
  if (!response.ok) throw new Error(`The LMS refused to give access for scores (${response.status}).`);
  const body = z
    .object({ access_token: z.string().min(1), expires_in: z.coerce.number().optional() })
    .safeParse(await response.json().catch(() => null));
  if (!body.success) throw new Error("The LMS gave an answer Switchback does not understand.");
  const seconds = Math.min(Math.max(body.data.expires_in ?? 300, 60), 3600);
  tokens.set(platform.id, { token: body.data.access_token, expires: Date.now() + seconds * 1000 });
  return body.data.access_token;
}

async function postScore(platform: Platform, lineItemUrl: string, message: object): Promise<void> {
  const address = scoresUrl(lineItemUrl);
  const url = address && safeUrl(address);
  if (!url) throw new Error("The gradebook address from the LMS is not valid.");
  const send = async () =>
    fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${await accessToken(platform)}`,
        "Content-Type": "application/vnd.ims.lis.v1.score+json",
      },
      body: JSON.stringify(message),
    });
  let response = await send();
  if (response.status === 401) {
    // The saved access may have ended early. Ask once more with fresh access.
    tokens.delete(platform.id);
    response = await send();
  }
  if (!response.ok) throw new Error(`The LMS refused the score (${response.status}).`);
}

type ScoreOfRecord = { complete: boolean; score: number; maxScore: number; pending: boolean };
type Scorer = (learnerId: string) => Promise<ScoreOfRecord>;
const NOTHING: ScoreOfRecord = { complete: false, score: 0, maxScore: 0, pending: false };

/**
 * The score of record matches the gradebook: the newest finished attempt at a lesson, or the
 * combined score of a finished Trail. It does not depend on who is signed in.
 */
async function scorerFor(link: { lessonId: string | null; trailId: string | null }): Promise<Scorer | null> {
  if (link.lessonId) {
    const lessonId = link.lessonId;
    const lesson = await db.lesson.findFirst({
      where: { id: lessonId, archivedAt: null },
      select: {
        id: true,
        settings: true,
        interactions: { where: { archivedAt: null }, select: { id: true, type: true, points: true } },
      },
    });
    if (!lesson) return null;
    return async (learnerId) => {
      const attempt = await db.attempt.findFirst({
        where: { lessonId, learnerId, resourceLinkId: null, status: "COMPLETED" },
        orderBy: { number: "desc" },
        select: { responses: { select: { interactionId: true, autoScore: true, manualScore: true } } },
      });
      if (!attempt) return NOTHING;
      const notes = (await participationScorer(lesson, [learnerId]))(learnerId);
      const totals = attemptTotals(lesson.interactions, attempt.responses, notes);
      return { complete: true, score: totals.score, maxScore: totals.maxScore, pending: totals.ungraded > 0 };
    };
  }
  if (link.trailId) {
    const trail = await getPublishedTrailById(link.trailId);
    if (!trail) return null;
    return async (learnerId) => {
      const { summary } = await trailView(trail, { id: learnerId });
      return summary.complete
        ? { complete: true, score: summary.score, maxScore: summary.maxScore, pending: summary.ungraded > 0 }
        : NOTHING;
    };
  }
  return null;
}

export type SyncCounts = { sent: number; unchanged: number; waiting: number; failed: number; left: number };
const noCounts = (): SyncCounts => ({ sent: 0, unchanged: 0, waiting: 0, failed: 0, left: 0 });

type SyncLink = {
  id: string;
  lessonId: string | null;
  trailId: string | null;
  lineItemUrl: string | null;
  platform: Platform;
};

async function syncOne(
  link: SyncLink,
  scorer: Scorer,
  learner: { id: string; ltiUserId: string | null },
  again = true,
): Promise<keyof Omit<SyncCounts, "left">> {
  if (!link.lineItemUrl || !learner.ltiUserId) return "unchanged";
  const record = await scorer(learner.id);
  // Nothing goes out until the work is finished, and nothing for work with no points.
  if (!record.complete) return "waiting";
  if (record.maxScore <= 0) return "unchanged";
  const status = syncStatus(record.pending);
  const last = await db.gradeSync.findFirst({
    where: { resourceLinkId: link.id, learnerId: learner.id, status: { not: "LINKED" } },
    orderBy: { createdAt: "desc" },
    select: { score: true, maxScore: true, status: true, error: true },
  });
  if (last && last.status === status && last.score === record.score && last.maxScore === record.maxScore) {
    return "unchanged";
  }
  const row = {
    resourceLinkId: link.id,
    learnerId: learner.id,
    score: record.score,
    maxScore: record.maxScore,
  };
  try {
    await postScore(
      link.platform,
      link.lineItemUrl,
      scoreMessage({
        userId: learner.ltiUserId,
        score: record.score,
        maxScore: record.maxScore,
        pendingManual: record.pending,
        at: new Date(),
      }),
    );
    await db.gradeSync.create({ data: { ...row, status } });
  } catch (cause) {
    // The message names a status code at most. It never holds a token or an answer.
    const text = cause instanceof Error ? cause.message.slice(0, 300) : "The score did not reach the LMS.";
    // The same failure for the same score is recorded once.
    if (!(last?.status === "FAILED" && last.score === record.score && last.error === text)) {
      await db.gradeSync.create({ data: { ...row, status: "FAILED", error: text } });
    }
    return "failed";
  }
  // A grade saved while this score was on its way would leave the LMS behind. Check once more.
  if (again) {
    const now = await scorer(learner.id);
    if (now.complete && (now.score !== record.score || now.pending !== record.pending)) {
      await syncOne(link, scorer, learner, false);
    }
  }
  return "sent";
}

const PARALLEL = 4;

async function syncLinks(
  where: { id: string } | { lessonId: string } | { trailId: string },
  learnerIds: string[] | null,
  budgetMs: number,
): Promise<SyncCounts> {
  const counts = noCounts();
  const deadline = Date.now() + budgetMs;
  const links = await db.ltiResourceLink.findMany({
    // An LMS that is turned off gets no scores.
    where: { ...where, lineItemUrl: { not: null }, platform: { active: true } },
    select: { id: true, lessonId: true, trailId: true, lineItemUrl: true, platform: true },
  });
  for (const link of links) {
    const rows = await db.gradeSync.findMany({
      where: {
        resourceLinkId: link.id,
        learner: { isPreview: false },
        ...(learnerIds ? { learnerId: { in: learnerIds } } : {}),
      },
      distinct: ["learnerId"],
      select: { learner: { select: { id: true, ltiUserId: true } } },
    });
    if (rows.length === 0) continue;
    const scorer = await scorerFor(link);
    if (!scorer) continue;
    for (let start = 0; start < rows.length; start += PARALLEL) {
      if (Date.now() > deadline) {
        counts.left += rows.length - start;
        break;
      }
      const batch = rows.slice(start, start + PARALLEL);
      const outcomes = await Promise.all(batch.map((row) => syncOne(link, scorer, row.learner)));
      for (const outcome of outcomes) counts[outcome]++;
    }
  }
  return counts;
}

/** After a launch: bring this student's score in the LMS up to date. */
export async function syncAfterLaunch(linkId: string, learnerId: string): Promise<void> {
  await syncLinks({ id: linkId }, [learnerId], 15_000);
}

/** After a learner finishes or an instructor grades: the lesson and every Trail that holds it. */
export async function syncLessonWork(lessonId: string, learnerIds: string[]): Promise<void> {
  if (learnerIds.length === 0) return;
  const linked = await db.gradeSync.findFirst({
    where: { learnerId: { in: learnerIds } },
    select: { id: true },
  });
  if (!linked) return;
  await syncLinks({ lessonId }, learnerIds, 30_000);
  const legs = await db.trailLeg.findMany({ where: { lessonId }, select: { trailId: true } });
  for (const trailId of new Set(legs.map((leg) => leg.trailId))) {
    await syncLinks({ trailId }, learnerIds, 20_000);
  }
}

export async function syncTrailWork(trailId: string, learnerId: string): Promise<void> {
  await syncLinks({ trailId }, [learnerId], 20_000);
}

export type LtiGrades = { links: number; learners: number; failed: number };

/** What the grades page shows about the LMS links of a lesson or Trail the instructor owns. */
export async function ltiGrades(instructor: Instructor, target: Target): Promise<LtiGrades | null> {
  const where = await ownedLinks(instructor, target);
  if (!where) return null;
  const links = await db.ltiResourceLink.findMany({
    where: { ...where, lineItemUrl: { not: null } },
    select: { id: true },
  });
  if (links.length === 0) return { links: 0, learners: 0, failed: 0 };
  const ids = links.map((link) => link.id);
  const latest = await db.gradeSync.findMany({
    where: { resourceLinkId: { in: ids }, learner: { isPreview: false } },
    orderBy: { createdAt: "desc" },
    distinct: ["resourceLinkId", "learnerId"],
    select: { status: true },
  });
  return {
    links: links.length,
    learners: latest.length,
    failed: latest.filter((row) => row.status === "FAILED").length,
  };
}

async function ownedLinks(instructor: Instructor, target: Target) {
  if (target.kind === "lesson") {
    const lesson = await db.lesson.findFirst({
      where: { id: target.id, ownerId: instructor.id, archivedAt: null },
      select: { id: true },
    });
    return lesson ? { lessonId: lesson.id } : null;
  }
  const trail = await db.trail.findFirst({
    where: { id: target.id, ownerId: instructor.id },
    select: { id: true },
  });
  return trail ? { trailId: trail.id } : null;
}

/** The "Send scores to the LMS" button: every student who opened the activity from the LMS. */
export async function syncTarget(
  instructor: Instructor,
  target: Target,
): Promise<Result<{ counts: SyncCounts }>> {
  const where = await ownedLinks(instructor, target);
  if (!where) return fail("This lesson or Trail no longer exists.");
  return { ok: true, counts: await syncLinks(where, null, 40_000) };
}
