import { crc32 } from "node:zlib";
import { SCORM_MESSAGES } from "./messages";

// A SCORM 1.2 package for Canvas (or any LMS). The package is a thin wrapper: a manifest and one
// launcher page. The launcher opens the live Switchback activity in a frame, tells it who the
// student is and passes the score on to the LMS. Answers stay in Switchback.

const xml = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export function scormManifest(id: string, title: string): string {
  const safeId = id.replace(/[^A-Za-z0-9_-]/g, "") || "activity";
  const safeTitle = xml(title.trim() || "Switchback activity");
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="switchback-${safeId}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="switchback-org">
    <organization identifier="switchback-org">
      <title>${safeTitle}</title>
      <item identifier="switchback-item" identifierref="switchback-resource">
        <title>${safeTitle}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="switchback-resource" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html" />
    </resource>
  </resources>
</manifest>
`;
}

/**
 * The launcher page. `activityUrl` is the full address of the lesson or Trail. The script talks
 * only to that origin, and only to the frame it opened.
 */
export function scormLauncher(activityUrl: string, title: string): string {
  const url = new URL(activityUrl);
  url.searchParams.set("scorm", "1");
  const safeTitle = xml(title.trim() || "Switchback activity");
  // JSON inside a script tag: keep "<" out so the text cannot close the tag.
  const config = JSON.stringify({
    url: url.toString(),
    origin: url.origin,
    messages: SCORM_MESSAGES,
  }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  html, body { height: 100%; margin: 0; font-family: system-ui, sans-serif; }
  main { display: flex; flex-direction: column; height: 100%; }
  h1 { margin: 0; padding: 8px 12px 0; font-size: 18px; }
  #note:empty { display: none; }
  iframe { flex: 1; width: 100%; border: 0; min-height: 600px; }
  p { margin: 0; padding: 8px 12px; font-size: 14px; }
  #note { background: #fff4d6; color: #1a1a1a; }
</style>
</head>
<body>
<main>
<h1>${safeTitle}</h1>
<p id="note" role="status"></p>
<p><a id="direct" target="_blank" rel="noopener">Open “${safeTitle}” in a new tab</a> if the activity does not load. Your score reaches the gradebook only from this page.</p>
<iframe id="activity" title="${safeTitle}" allow="fullscreen; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
</main>
<script>
(function () {
  var config = ${config};
  var frame = document.getElementById("activity");
  var note = document.getElementById("note");
  document.getElementById("direct").href = config.url;

  // SCORM 1.2: the LMS offers an object named API on a parent window or on the opener.
  function findApi(start) {
    var win = start, hops = 0;
    while (win && hops < 12) {
      // A window on another site refuses the lookup. Keep climbing past it.
      try { if (win.API) return win.API; } catch (e) {}
      var up = null;
      try { up = win.parent; } catch (e) {}
      if (!up || up === win) break;
      win = up;
      hops += 1;
    }
    return null;
  }
  var api = findApi(window);
  if (!api && window.opener) api = findApi(window.opener);

  function call(name, a, b) {
    try {
      if (!api) return "";
      return b === undefined ? api[name](a) : api[name](a, b);
    } catch (e) {
      return "";
    }
  }

  var learner = { name: "", id: "" };
  if (api) {
    call("LMSInitialize", "");
    learner.id = String(call("LMSGetValue", "cmi.core.student_id") || "");
    learner.name = String(call("LMSGetValue", "cmi.core.student_name") || "");
    var status = String(call("LMSGetValue", "cmi.core.lesson_status") || "");
    if (status === "" || status === "not attempted") {
      call("LMSSetValue", "cmi.core.lesson_status", "incomplete");
      call("LMSCommit", "");
    }
  } else {
    note.textContent = "This page is not connected to a gradebook. Open the activity from your course to have your score recorded.";
  }

  window.addEventListener("message", function (event) {
    if (event.origin !== config.origin || event.source !== frame.contentWindow) return;
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === config.messages.ready) {
      frame.contentWindow.postMessage(
        { type: config.messages.learner, name: learner.name, id: learner.id, tracked: Boolean(api) },
        config.origin
      );
    }
    if (data.type === config.messages.score && api) {
      var percent = Number(data.percent);
      if (data.complete === true && isFinite(percent)) {
        percent = Math.min(100, Math.max(0, percent));
        call("LMSSetValue", "cmi.core.score.min", "0");
        call("LMSSetValue", "cmi.core.score.max", "100");
        call("LMSSetValue", "cmi.core.score.raw", String(percent));
        call("LMSSetValue", "cmi.core.lesson_status", "completed");
        call("LMSCommit", "");
      }
      // Unfinished work writes nothing: a finished record in the LMS is never set back.
    }
  });

  var finished = false;
  function finish() {
    if (finished || !api) return;
    finished = true;
    call("LMSCommit", "");
    call("LMSFinish", "");
  }
  window.addEventListener("pagehide", finish);
  window.addEventListener("beforeunload", finish);

  frame.src = config.url;
})();
</script>
</body>
</html>
`;
}

// ---------- Zip ----------

/** A zip file with no compression. The package holds two small text files. */
export function zipStore(files: { name: string; text: string }[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // A fixed date keeps the file identical from one download to the next: 2026-01-01 00:00.
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.text);
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // names are UTF-8
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, dosTime, true);
    entry.setUint16(14, dosDate, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);

    offset += 30 + name.length + data.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The whole package for one lesson or Trail. */
export function scormPackage(id: string, title: string, activityUrl: string): Uint8Array {
  return zipStore([
    { name: "imsmanifest.xml", text: scormManifest(id, title) },
    { name: "index.html", text: scormLauncher(activityUrl, title) },
  ]);
}

/** A safe file name from a title. */
export function fileSlug(title: string, fallback: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || fallback
  );
}
