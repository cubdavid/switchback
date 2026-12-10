// A stand-in Canvas for the end-to-end tests. It answers the few REST calls Switchback makes
// and remembers what was created, so a test can read the result back at /_state.
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_CANVAS_PORT ?? 4010);
const TOKEN = "e2e-canvas-token-0001";
const state = { pages: [], assignments: [], moduleItems: [], grades: {} };
const students = [
  { id: 501, name: "Casey Canvas", email: "casey@canvas.test", login_id: "casey" },
  { id: 502, name: "Devon Canvas", email: null, login_id: "DEVON@canvas.test" },
];

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  if (path === "/_health") return send(res, 200, { ok: true });
  if (path === "/_state") return send(res, 200, state);
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { errors: [] });
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const body = raw ? JSON.parse(raw) : {};
    const base = `http://localhost:${PORT}`;
    if (req.method === "GET" && path === "/api/v1/users/self")
      return send(res, 200, { id: 9, name: "Pat Professor" });
    if (req.method === "GET" && path === "/api/v1/courses") {
      // Two pages, to exercise paging.
      if (url.searchParams.get("page") === "2")
        return send(res, 200, [{ id: 102, name: "Forest Ecology", course_code: "WILD 3800" }]);
      return send(res, 200, [{ id: 101, name: "Watershed Science", course_code: "WATS 1200" }], {
        Link: `<${base}/api/v1/courses?page=2>; rel="next"`,
      });
    }
    if (req.method === "GET" && path === "/api/v1/courses/101")
      return send(res, 200, { id: 101, name: "Watershed Science" });
    if (req.method === "GET" && path === "/api/v1/courses/101/modules")
      return send(res, 200, [{ id: 301, name: "Week 1" }]);
    if (req.method === "GET" && path === "/api/v1/courses/101/modules/301")
      return send(res, 200, { id: 301, name: "Week 1" });
    if (req.method === "POST" && path === "/api/v1/courses/101/pages") {
      const slug = `page-${state.pages.length + 1}`;
      state.pages.push({ slug, ...body.wiki_page });
      return send(res, 200, { url: slug, html_url: `${base}/courses/101/pages/${slug}` });
    }
    if (req.method === "POST" && path === "/api/v1/courses/101/assignments") {
      const id = 700 + state.assignments.length + 1;
      state.assignments.push({ id, ...body.assignment });
      return send(res, 200, { id, html_url: `${base}/courses/101/assignments/${id}` });
    }
    if (req.method === "PUT" && /^\/api\/v1\/courses\/101\/assignments\/\d+$/.test(path)) {
      const found = state.assignments.find((a) => String(a.id) === path.split("/").pop());
      if (found) Object.assign(found, body.assignment);
      return send(res, 200, { id: found?.id });
    }
    if (req.method === "POST" && path === "/api/v1/courses/101/modules/301/items") {
      state.moduleItems.push(body.module_item);
      return send(res, 200, { id: 1 });
    }
    if (req.method === "GET" && path === "/api/v1/courses/101/users") return send(res, 200, students);
    if (req.method === "POST" && /\/submissions\/update_grades$/.test(path)) {
      state.grades[path.split("/")[6]] = body.grade_data;
      return send(res, 200, { id: 1, workflow_state: "queued" });
    }
    if (req.method === "GET" && path === "/api/v1/progress/1") {
      return send(res, 200, { id: 1, workflow_state: "completed" });
    }
    return send(res, 404, { errors: [{ message: "not found" }] });
  });
}).listen(PORT);
