import { z } from "zod";

// Framework-free pieces of LTI 1.3: the claims Switchback reads from a launch, role checks, the
// link between a Canvas assignment and a lesson or Trail, the Deep Linking answer, the score
// message and the settings a Canvas admin installs.

const CLAIM = "https://purl.imsglobal.org/spec/lti/claim/";
export const CLAIMS = {
  messageType: `${CLAIM}message_type`,
  version: `${CLAIM}version`,
  deploymentId: `${CLAIM}deployment_id`,
  targetLinkUri: `${CLAIM}target_link_uri`,
  resourceLink: `${CLAIM}resource_link`,
  roles: `${CLAIM}roles`,
  context: `${CLAIM}context`,
  custom: `${CLAIM}custom`,
  ags: "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint",
  deepLinkSettings: "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings",
  dlContentItems: "https://purl.imsglobal.org/spec/lti-dl/claim/content_items",
  dlData: "https://purl.imsglobal.org/spec/lti-dl/claim/data",
} as const;
export const SCOPE_SCORE = "https://purl.imsglobal.org/spec/lti-ags/scope/score";
export const SCOPE_LINEITEM = "https://purl.imsglobal.org/spec/lti-ags/scope/lineitem";

// ---------- Platform settings ----------

/** The fixed addresses of Canvas hosted by Instructure. Only the client ID differs per school. */
export const CANVAS_CLOUD = {
  issuer: "https://canvas.instructure.com",
  authEndpoint: "https://sso.canvaslms.com/api/lti/authorize_redirect",
  tokenEndpoint: "https://sso.canvaslms.com/login/oauth2/token",
  jwksUri: "https://sso.canvaslms.com/api/lti/security/jwks",
} as const;

/**
 * False for host names that point inside a private network: localhost, single-label names,
 * .local and .internal names, and literal addresses in private, loopback or link-local ranges.
 * Switchback fetches keys and posts scores to addresses an instructor types, so those must be
 * public hosts. A public name that resolves to a private address is not caught here.
 */
export function isPublicHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!host || (!host.includes(".") && !host.includes(":"))) return false;
  if (host === "localhost" || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) return false;
  if (host.includes(":")) {
    // IPv6 literal: loopback, unspecified, unique local (fc00::/7), link-local (fe80::/10), mapped IPv4.
    if (host === "::1" || host === "::") return false;
    if (/^f[cd]/.test(host) || /^fe[89ab]/.test(host)) return false;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    return mapped ? isPublicHost(mapped[1]) : !host.startsWith("::ffff:");
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }
  // All digits and dots, or other number forms of an address ("2130706433", "0x7f.1").
  if (/^[\d.]+$/.test(host) || /^0x/i.test(host)) return false;
  return true;
}

function webUrl(allowLocal: boolean) {
  return z
    .string()
    .trim()
    .max(500)
    .refine((value) => {
      try {
        const url = new URL(value);
        if (url.username || url.password) return false;
        if (url.protocol === "https:") return isPublicHost(url.hostname);
        return allowLocal && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
      } catch {
        return false;
      }
    }, "Enter a full https address.");
}

/** What an instructor enters to register an LMS. Plain http is for the local test platform only. */
export function platformSchema(allowLocal = false) {
  return z.object({
    name: z.string().trim().min(1, "Enter a name.").max(120),
    issuer: webUrl(allowLocal),
    clientId: z.string().trim().min(1, "Enter the client ID.").max(200),
    authEndpoint: webUrl(allowLocal),
    tokenEndpoint: webUrl(allowLocal),
    jwksUri: webUrl(allowLocal),
  });
}
export type PlatformInput = z.infer<ReturnType<typeof platformSchema>>;

// ---------- Launch claims ----------

const idText = z.string().min(1).max(500);

export const launchSchema = z.object({
  iss: idText,
  sub: idText.optional(),
  nonce: idText,
  name: z.string().max(300).optional(),
  given_name: z.string().max(200).optional(),
  family_name: z.string().max(200).optional(),
  email: z.string().max(320).optional(),
  [CLAIMS.messageType]: z.enum(["LtiResourceLinkRequest", "LtiDeepLinkingRequest"]),
  [CLAIMS.version]: z.literal("1.3.0"),
  [CLAIMS.deploymentId]: idText,
  [CLAIMS.roles]: z.array(z.string().max(300)).max(100).default([]),
  [CLAIMS.resourceLink]: z.object({ id: idText, title: z.string().max(500).nullish() }).optional(),
  [CLAIMS.context]: z.object({ id: idText }).loose().optional(),
  [CLAIMS.custom]: z.record(z.string(), z.unknown()).optional(),
  [CLAIMS.ags]: z
    .object({
      lineitem: z.string().max(1000).optional(),
      scope: z.array(z.string().max(300)).max(50).optional(),
    })
    .loose()
    .optional(),
  [CLAIMS.deepLinkSettings]: z
    .object({
      deep_link_return_url: z.string().max(1000),
      data: z.string().max(4000).optional(),
      accept_types: z.array(z.string().max(100)).max(20).optional(),
    })
    .loose()
    .optional(),
});
export type Launch = z.infer<typeof launchSchema>;

