// A stand-in LMS that speaks LTI 1.3 for the end-to-end tests: it starts launches, signs ID
// tokens, hands out access tokens, records scores and receives Deep Linking answers. A test
// reads what arrived at /_state.
import { createServer } from "node:http";
import { createRemoteJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT } from "jose";

const PORT = Number(process.env.FAKE_LTI_PORT ?? 4020);
const TOOL = process.env.FAKE_LTI_TOOL ?? "http://localhost:3100";
const ISS = `http://localhost:${PORT}`;
const CLIENT_ID = "e2e-lti-client";
const DEPLOYMENT = "e2e-deployment-1";
const CLAIM = "https://purl.imsglobal.org/spec/lti/claim/";
const SCORE_SCOPE = "https://purl.imsglobal.org/spec/lti-ags/scope/score";

const { publicKey, privateKey } = await generateKeyPair("RS256");
const other = await generateKeyPair("RS256");
const jwk = { ...(await exportJWK(publicKey)), kid: "fake-lms-key", alg: "RS256", use: "sig" };
const toolKeys = createRemoteJWKSet(new URL(`${TOOL}/api/lti/jwks`));

const fresh = () => ({ scores: [], deepLinks: [], tokensIssued: 0, refusedTokens: 0 });
let state = fresh();
const accessTokens = new Set();

const send = (res, status, body, type = "application/json") => {
  res.writeHead(status, { "Content-Type": type });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
};
const escapeHtml = (text) =>
  String(text).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const readBody = (req) =>
  new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => resolve(raw));
  });

const ROLES = {
  student: ["http://purl.imsglobal.org/vocab/lis/v2/membership#Learner"],
  teacher: ["http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"],
};

async function idToken(hint, nonce) {
  const link = hint.link ?? "link-1";
  const claims = {
    nonce: hint.tamper === "nonce" ? "not-the-nonce" : nonce,
    name: hint.name,
    email: hint.email,
    [`${CLAIM}version`]: "1.3.0",
    [`${CLAIM}deployment_id`]: DEPLOYMENT,
    [`${CLAIM}target_link_uri`]: `${TOOL}/api/lti/launch`,
    [`${CLAIM}roles`]: ROLES[hint.role ?? "student"],
    [`${CLAIM}context`]: { id: "course-1", title: "Watershed Science" },
  };
  if (hint.kind === "deeplink") {
    claims[`${CLAIM}message_type`] = "LtiDeepLinkingRequest";
    claims["https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings"] = {
      deep_link_return_url: `${ISS}/dl-return`,
      accept_types: ["ltiResourceLink"],
      accept_presentation_document_targets: ["iframe"],
      data: "e2e-deep-link-data",
    };
  } else {
    claims[`${CLAIM}message_type`] = "LtiResourceLinkRequest";
    claims[`${CLAIM}resource_link`] = { id: link, title: "Switchback activity" };
    if (hint.target) claims[`${CLAIM}custom`] = { switchback: hint.target };
    claims["https://purl.imsglobal.org/spec/lti-ags/claim/endpoint"] = {
      scope: [SCORE_SCOPE],
      lineitem: `${ISS}/lineitems/${link}?include=x`,
    };
  }
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid })
    .setIssuer(ISS)
    .setAudience(hint.tamper === "aud" ? "someone-else" : CLIENT_ID)
    .setSubject(hint.sub ?? "user-1")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(hint.tamper === "key" ? other.privateKey : privateKey);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, ISS);
    const path = url.pathname;
    if (path === "/_health") return send(res, 200, { ok: true });
    if (path === "/_state") return send(res, 200, state);
    if (path === "/_reset") {
      state = fresh();
      return send(res, 200, { ok: true });
    }
    if (path === "/jwks") return send(res, 200, { keys: [jwk] });

    // A person in the LMS opens the activity: the LMS asks the tool to start a sign-in.
    if (path === "/_launch") {
      const hint = Buffer.from(JSON.stringify(Object.fromEntries(url.searchParams))).toString("base64url");
      const login = new URL(`${TOOL}/api/lti/login`);
      login.searchParams.set("iss", ISS);
      login.searchParams.set("login_hint", hint);
      login.searchParams.set("target_link_uri", `${TOOL}/api/lti/launch`);
      login.searchParams.set("client_id", CLIENT_ID);
      login.searchParams.set("lti_deployment_id", DEPLOYMENT);
      res.writeHead(302, { Location: login.toString() });
      return res.end();
    }

    // The tool sends the browser back: the LMS posts the signed ID token to the tool.
    if (path === "/auth") {
      const q = url.searchParams;
      if (q.get("client_id") !== CLIENT_ID || q.get("response_type") !== "id_token") {
        return send(res, 400, "bad request", "text/plain");
      }
      const hint = JSON.parse(Buffer.from(q.get("login_hint"), "base64url").toString());
      const token = await idToken(hint, q.get("nonce"));
      return send(
        res,
        200,
        `<!doctype html><html><body><form id="f" method="post" action="${escapeHtml(q.get("redirect_uri"))}">
<input type="hidden" name="id_token" value="${escapeHtml(token)}">
<input type="hidden" name="state" value="${escapeHtml(q.get("state"))}">
</form><script>document.getElementById("f").submit()</script></body></html>`,
        "text/html",
      );
    }

    // The tool asks for access to send scores. Only a request signed with the tool's key gets it.
    if (path === "/token" && req.method === "POST") {
      const form = new URLSearchParams(await readBody(req));
      try {
        await jwtVerify(form.get("client_assertion") ?? "", toolKeys, {
          issuer: CLIENT_ID,
          subject: CLIENT_ID,
          audience: `${ISS}/token`,
        });
        if (form.get("grant_type") !== "client_credentials" || form.get("scope") !== SCORE_SCOPE) {
          throw new Error("bad grant");
        }
      } catch {
        state.refusedTokens++;
        return send(res, 400, { error: "invalid_client" });
      }
      const token = `fake-access-${++state.tokensIssued}`;
      accessTokens.add(token);
      return send(res, 200, {
        access_token: token,
        token_type: "Bearer",
        expires_in: 3600,
        scope: SCORE_SCOPE,
      });
    }

    const score = /^\/lineitems\/([\w-]+)\/scores$/.exec(path);
    if (score && req.method === "POST") {
      const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");
      if (!accessTokens.has(bearer)) return send(res, 401, { error: "unauthorized" });
      if (req.headers["content-type"] !== "application/vnd.ims.lis.v1.score+json") {
        return send(res, 415, { error: "wrong type" });
      }
      state.scores.push({ lineItem: score[1], query: url.search, ...JSON.parse(await readBody(req)) });
      return send(res, 200, {});
    }

    // The instructor's choice comes back from the picker.
    if (path === "/dl-return" && req.method === "POST") {
      const form = new URLSearchParams(await readBody(req));
      const { payload } = await jwtVerify(form.get("JWT") ?? "", toolKeys, {
        issuer: CLIENT_ID,
        audience: ISS,
      });
      state.deepLinks.push(payload);
      return send(
        res,
        200,
        "<!doctype html><html><body><h1>Deep link received</h1></body></html>",
        "text/html",
      );
    }
    return send(res, 404, { error: "not found" });
  } catch (error) {
    return send(res, 500, { error: String(error?.message ?? error) });
  }
}).listen(PORT, () => console.log(`Fake LTI platform on ${ISS}`));
