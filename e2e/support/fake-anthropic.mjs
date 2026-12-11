// A stand-in for the Anthropic API in the end-to-end tests. It answers POST /v1/messages with a
// fixed set of question drafts and remembers the last request, so a test can read it at /_state.
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_AI_PORT ?? 4030);
const KEY = "e2e-ai-key-0001";
const state = { calls: 0, last: null, betas: null };

const answer = {
  questions: [
    {
      video: 1,
      time: "0:40",
      type: "multiple_choice",
      question: "Where does most stream water come from between storms?",
      choices: [
        { text: "Groundwater", correct: true },
        { text: "Morning dew", correct: false, feedback: "Dew adds almost nothing to a stream." },
        { text: "City pipes", correct: false, feedback: "The video does not mention pipes." },
      ],
      explanation: "The video says groundwater feeds streams between storms.",
    },
    {
      video: 1,
      time: "1:20",
      type: "free_response",
      question: "Explain why a paved watershed floods faster.",
      rubric: "Mentions less water soaking in and faster runoff.",
      explanation: "Pavement stops water from soaking into the ground.",
    },
    // Outside the video: the app must leave this one out.
    { video: 1, time: "9:00", type: "multiple_choice", question: "Too late?", choices: [] },
  ],
};

const REPORT =
  "1. Most confusing moments\n0:30 to 1:00: students are unsure how groundwater reaches the stream (2 notes).\n\n3. What to do\nPost a short clarification about groundwater.";

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === "/_health") return send(res, 200, { ok: true });
  if (url.pathname === "/_state") return send(res, 200, state);
  if (req.method !== "POST" || url.pathname !== "/v1/messages") return send(res, 404, {});
  // The SDK sends the key in one of these two headers, depending on its version.
  if (req.headers["x-api-key"] !== KEY && req.headers.authorization !== `Bearer ${KEY}`) {
    return send(res, 401, { type: "error", error: { type: "authentication_error", message: "bad key" } });
  }
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    state.calls += 1;
    state.last = JSON.parse(raw);
    state.betas = req.headers["anthropic-beta"] ?? null;
    // The class notes report asks for plain text, not question drafts.
    const report = JSON.stringify(state.last.system ?? "").includes("where students struggle");
    send(res, 200, {
      id: "msg_e2e",
      type: "message",
      role: "assistant",
      model: state.last.model,
      content: [{ type: "text", text: report ? REPORT : "```json\n" + JSON.stringify(answer) + "\n```" }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1200, output_tokens: 340 },
    });
  });
}).listen(PORT, () => console.log(`Fake Anthropic API on ${PORT}`));
