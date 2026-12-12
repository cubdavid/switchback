// Shapes passed between the server and the lesson player in the browser.
import type { InteractionTypeName, JumpTarget } from "@/lib/interactions/schema";
import type { LessonSettings } from "@/lib/lesson/settings";
import type { ResponseState } from "./attempts";
import type { SkipSegment } from "./engine";
import type { PublicInteraction } from "./public";

export type ClipView = {
  position: number;
  provider: "YOUTUBE" | "VIMEO";
  videoRef: string;
  title: string | null;
  startSec: number;
  endSec: number | null;
  durationSec: number | null;
  skipSegments: SkipSegment[];
};

export type OutlineItem = {
  id: string;
  clipPosition: number;
  timeSec: number;
  type: InteractionTypeName;
  points: number;
};

export type LessonView = {
  slug: string;
  title: string;
  description: string | null;
  settings: LessonSettings;
  clips: ClipView[];
  /** At least one video part has a caption file */
  hasCaptions: boolean;
  outline: OutlineItem[];
};

export type ResponseView = {
  tries: number;
  /** null means unlimited */
  attemptsLeft: number | null;
  /** Best score so far in points. null when not scored (yet). */
  score: number | null;
  state: ResponseState;
  canRetry: boolean;
  /** The latest submitted answer, to show what the learner entered */
  answer: unknown;
  /** A note from the instructor after grading, or null */
  comment: string | null;
};

export type AttemptView = {
  id: string;
  number: number;
  completed: boolean;
  clipPosition: number;
  positionSec: number;
  furthestSec: number;
  score: number;
  maxScore: number;
  /** Points still waiting on instructor grading */
  pendingPoints: number;
};

export type SessionState = {
  learnerName: string;
  /** The LMS verified who this is. "Start as someone else" is not offered. */
  fromLms: boolean;
  attempt: AttemptView;
  interactions: PublicInteraction[];
  responses: Record<string, ResponseView>;
  canRetake: boolean;
};

export type SubmitResult =
  | {
      ok: true;
      response: ResponseView;
      /** Feedback for this submission, already rendered to safe HTML */
      feedbackHtml: string[];
      /** How this submission did (the response state reflects the best try) */
      outcome: ResponseState;
      jump: JumpTarget | null;
      score: number;
      maxScore: number;
      pendingPoints: number;
    }
  | { ok: false; error: string };

export type PollResults = { total: number; counts: Record<string, number> } | null;

export type PostView = {
  id: string;
  parentId: string | null;
  authorName: string;
  isInstructor: boolean;
  mine: boolean;
  body: string;
  createdAt: string;
};

export type DiscussionView = { locked: boolean; posts: PostView[] };

/** What the lesson page knows about the visitor when it first renders. */
export type Visitor =
  | { kind: "new" }
  | { kind: "returning"; learnerName: string; fromLms: boolean }
  | { kind: "active"; session: SessionState };
