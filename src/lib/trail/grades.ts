import { canvasName, toCsv } from "@/lib/gradebook/csv";
import { countedAttempt } from "@/lib/gradebook/summary";
import type { GbLearner } from "@/lib/gradebook/types";
import { type LegInput, type LegWork, trailSummary } from "./progress";

// The instructor's Trail grades: one row per learner, one column per section, one combined score.

export type LegLearner = { key: string; name: string; email: string | null; work: LegWork };

export type TrailGradeRow = {
  key: string;
  name: string;
  email: string | null;
  /** Work per section ID. A missing entry means the learner has not opened that section. */
  legs: Record<string, LegWork | undefined>;
  score: number;
  maxScore: number;
  ungraded: number;
  doneCount: number;
  complete: boolean;
};

export type TrailGrades = {
  trailId: string;
  title: string;
  legs: (LegInput & { lessonId: string | null })[];
  maxScore: number;
  rows: TrailGradeRow[];
};

/** The same key the lesson gradebook uses: the email in lower case, or the learner ID. */
export function learnerKey(learner: { id: string; email: string | null }): string {
  return learner.email?.trim().toLowerCase() || `id:${learner.id}`;
}

/** One section's learners, from that section's lesson gradebook (the counted attempt). */
export function legLearners(learners: GbLearner[]): LegLearner[] {
  return learners.map((learner) => {
    const attempt = countedAttempt(learner);
    return {
      key: learner.key,
      name: learner.name,
      email: learner.email,
      work: { started: true, done: attempt.completed, score: attempt.score, ungraded: attempt.ungraded },
    };
  });
}

export type RosterEntry = { key: string; name: string; email: string | null };

/**
 * One row per person on the roster (the learners who joined the Trail). Work by someone who
 * took a section's lesson outside the Trail and never joined it is left out.
 */
export function trailGrid(
  legs: LegInput[],
  perLeg: Record<string, LegLearner[]>,
  roster: RosterEntry[],
): TrailGradeRow[] {
  const people = new Map<string, { name: string; email: string | null; legs: Record<string, LegWork> }>();
  for (const entry of roster) {
    if (!people.has(entry.key)) people.set(entry.key, { name: entry.name, email: entry.email, legs: {} });
  }
  for (const leg of legs) {
    for (const learner of perLeg[leg.id] ?? []) {
      const person = people.get(learner.key);
      if (!person) continue;
      const before = person.legs[leg.id];
      // Two sign-ins under one email: finished work wins over unfinished work.
      if (!before || (!before.done && learner.work.done)) person.legs[leg.id] = learner.work;
    }
  }
  const rows: TrailGradeRow[] = [];
  for (const [key, person] of people) {
    // Locking does not change a score, so the grid reads every section as open.
    const summary = trailSummary(legs, person.legs, false);
    rows.push({
      key,
      name: person.name,
      email: person.email,
      legs: person.legs,
      score: summary.score,
      maxScore: summary.maxScore,
      ungraded: summary.ungraded,
      doneCount: summary.doneCount,
      complete: summary.complete,
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** One row per learner with every section's score. */
export function trailCsv(grades: TrailGrades): string {
  const header: (string | number)[] = [
    "Learner",
    "Email",
    "Sections done",
    "Sections",
    "Score",
    "Points possible",
    "Percent",
    "Answers waiting for grading",
  ];
  const shown = grades.legs.filter((leg) => leg.available);
  shown.forEach((leg, index) => {
    const name = `S${index + 1} ${leg.title}`.slice(0, 80);
    header.push(`${name} (status)`);
    if (leg.maxScore > 0) header.push(`${name} (score of ${leg.maxScore}${leg.counts ? "" : ", practice"})`);
  });
  const rows: (string | number | null)[][] = [header];
  for (const row of grades.rows) {
    const line: (string | number | null)[] = [
      row.name,
      row.email,
      row.doneCount,
      shown.length,
      row.score,
      row.maxScore,
      row.maxScore > 0 ? Math.round((row.score / row.maxScore) * 1000) / 10 : null,
      row.ungraded,
    ];
    for (const leg of shown) {
      const work = row.legs[leg.id];
      line.push(work?.done ? "Done" : work?.started ? "In progress" : "Not started");
      if (leg.maxScore > 0) line.push(work?.started ? work.score : null);
    }
    rows.push(line);
  }
  return toCsv(rows);
}

/**
 * A Canvas Grades import file with the combined score. A cell stays empty until the learner has
 * finished every section and nothing waits on grading, so an import never writes a partial score.
 */
export function trailCanvasCsv(grades: TrailGrades): string {
  const assignment =
    grades.title
      .replace(/[\r\n]+/g, " ")
      .trim()
      .replace(/\((\d+)\)$/, "[$1]") || "Switchback Trail";
  const rows: (string | number | null)[][] = [
    ["Student", "ID", "SIS User ID", "SIS Login ID", "Section", assignment],
    ["    Points Possible", "", "", "", "", grades.maxScore],
  ];
  for (const row of grades.rows) {
    const final = row.complete && row.ungraded === 0;
    rows.push([canvasName(row.name), "", "", row.email ?? "", "", final ? row.score : null]);
  }
  return toCsv(rows);
}
