"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { EditorLesson } from "@/lib/editor/types";
import type { LessonSettings } from "@/lib/lesson/settings";

const fieldClass =
  "rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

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
  onSave: (input: {
    title: string;
    description: string;
    folderId: string | null;
    dueAt: string | null;
    settings: LessonSettings;
  }) => void;
};

export function SettingsPanel({ lesson, busy, onSave }: Props) {
  const id = useId();
  const [title, setTitle] = useState(lesson.title);
  const [description, setDescription] = useState(lesson.description);
  const [folderId, setFolderId] = useState(lesson.folderId ?? "");
  const [due, setDue] = useState(() => toLocalInput(lesson.dueAt));
  const [settings, setSettings] = useState(lesson.settings);

  return (
    <form
      className="flex max-w-2xl flex-col gap-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const date = due ? new Date(due) : null;
        onSave({
          title,
          description,
          folderId: folderId || null,
          dueAt: date && !Number.isNaN(date.getTime()) ? date.toISOString() : null,
          settings,
        });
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
              checked={settings[toggle.key]}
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
      <Button type="submit" className="self-start" disabled={busy}>
        Save settings
      </Button>
    </form>
  );
}
