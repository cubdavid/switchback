import type { LessonSettings } from "@/lib/lesson/settings";
import type { SkipSegment } from "@/lib/player/engine";
import type { InteractionDraft } from "./defaults";

// What the editor screens receive. Instructor-only: these carry correct answers.

export type EditorCaption = { id: string; label: string; language: string; cueCount: number };

export type EditorClip = {
  id: string;
  position: number;
  provider: "YOUTUBE" | "VIMEO";
  videoRef: string;
  title: string;
  durationSec: number | null;
  startSec: number;
  endSec: number | null;
  skipSegments: SkipSegment[];
  captions: EditorCaption[];
};

export type EditorInteraction = InteractionDraft & { id: string; responseCount: number };

export type EditorLesson = {
  id: string;
  kind: "VIDEO" | "QUESTIONS";
  /** The Trail a questions lesson belongs to, for the way back */
  trail: { id: string; title: string; legType: string } | null;
  title: string;
  description: string;
  status: "DRAFT" | "PUBLISHED";
  shareSlug: string;
  copyToken: string | null;
  /** ISO date-time or null */
  dueAt: string | null;
  folderId: string | null;
  settings: LessonSettings;
  clips: EditorClip[];
  interactions: EditorInteraction[];
  folders: { id: string; name: string }[];
  /** Real learners have started this lesson (previews by the instructor do not count). */
  learnerCount: number;
};

export type ActionResult<T = undefined> =
  (T extends undefined ? { ok: true } : { ok: true; data: T }) | { ok: false; error: string };

export type LessonResult = { ok: true; lesson: EditorLesson } | { ok: false; error: string };

export type DashboardLesson = {
  id: string;
  title: string;
  status: "DRAFT" | "PUBLISHED";
  shareSlug: string;
  folderId: string | null;
  interactionCount: number;
  learnerCount: number;
  updatedAt: string;
};

export type DashboardData = {
  folders: { id: string; name: string }[];
  lessons: DashboardLesson[];
};
