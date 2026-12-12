"use client";

import type { SaveState } from "@/lib/editor/autosave";
import { type SaveResult, useAutoSave } from "./use-auto-save";
import { notesScored, targetText } from "@/lib/notes/notes";
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { EditorLesson } from "@/lib/editor/types";
import type { LessonSettings } from "@/lib/lesson/settings";

const fieldClass =
  "rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/** Turns a stored ISO time into the value a datetime-local field expects (local time). */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const TOGGLES: { key: keyof LessonSettings; label: string; help: string }[] = [
  {
    key: "allowSkipAhead",
    label: "Let learners skip ahead",
    help: "When off, a learner who drags past the furthest point watched is sent back. This block is best-effort on YouTube and Vimeo.",
  },
  {
    key: "allowSpeedChange",
    label: "Let learners change the playback speed",
    help: "When off, the speed is set back to normal. Best-effort on YouTube and Vimeo.",
  },
  {
    key: "allowRetakes",
    label: "Let learners retake the lesson",
    help: "A retake starts a new attempt and resets the score.",
  },
  { key: "showCaptions", label: "Offer captions", help: "Uses the caption files you upload." },
  {
    key: "showTranscript",
    label: "Show the searchable transcript",
    help: "Uses the caption files you upload.",
  },
];

type Props = {
  lesson: EditorLesson;
  busy: boolean;
  /** Settings save themselves a moment after each change. */
  autoSave: (input: SettingsInput) => Promise<SaveResult>;
  onSaveState: (state: SaveState) => void;
  registerFlush?: (flush: () => Promise<boolean>) => () => void;
};

export type SettingsInput = {
  title: string;
  description: string;
  folderId: string | null;
  dueAt: string | null;
  settings: LessonSettings;
};

export function SettingsPanel({ lesson, autoSave, onSaveState, registerFlush }: Props) {
  const id = useId();
  const [title, setTitle] = useState(lesson.title);
  const [description, setDescription] = useState(lesson.description);
  const [folderId, setFolderId] = useState(lesson.folderId ?? "");
  const [due, setDue] = useState(() => toLocalInput(lesson.dueAt));
  const [settings, setSettings] = useState(lesson.settings);

  const date = due ? new Date(due) : null;
  const { flush } = useAutoSave<SettingsInput>(
    {
      title,
      description,
      folderId: folderId || null,
      dueAt: date && !Number.isNaN(date.getTime()) ? date.toISOString() : null,
      settings,
    },
    { enabled: true, save: autoSave, onState: onSaveState, register: registerFlush },
  );

  return (
    <form
      className="flex max-w-2xl flex-col gap-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void flush();
      }}
    >
      <h2 className="text-lg font-semibold">Lesson settings</h2>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>Lesson title</Label>
        <Input id={`${id}-title`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-desc`}>Description (learners see this under the title)</Label>
        <textarea
          id={`${id}-desc`}
          rows={3}
          maxLength={2000}
          className={fieldClass}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-folder`}>Folder</Label>
          <select
            id={`${id}-folder`}
            className={`${fieldClass} h-8 py-0`}
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
          >
            <option value="">No folder</option>
            {lesson.folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-due`}>Due date (optional, your local time)</Label>
          <Input
            id={`${id}-due`}
            type="datetime-local"
            className="w-56"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </div>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">Playback rules</legend>
        {TOGGLES.map((toggle) => (
          <div key={toggle.key} className="flex items-start gap-2">
            <input
              id={`${id}-${toggle.key}`}
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              checked={settings[toggle.key] === true}
              aria-describedby={`${id}-${toggle.key}-help`}
              onChange={(e) => setSettings({ ...settings, [toggle.key]: e.target.checked })}
            />
            <div className="flex flex-col">
              <label htmlFor={`${id}-${toggle.key}`} className="text-sm font-medium">
                {toggle.label}
              </label>
              <span id={`${id}-${toggle.key}-help`} className="text-sm text-muted-foreground">
                {toggle.help}
              </span>
            </div>
          </div>
        ))}
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">Class notes</legend>
        <div className="flex items-start gap-2">
          <input
            id={`${id}-notes`}
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            checked={settings.notesEnabled}
            aria-describedby={`${id}-notes-help`}
            onChange={(e) => setSettings({ ...settings, notesEnabled: e.target.checked })}
          />
          <div className="flex flex-col">
            <label htmlFor={`${id}-notes`} className="text-sm font-medium">
              Let learners post notes on the video
            </label>
            <span id={`${id}-notes-help`} className="text-sm text-muted-foreground">
              Learners post timestamped notes and questions, reply and upvote. Classmates see a first name and
              last initial. Manage groups and posts in the Notes section.
            </span>
          </div>
        </div>
        {settings.notesEnabled && (
          <div className="flex flex-col gap-3 pl-6">
            <div className="flex flex-wrap items-end gap-4">
              {(
                [
                  ["notesPoints", "Points for taking part", 100],
                  ["notesTargetNotes", "Notes needed", 20],
                  ["notesTargetReplies", "Replies needed", 20],
                ] as const
              ).map(([key, label, max]) => (
                <div key={key} className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-${key}`}>{label}</Label>
                  <Input
                    id={`${id}-${key}`}
                    type="number"
                    min={0}
                    max={max}
                    step={key === "notesPoints" ? 0.5 : 1}
                    className="w-28"
                    value={Number.isNaN(settings[key]) ? "" : settings[key]}
                    onChange={(e) => setSettings({ ...settings, [key]: e.target.valueAsNumber })}
                  />
                </div>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {notesScored(settings)
                ? `A learner earns ${settings.notesPoints} point${settings.notesPoints === 1 ? "" : "s"} after posting ${targetText(settings)}. The points are all or nothing and join the lesson score. They count posts, not quality.`
                : "With 0 points, notes do not change the lesson score."}
            </p>
          </div>
        )}
      </fieldset>
      <p className="text-sm text-muted-foreground">Settings save by themselves. The status is at the top.</p>
    </form>
  );
}
