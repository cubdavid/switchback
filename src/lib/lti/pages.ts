// The small standalone pages Switchback shows inside the LMS frame during a launch: an error,
// the lesson picker for Deep Linking and the form that carries the answer back to the LMS.
// They are plain HTML so they load fast and work before any sign-in exists.

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const STYLE = `
  :root { color-scheme: light; }
  body { margin: 0; padding: 24px; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1a2530; background: #fff; }
  main { max-width: 640px; margin: 0 auto; }
  h1 { font-size: 1.5rem; margin: 0 0 12px; color: #00578b; }
  h2 { font-size: 1.1rem; margin: 20px 0 8px; }
  fieldset { border: 1px solid #c5ced6; border-radius: 8px; margin: 0 0 16px; padding: 12px 16px; }
  legend { font-weight: 600; padding: 0 6px; }
  label { display: flex; gap: 10px; align-items: baseline; padding: 6px 4px; border-radius: 6px; }
  label:hover { background: #f1f5f8; }
  .points { color: #4a5a68; font-size: 0.9rem; }
  button { font: inherit; font-weight: 600; color: #fff; background: #00578b; border: 0; border-radius: 8px; padding: 10px 18px; cursor: pointer; }
  button:hover { background: #004670; }
  :focus-visible { outline: 3px solid #00578b; outline-offset: 3px; box-shadow: 0 0 0 3px #fff; }
  input[type="radio"] { width: 18px; height: 18px; accent-color: #00578b; }
  .note { color: #4a5a68; }
`;

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

export function errorPage(message: string): string {
  return page(
    "Switchback did not open",
    `<h1>Switchback did not open</h1>\n<p role="alert">${escapeHtml(message)}</p>`,
  );
}

export type PickerEntry = { value: string; title: string; points: number };

const pointsText = (points: number) =>
  points > 0 ? `${points} ${points === 1 ? "point" : "points"}` : "no points";

function group(legend: string, entries: PickerEntry[]): string {
  if (entries.length === 0) return "";
  const rows = entries
    .map(
      (entry) =>
        `<label><input type="radio" name="choice" value="${escapeHtml(entry.value)}" required>` +
        `<span>${escapeHtml(entry.title)} <span class="points">(${pointsText(entry.points)})</span></span></label>`,
    )
    .join("\n");
  return `<fieldset>\n<legend>${escapeHtml(legend)}</legend>\n${rows}\n</fieldset>`;
}

/** The instructor chooses one published lesson or Trail to place in the course. */
export function pickerPage(input: {
  action: string;
  ticket: string;
  lessons: PickerEntry[];
  trails: PickerEntry[];
}): string {
  if (input.lessons.length + input.trails.length === 0) {
    return page(
      "Choose a lesson or Trail",
      `<h1>Nothing is published yet</h1>\n<p>Publish a lesson or Trail in Switchback first. Then open this tool again.</p>`,
    );
  }
  return page(
    "Choose a lesson or Trail",
    `<h1>Choose a lesson or Trail</h1>
<p class="note">Your published work is listed here. Scores go to the gradebook when the activity has points.</p>
<form method="post" action="${escapeHtml(input.action)}">
<input type="hidden" name="ticket" value="${escapeHtml(input.ticket)}">
${group("Lessons", input.lessons)}
${group("Trails", input.trails)}
<button type="submit">Add to course</button>
</form>`,
  );
}

/** Carries the signed answer back to the LMS. The form sends itself; the button is the fallback. */
export function returnPage(returnUrl: string, jwt: string): string {
  return page(
    "Returning to your course",
    `<h1>Returning to your course</h1>
<form id="back" method="post" action="${escapeHtml(returnUrl)}">
<input type="hidden" name="JWT" value="${escapeHtml(jwt)}">
<p role="status">Sending your choice to the LMS.</p>
<button type="submit">Continue</button>
</form>
<script>document.getElementById("back").submit();</script>`,
  );
}

export function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
