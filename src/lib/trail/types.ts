import type { LegStatus, TrailSummary } from "./progress";
import type { LegTypeName, TrailSettings } from "./schema";

// What the Trail screens receive.

export type DashboardTrail = {
  id: string;
  title: string;
  status: "DRAFT" | "PUBLISHED";
  shareSlug: string;
  legCount: number;
  learnerCount: number;
};

/** Instructor-only. */
export type EditorLeg = {
  id: string;
  type: LegTypeName;
  title: string;
  counts: boolean;
  /** Text page body (rich text HTML) */
  html: string;
  lessonId: string | null;
  /** For video and question sections: the lesson behind the section, when it still exists */
  lesson: {
    title: string;
    status: "DRAFT" | "PUBLISHED";
    questionCount: number;
    points: number;
    /** Attempts by real learners at this lesson */
    learnerCount: number;
  } | null;
};

export type EditorTrail = {
  id: string;
  title: string;
  description: string;
  status: "DRAFT" | "PUBLISHED";
  shareSlug: string;
  settings: TrailSettings;
  legs: EditorLeg[];
  /** The instructor's video lessons, to pick from */
  lessons: { id: string; title: string; status: "DRAFT" | "PUBLISHED" }[];
  learnerCount: number;
};

export type TrailResult = { ok: true; trail: EditorTrail } | { ok: false; error: string };

/** The learner's view of a Trail. */
export type TrailView = {
  slug: string;
  title: string;
  description: string | null;
  inOrder: boolean;
  summary: TrailSummary;
};

export type { LegStatus };
