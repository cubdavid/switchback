"use client";

import { useEffect, useId, useState } from "react";
import type { SaveState } from "@/lib/editor/autosave";
import { type SaveResult, useAutoSave } from "./use-auto-save";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type InteractionDraft, nextChoiceId, SCORED } from "@/lib/editor/defaults";
import { fillBlankFromBrackets, fillBlankToBrackets } from "@/lib/editor/fill-blank";
import type { EditorClip } from "@/lib/editor/types";
import { htmlToPlain, plainToHtml } from "@/lib/html-text";
import { INTERACTION_LABELS, type JumpTarget } from "@/lib/interactions/schema";
import { AUTO_GRADED } from "@/lib/player/grading";
import { RichTextEditor } from "./rich-text-editor";
import { TimeField } from "./time-field";

const fieldClass =
  "rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const selectClass = `${fieldClass} h-8 py-0`;

type Choice = { id: string; html: string; correct?: boolean; feedback?: string; jumpTo?: JumpTarget };

type Props = {
  initial: InteractionDraft;
  clips: EditorClip[];
  /** How many learners have answered. Shown as a caution before edits. */
  responseCount: number;
  saving: boolean;
  error: string | null;
  getVideoTime: () => number | null;
  onDirty: () => void;
  onSave: (draft: InteractionDraft) => void;
  /**
   * When given, a saved question saves itself a moment after each change and shows no Save
   * button. A new question still needs "Add to lesson" once.
   */
  autoSave?: (draft: InteractionDraft) => Promise<SaveResult>;
  onSaveState?: (state: SaveState) => void;
  /** The editor calls this before it moves on, so the last change is sent first. */
  flushRef?: React.RefObject<(() => Promise<boolean>) | null>;
  registerFlush?: (flush: () => Promise<boolean>) => () => void;
  onRemove: (() => void) | null;
  onCancel: () => void;
  headingRef: React.Ref<HTMLHeadingElement>;
};

