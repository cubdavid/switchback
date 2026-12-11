import { countedAttempt, responseScore } from "./summary";
import type { Gradebook } from "./types";

/**
 * One CSV cell. Quotes when needed. Text that a spreadsheet would run as a formula (it starts
 * with =, +, - or @) gets a leading apostrophe, because learners type these answers.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  // A plain number such as -5 or +3 is data, not a formula.
  const risky = /^[=+\-@\t\r]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value);
  const safe = risky ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Every attempt by every learner, one row each, with each answer and its score. */
export function attemptsCsv(gradebook: Gradebook): string {
  const header: (string | number)[] = [
    "Learner",
    "Email",
    "Attempt",
    "Counts for grade",
    "Status",
    "Started (UTC)",
    "Completed (UTC)",
    "Minutes spent",
    "Score",
    "Points possible",
    "Percent",
    "Answers waiting for grading",
  ];
  const notes = gradebook.notesMaxScore > 0;
  if (notes) header.push(`Class notes (score of ${gradebook.notesMaxScore})`);
  gradebook.interactions.forEach((interaction, index) => {
    const name = `Q${index + 1} ${interaction.promptText}`.slice(0, 80);
    header.push(`${name} (answer)`, `${name} (score of ${interaction.points})`, `${name} (comment)`);
  });
  const rows: (string | number | null)[][] = [header];
  for (const learner of gradebook.learners) {
    const counted = countedAttempt(learner);
    for (const attempt of learner.attempts) {
      const row: (string | number | null)[] = [
        learner.name,
        learner.email,
        attempt.order,
        attempt === counted ? "yes" : "no",
        attempt.completed ? "Completed" : "In progress",
        attempt.startedAt.replace("T", " ").slice(0, 19),
        attempt.completedAt ? attempt.completedAt.replace("T", " ").slice(0, 19) : "",
        Math.round(attempt.timeSpentSec / 6) / 10,
        attempt.score,
        attempt.maxScore,
        attempt.maxScore > 0 ? Math.round((attempt.score / attempt.maxScore) * 1000) / 10 : null,
        attempt.ungraded,
      ];
      if (notes) row.push(attempt.notesScore);
      for (const interaction of gradebook.interactions) {
        const response = attempt.responses.find((r) => r.interactionId === interaction.id);
        row.push(
          response?.answerText ?? "",
          response && interaction.points > 0 ? responseScore(response) : null,
          response?.comment ?? "",
        );
      }
      rows.push(row);
    }
  }
  return toCsv(rows);
}

/** "Last, First" the way the Canvas gradebook lists students. */
export function canvasName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2 || name.includes(",")) return name.trim();
  return `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(" ")}`;
}

/**
 * A file in the layout Canvas accepts under Grades, Import. One row per learner with the score
 * of the counted attempt, once the attempt is complete and fully graded. Canvas matches students by ID, SIS User ID or SIS Login ID. Share-link
 * learners have only an email, which goes in SIS Login ID.
 */
export function canvasCsv(gradebook: Gradebook): string {
  // Canvas reads "(123)" at the end of a column name as an assignment ID.
  const assignment =
    gradebook.title
      .replace(/[\r\n]+/g, " ")
      .trim()
      .replace(/\((\d+)\)$/, "[$1]") || "Switchback lesson";
  const rows: (string | number | null)[][] = [
    ["Student", "ID", "SIS User ID", "SIS Login ID", "Section", assignment],
    ["    Points Possible", "", "", "", "", gradebook.maxScore],
  ];
  for (const learner of gradebook.learners) {
    const attempt = countedAttempt(learner);
    // Canvas skips empty cells. A lesson still in progress or waiting on a grade stays empty,
    // so an import never writes a partial score over a Canvas grade.
    const final = attempt.completed && attempt.ungraded === 0;
    rows.push([canvasName(learner.name), "", "", learner.email ?? "", "", final ? attempt.score : null]);
  }
  return toCsv(rows);
}
