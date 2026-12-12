"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { SaveState } from "@/lib/editor/autosave";
import { type SaveResult, useAutoSave } from "./use-auto-save";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_CAPTION_FILE_BYTES } from "@/lib/captions";
import type { EditorClip } from "@/lib/editor/types";
import type { SkipSegment } from "@/lib/player/engine";
import { TimeField } from "./time-field";

type Props = {
  clip: EditorClip;
  duration: number | null;
  busy: boolean;
  getVideoTime: () => number | null;
  /** Trim, skips and the name save themselves a moment after each change. */
  autoSave: (input: ClipInput) => Promise<SaveResult>;
  onSaveState: (state: SaveState) => void;
  registerFlush?: (flush: () => Promise<boolean>) => () => void;
  onAddCaptions: (input: { text: string; label: string; language: string }) => void;
  onRemoveCaptions: (trackId: string) => void;
  onError: (message: string) => void;
};

export type ClipInput = {
  title: string;
  startSec: number;
  endSec: number | null;
  durationSec: number | null;
  skipSegments: SkipSegment[];
};

/** Trim, skipped parts and caption files for one video part. */
export function ClipPanel(props: Props) {
  const { clip, duration, busy, getVideoTime } = props;
  const id = useId();
  const [title, setTitle] = useState(clip.title);
  const [startSec, setStartSec] = useState(clip.startSec);
  const [endSec, setEndSec] = useState<number | null>(clip.endSec);
  const [skips, setSkips] = useState<(SkipSegment & { key: number })[]>(() =>
    clip.skipSegments.map((s, key) => ({ ...s, key })),
  );
  const nextKey = useRef(clip.skipSegments.length);
  const [label, setLabel] = useState("English");
  const [language, setLanguage] = useState("en");
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return props.onError("Choose a .vtt or .srt caption file first.");
    if (file.size > MAX_CAPTION_FILE_BYTES) return props.onError("Caption files must be under 2 MB.");
    props.onAddCaptions({ text: await file.text(), label, language });
    if (fileRef.current) fileRef.current.value = "";
  }

  // The video's length is not part of what triggers a save: it arrives from the player.
  const durationRef = useRef(duration ?? clip.durationSec);
  useEffect(() => {
    durationRef.current = duration ?? clip.durationSec;
  });
  const { flush } = useAutoSave(
    { title, startSec, endSec, skipSegments: skips.map(({ startSec, endSec }) => ({ startSec, endSec })) },
    {
      enabled: true,
      save: (value) => props.autoSave({ ...value, durationSec: durationRef.current }),
      onState: props.onSaveState,
      register: props.registerFlush,
    },
  );

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void flush();
        }}
      >
        <h3 className="text-base font-semibold">Trim and skip</h3>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-title`}>Name of this video part (optional)</Label>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-4">
          <TimeField
            label="Start playing at"
            value={startSec}
            onChange={(seconds) => setStartSec(seconds ?? 0)}
            getVideoTime={getVideoTime}
          />
          <TimeField
            label="Stop playing at"
            value={endSec}
            optional
            onChange={setEndSec}
            getVideoTime={getVideoTime}
            help="Leave empty to play to the end."
          />
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-medium">Parts to skip</legend>
          {skips.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nothing is skipped. Add a part and the player passes over it for every learner.
            </p>
          )}
          {skips.map((skip, index) => (
            <div key={skip.key} className="flex flex-wrap items-end gap-4 surface p-3">
              <TimeField
                label={`Skip ${index + 1} from`}
                value={skip.startSec}
                onChange={(seconds) =>
                  setSkips(skips.map((s) => (s.key === skip.key ? { ...s, startSec: seconds ?? 0 } : s)))
                }
                getVideoTime={getVideoTime}
              />
              <TimeField
                label={`Skip ${index + 1} to`}
                value={skip.endSec}
                onChange={(seconds) =>
                  setSkips(skips.map((s) => (s.key === skip.key ? { ...s, endSec: seconds ?? 0 } : s)))
                }
                getVideoTime={getVideoTime}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSkips(skips.filter((s) => s.key !== skip.key))}
              >
                Remove<span className="sr-only"> skip {index + 1}</span>
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={skips.length >= 50}
            onClick={() => {
              const at = getVideoTime() ?? startSec;
              setSkips([...skips, { key: nextKey.current++, startSec: at, endSec: at + 10 }]);
            }}
          >
            Add a part to skip
          </Button>
        </fieldset>
      </form>

      <section aria-labelledby={`${id}-captions`} className="flex flex-col gap-3">
        <h3 id={`${id}-captions`} className="text-base font-semibold">
          Captions and transcript
        </h3>
        <p className="text-sm text-muted-foreground">
          Upload a .vtt or .srt file. Switchback stores the text now. The searchable transcript panel for
          learners arrives in a later stage. The video keeps its own caption button.
        </p>
        {clip.captions.length > 0 && (
          <ul className="flex flex-col gap-2">
            {clip.captions.map((track) => (
              <li
                key={track.id}
                className="flex flex-wrap items-center justify-between gap-2 surface px-3 py-2 text-sm"
              >
                <span>
                  {track.label} ({track.language}), {track.cueCount} {track.cueCount === 1 ? "line" : "lines"}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => props.onRemoveCaptions(track.id)}
                >
                  Remove<span className="sr-only"> {track.label} captions</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={upload} className="flex flex-wrap items-end gap-4" noValidate>
          <div className="flex min-w-0 max-w-full flex-col gap-1.5">
            <Label htmlFor={`${id}-file`}>Caption file</Label>
            <input
              id={`${id}-file`}
              ref={fileRef}
              type="file"
              accept=".vtt,.srt,text/vtt"
              className="max-w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-label`}>Label</Label>
            <Input
              id={`${id}-label`}
              className="w-36"
              value={label}
              maxLength={100}
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-lang`}>Language code</Label>
            <Input
              id={`${id}-lang`}
              className="w-24"
              value={language}
              maxLength={20}
              onChange={(event) => setLanguage(event.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" disabled={busy}>
            Upload captions
          </Button>
        </form>
      </section>
    </div>
  );
}