export function InteractionForm(props: Props) {
  const {
    initial,
    clips,
    responseCount,
    saving,
    error,
    getVideoTime,
    onSave,
    onRemove,
    onCancel,
    headingRef,
  } = props;
  // Feedback and grading notes are edited as plain text and stored as HTML.
  const [draft, setDraft] = useState<InteractionDraft>(() => convertPlain(initial, htmlToPlain));
  const config = draft.config as {
    choices?: Choice[];
    shuffle?: boolean;
    partialCredit?: boolean;
    showResults?: boolean;
    postBeforeSeeingReplies?: boolean;
    rubric?: string;
    imageUrl?: string;
    imageAlt?: string;
    url?: string;
    title?: string;
    text?: string;
    blanks?: { id: string; accepted: string[]; caseSensitive?: boolean }[];
  };
  // Fill in the Blank is edited as one sentence with answers in [brackets].
  const [blankText, setBlankText] = useState(() =>
    draft.type === "FILL_BLANK" && config.text
      ? fillBlankToBrackets({
          text: config.text,
          blanks: (config.blanks ?? []).map((b) => ({ ...b, caseSensitive: b.caseSensitive ?? false })),
        })
      : "",
  );
  const [caseSensitive, setCaseSensitive] = useState(() =>
    (config.blanks ?? []).some((b) => b.caseSensitive),
  );
  const id = useId();
  const type = draft.type;
  const graded = AUTO_GRADED.includes(type);
  // Questions in a Trail section have no video: no timestamp and no jumps.
  const noVideo = clips.length === 0;

  const change = (patch: Partial<InteractionDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    props.onDirty();
  };
  const setConfig = (patch: Record<string, unknown>) => change({ config: { ...draft.config, ...patch } });
  const setChoices = (choices: Choice[]) => setConfig({ choices });
  const setChoice = (index: number, patch: Partial<Choice>) =>
    setChoices((config.choices ?? []).map((c, i) => (i === index ? { ...c, ...patch } : c)));

  /** The question as the server stores it. */
  const toSave = (): InteractionDraft => {
    if (type === "FILL_BLANK") {
      const built = fillBlankFromBrackets(blankText, {
        caseSensitive,
        partialCredit: config.partialCredit ?? true,
      });
      return convertPlain({ ...draft, config: built }, plainToHtml);
    }
    return convertPlain(draft, plainToHtml);
  };

  const auto = Boolean(props.autoSave && draft.id);
  const { flush } = useAutoSave(toSave(), {
    enabled: auto,
    save: (value) => (props.autoSave ? props.autoSave(value) : Promise.resolve({ ok: true })),
    onState: (state) => props.onSaveState?.(state),
    register: props.registerFlush,
  });
  const { flushRef } = props;
  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = flush;
    return () => {
      flushRef.current = null;
    };
  }, [flush, flushRef]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (auto) return void flush();
    onSave(toSave());
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate aria-labelledby={`${id}-heading`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id={`${id}-heading`}
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-semibold outline-none focus-visible:underline"
        >
          {draft.id ? `Edit ${INTERACTION_LABELS[type]}` : `New ${INTERACTION_LABELS[type]}`}
        </h3>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Close
        </Button>
      </div>

      {responseCount > 0 && (
        <p className="rounded-md border bg-muted px-3 py-2 text-sm">
          {responseCount} {responseCount === 1 ? "learner has" : "learners have"} answered this. Changes apply
          to new answers. Scores already recorded stay as they are.
        </p>
      )}

      {!noVideo && (
        <TimeField
          label="Time in the video"
          value={draft.timeSec}
          onChange={(seconds) => change({ timeSec: seconds ?? 0 })}
          getVideoTime={getVideoTime}
          help="The video pauses here and shows this to the learner."
        />
      )}

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium" id={`${id}-prompt`}>
          {type === "REFLECTIVE_PAUSE" ? "Message" : type === "WEB_EMBED" ? "Instructions" : "Question"}
        </span>
        <RichTextEditor
          label={type === "REFLECTIVE_PAUSE" ? "Message" : type === "WEB_EMBED" ? "Instructions" : "Question"}
          value={draft.prompt}
          onChange={(prompt) => change({ prompt })}
        />
      </div>

      {(type === "MULTIPLE_CHOICE" || type === "CHECK_ALL" || type === "POLL") && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-medium">Choices</legend>
          {type !== "POLL" && (
            <p className="text-sm text-muted-foreground">
              {type === "MULTIPLE_CHOICE" ? "Mark the one correct choice." : "Mark every correct choice."}
            </p>
          )}
          {(config.choices ?? []).map((choice, index) => {
            const n = index + 1;
            return (
              <div key={choice.id} className="flex flex-col gap-2 surface p-3">
                <div className="flex items-start gap-3">
                  {type !== "POLL" && (
                    <label className="mt-1.5 flex shrink-0 items-center gap-1.5 text-sm">
                      <input
                        type={type === "MULTIPLE_CHOICE" ? "radio" : "checkbox"}
                        name={`${id}-correct`}
                        className="size-4 accent-primary"
                        aria-label={`Correct answer: choice ${n}`}
                        checked={choice.correct === true}
                        onChange={(event) =>
                          type === "MULTIPLE_CHOICE"
                            ? setChoices(
                                (config.choices ?? []).map((c, i) => ({ ...c, correct: i === index })),
                              )
                            : setChoice(index, { correct: event.target.checked })
                        }
                      />
                      Correct
                    </label>
                  )}
                  <div className="min-w-0 flex-1">
                    <RichTextEditor
                      compact
                      label={`Choice ${n}`}
                      value={choice.html}
                      onChange={(html) => setChoice(index, { html })}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={(config.choices ?? []).length <= 2}
                    onClick={() => setChoices((config.choices ?? []).filter((_, i) => i !== index))}
                  >
                    Remove<span className="sr-only"> choice {n}</span>
                  </Button>
                </div>
                {type !== "POLL" && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-fb-${choice.id}`}>Feedback when a learner picks choice {n}</Label>
                    <Input
                      id={`${id}-fb-${choice.id}`}
                      value={choice.feedback ?? ""}
                      onChange={(event) => setChoice(index, { feedback: event.target.value })}
                    />
                  </div>
                )}
                {type !== "CHECK_ALL" && !noVideo && (
                  <JumpField
                    label={`Jump when a learner picks choice ${n}`}
                    value={choice.jumpTo}
                    clips={clips}
                    onChange={(jumpTo) => setChoice(index, { jumpTo })}
                  />
                )}
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={(config.choices ?? []).length >= 10}
            onClick={() =>
              setChoices([
                ...(config.choices ?? []),
                {
                  id: nextChoiceId((config.choices ?? []).map((c) => c.id)),
                  html: "",
                  ...(type === "POLL" ? {} : { correct: false }),
                },
              ])
            }
          >
            Add choice
          </Button>
          {type !== "POLL" && (
            <Check
              label="Shuffle the choices for each learner"
              checked={config.shuffle ?? false}
              onChange={(shuffle) => setConfig({ shuffle })}
            />
          )}
          {type === "CHECK_ALL" && (
            <Check
              label="Give partial credit (right picks minus wrong picks)"
              checked={config.partialCredit ?? true}
              onChange={(partialCredit) => setConfig({ partialCredit })}
            />
          )}
          {type === "POLL" && (
            <Check
              label="Show results to learners after they vote"
              checked={config.showResults ?? true}
              onChange={(showResults) => setConfig({ showResults })}
            />
          )}
        </fieldset>
      )}

      {type === "FILL_BLANK" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-blank`}>Sentence with blanks</Label>
          <textarea
            id={`${id}-blank`}
            rows={3}
            className={fieldClass}
            value={blankText}
            aria-describedby={`${id}-blank-help`}
            onChange={(event) => {
              setBlankText(event.target.value);
              props.onDirty();
            }}
          />
          <p id={`${id}-blank-help`} className="text-sm text-muted-foreground">
            Put each answer in square brackets. Separate several accepted answers with a bar. Example: Plants
            take in [carbon dioxide|CO2] during [photosynthesis].
          </p>
          <Check
            label="Answers are case sensitive"
            checked={caseSensitive}
            onChange={(value) => {
              setCaseSensitive(value);
              props.onDirty();
            }}
          />
          <Check
            label="Give partial credit for each correct blank"
            checked={config.partialCredit ?? true}
            onChange={(partialCredit) => setConfig({ partialCredit })}
          />
        </div>
      )}

      {type === "FREE_RESPONSE" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-rubric`}>Grading notes (only you see these)</Label>
          <textarea
            id={`${id}-rubric`}
            rows={3}
            className={fieldClass}
            value={config.rubric ?? ""}
            onChange={(event) => setConfig({ rubric: event.target.value })}
          />
        </div>
      )}

      {type === "DISCUSSION" && (
        <Check
          label="Learners must post before they see classmates’ posts"
          checked={config.postBeforeSeeingReplies ?? false}
          onChange={(postBeforeSeeingReplies) => setConfig({ postBeforeSeeingReplies })}
        />
      )}

      {type === "REFLECTIVE_PAUSE" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-img`}>Image address (optional)</Label>
            <Input
              id={`${id}-img`}
              value={config.imageUrl ?? ""}
              placeholder="https://…"
              onChange={(event) => setConfig({ imageUrl: event.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-alt`}>Image description (alt text)</Label>
            <Input
              id={`${id}-alt`}
              value={config.imageAlt ?? ""}
              onChange={(event) => setConfig({ imageAlt: event.target.value })}
            />
          </div>
        </div>
      )}

      {type === "WEB_EMBED" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-url`}>Web address to embed</Label>
            <Input
              id={`${id}-url`}
              value={config.url ?? ""}
              placeholder="https://…"
              aria-describedby={`${id}-url-help`}
              onChange={(event) => setConfig({ url: event.target.value })}
            />
            <p id={`${id}-url-help`} className="text-sm text-muted-foreground">
              Some sites refuse to show inside another page. Learners also get a link that opens a new tab.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-embed-title`}>Short title of the page</Label>
            <Input
              id={`${id}-embed-title`}
              value={config.title ?? ""}
              onChange={(event) => setConfig({ title: event.target.value })}
            />
          </div>
        </div>
      )}

      {(SCORED.includes(type) || graded) && (
        <div className="flex flex-wrap gap-4">
          {SCORED.includes(type) && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-points`}>Points</Label>
              <Input
                id={`${id}-points`}
                type="number"
                min={0}
                max={1000}
                step="any"
                className="w-24"
                value={Number.isFinite(draft.points) ? draft.points : ""}
                onChange={(event) =>
                  change({ points: event.target.value === "" ? Number.NaN : Number(event.target.value) })
                }
              />
            </div>
          )}
          {graded && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-attempts`}>Attempts allowed</Label>
              <select
                id={`${id}-attempts`}
                className={selectClass}
                value={draft.maxAttempts === null ? "unlimited" : String(draft.maxAttempts)}
                onChange={(event) =>
                  change({
                    maxAttempts: event.target.value === "unlimited" ? null : Number(event.target.value),
                  })
                }
              >
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
                <option value="unlimited">Unlimited</option>
              </select>
            </div>
          )}
        </div>
      )}

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">Feedback after answering (optional)</legend>
        {graded && (
          <>
            <TextArea
              label="When the answer is correct"
              value={draft.feedback.correct}
              onChange={(correct) => change({ feedback: { ...draft.feedback, correct } })}
            />
            <TextArea
              label="When the answer is not fully correct"
              value={draft.feedback.incorrect}
              onChange={(incorrect) => change({ feedback: { ...draft.feedback, incorrect } })}
            />
          </>
        )}
        <TextArea
          label={graded ? "Always shown" : "Shown after the learner responds"}
          value={draft.feedback.general}
          onChange={(general) => change({ feedback: { ...draft.feedback, general } })}
        />
      </fieldset>

      {graded && !noVideo && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-medium">Jumps (optional)</legend>
          <p className="text-sm text-muted-foreground">
            Send the learner to another moment after they answer. A jump on a chosen answer wins over these.
            Partial credit counts as not correct.
          </p>
          <JumpField
            label="Jump after a correct answer"
            value={draft.jump.onCorrect}
            clips={clips}
            onChange={(onCorrect) => change({ jump: { ...draft.jump, onCorrect } })}
          />
          <JumpField
            label="Jump after an answer that is not correct"
            value={draft.jump.onIncorrect}
            clips={clips}
            onChange={(onIncorrect) => change({ jump: { ...draft.jump, onIncorrect } })}
          />
        </fieldset>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {!auto && (
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : draft.id ? "Save changes" : "Add to lesson"}
          </Button>
        )}
        {auto && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Done
          </Button>
        )}
        {onRemove && (
          <Button type="button" variant="destructive" disabled={saving} onClick={onRemove}>
            Remove from lesson
          </Button>
        )}
      </div>
    </form>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <textarea
        id={id}
        rows={2}
        className={fieldClass}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/** Runs a text converter over every plain-text field of a draft (feedback, choice feedback, rubric). */
function convertPlain(draft: InteractionDraft, convert: (text: string) => string): InteractionDraft {
  const each = (value: unknown) => (typeof value === "string" && value ? convert(value) : undefined);
  const config = { ...draft.config } as Record<string, unknown>;
  if (Array.isArray(config.choices)) {
    config.choices = (config.choices as Choice[]).map((c) =>
      "feedback" in c ? { ...c, feedback: each(c.feedback) } : c,
    );
  }
  if ("rubric" in config) config.rubric = each(config.rubric);
  return {
    ...draft,
    config,
    feedback: {
      general: each(draft.feedback.general),
      correct: each(draft.feedback.correct),
      incorrect: each(draft.feedback.incorrect),
    },
  };
}

function JumpField({
  label,
  value,
  clips,
  onChange,
}: {
  label: string;
  value: JumpTarget | undefined;
  clips: EditorClip[];
  onChange: (target: JumpTarget | undefined) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <Check
        label={label}
        checked={Boolean(value)}
        onChange={(on) =>
          onChange(
            on ? { clipPosition: clips[0]?.position ?? 0, timeSec: clips[0]?.startSec ?? 0 } : undefined,
          )
        }
      />
      {value && (
        <div className="ml-6 flex flex-wrap items-start gap-4">
          {clips.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-clip`}>Video part</Label>
              <select
                id={`${id}-clip`}
                className={selectClass}
                value={value.clipPosition}
                onChange={(event) => onChange({ ...value, clipPosition: Number(event.target.value) })}
              >
                {clips.map((clip, index) => (
                  <option key={clip.id} value={clip.position}>
                    Part {index + 1}
                    {clip.title ? `: ${clip.title}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
          <TimeField
            label="Jump to time"
            value={value.timeSec}
            onChange={(seconds) => onChange({ ...value, timeSec: seconds ?? 0 })}
          />
        </div>
      )}
    </div>
  );
}