/**
 * Teachers, assistants and admins preview. Their work never counts and no grade is sent.
 * The role in this course decides. A school-wide role (a student who teaches another course)
 * counts only when the launch names no course role at all.
 */
export function isStaff(roles: string[]): boolean {
  const course = roles.filter((role) => /\/membership[#/]/.test(role));
  if (course.length > 0) {
    return course.some((role) =>
      /membership(#(Instructor|ContentDeveloper|Administrator)|\/Instructor#)/.test(role),
    );
  }
  return roles.some((role) => /(institution|system)\/person#(Administrator|SysAdmin)$/.test(role));
}

/** The best display name a launch offers. */
export function launchName(launch: Pick<Launch, "name" | "given_name" | "family_name">): string {
  const full =
    launch.name?.trim() || [launch.given_name, launch.family_name].filter(Boolean).join(" ").trim();
  return (full || "Student").slice(0, 120);
}

// ---------- Which lesson or Trail a link opens ----------

export type Target = { kind: "lesson" | "trail"; id: string };
const TARGET = /^(lesson|trail):([A-Za-z0-9_-]{1,100})$/;

export const targetText = (target: Target) => `${target.kind}:${target.id}`;
export function parseTarget(value: unknown): Target | null {
  const match = typeof value === "string" ? TARGET.exec(value) : null;
  return match ? { kind: match[1] as Target["kind"], id: match[2] } : null;
}

// ---------- Deep Linking ----------

/** One content item: a link that launches Switchback, with a gradebook column when it has points. */
export function contentItem(target: Target, title: string, points: number, launchUrl: string) {
  return {
    type: "ltiResourceLink",
    title: title.slice(0, 250),
    url: launchUrl,
    custom: { switchback: targetText(target) },
    ...(points > 0 ? { lineItem: { scoreMaximum: points, label: title.slice(0, 250) } } : {}),
  };
}

/** The claims of the answer sent back to the LMS after the instructor picks. */
export function deepLinkClaims(input: {
  clientId: string;
  issuer: string;
  deploymentId: string;
  data?: string;
  items: ReturnType<typeof contentItem>[];
}): Record<string, unknown> {
  return {
    iss: input.clientId,
    aud: input.issuer,
    [CLAIMS.messageType]: "LtiDeepLinkingResponse",
    [CLAIMS.version]: "1.3.0",
    [CLAIMS.deploymentId]: input.deploymentId,
    [CLAIMS.dlContentItems]: input.items,
    ...(input.data === undefined ? {} : { [CLAIMS.dlData]: input.data }),
  };
}

// ---------- Scores (Assignment and Grade Services) ----------

/** The scores address of a line item. The path gains "/scores" and any query string stays. */
export function scoresUrl(lineItemUrl: string): string | null {
  try {
    const url = new URL(lineItemUrl);
    url.pathname = `${url.pathname.replace(/\/$/, "")}/scores`;
    return url.toString();
  } catch {
    return null;
  }
}

export type ScoreInput = {
  userId: string;
  score: number;
  maxScore: number;
  pendingManual: boolean;
  at: Date;
};

export function scoreMessage(input: ScoreInput) {
  return {
    userId: input.userId,
    scoreGiven: Math.max(0, input.score),
    scoreMaximum: input.maxScore,
    activityProgress: "Completed",
    // PendingManual tells the LMS a person still has answers to grade.
    gradingProgress: input.pendingManual ? "PendingManual" : "FullyGraded",
    timestamp: input.at.toISOString(),
  };
}

/** What a finished sync stored, so the same score is never sent twice. */
export const syncStatus = (pendingManual: boolean) => (pendingManual ? "SENT_PENDING" : "SENT_FINAL");

// ---------- What the Canvas admin installs ----------

/** The JSON a Canvas admin pastes into a new LTI developer key. */
export function canvasConfig(origin: string) {
  const launch = `${origin}/api/lti/launch`;
  const placement = (name: string) => ({
    placement: name,
    message_type: "LtiDeepLinkingRequest",
    target_link_uri: launch,
    text: "Switchback",
  });
  return {
    title: "Switchback",
    description: "Interactive video lessons and Trails with scores in the gradebook.",
    oidc_initiation_url: `${origin}/api/lti/login`,
    target_link_uri: launch,
    public_jwk_url: `${origin}/api/lti/jwks`,
    scopes: [SCOPE_LINEITEM, SCOPE_SCORE],
    extensions: [
      {
        domain: new URL(origin).host,
        tool_id: "switchback",
        platform: "canvas.instructure.com",
        // Public sends the student's name and email with each launch.
        privacy_level: "public",
        settings: {
          text: "Switchback",
          placements: [placement("assignment_selection"), placement("link_selection")],
        },
      },
    ],
    custom_fields: {},
  };
}
