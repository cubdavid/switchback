"use client";

import { useId, useRef, useState, useTransition } from "react";
import { aiAccept, aiDiscard, aiGenerate, aiImport, aiPrompt } from "@/app/dashboard/ai-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clock, DRAFT_TYPES, MAX_DRAFT_COUNT, type DraftType, type StoredDraft } from "@/lib/ai/drafts";
import { fillBlankToBrackets } from "@/lib/editor/fill-blank";
import type { EditorLesson } from "@/lib/editor/types";
import { INTERACTION_LABELS } from "@/lib/interactions/schema";
import { renderRichText } from "@/lib/richtext";

// AI question drafts. The instructor picks options, then either copies a prompt into their own
// Claude chat and pastes the answer back, or (when the site has an API key) clicks one button.
// Every draft waits in the review list below. Learners see a question only after "Add to lesson".

export type AiInfo = { ready: boolean; drafts: StoredDraft[]; limit: number };

type Props = {
  lesson: EditorLesson;
  ai: AiInfo;
  onAdded: (lesson: EditorLesson, savedId: string | undefined, edit: boolean) => void;
};

type Note = { kind: "ok" | "error"; text: string; details?: string[] };

const areaClass =
  "min-h-32 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function NoteLine({ note, testId }: { note: Note | null; testId: string }) {
  return (
    <div role="status" aria-live="polite" data-testid={testId} className="min-h-5 text-sm">
      {note && (
        <div
          className={
            note.kind === "error"
              ? "rounded-md border border-destructive bg-card px-3 py-2 font-medium"
              : "font-medium"
          }
        >
          <p>{note.text}</p>
          {note.details && note.details.length > 0 && (
            <ul className="mt-1 list-disc pl-5 font-normal">
              {note.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

type Choice = { id: string; html: string; correct: boolean; feedback?: string };

function Html({ html, className }: { html: string; className?: string }) {
  // Draft text is escaped when the draft is made and cleaned again here.
  return <div className={className} dangerouslySetInnerHTML={{ __html: renderRichText(html) }} />;
}

function DraftBody({ draft }: { draft: StoredDraft }) {
  const config = draft.config as { choices?: Choice[]; text?: string; blanks?: never[]; rubric?: string };
  return (
    <div className="flex flex-col gap-2 text-sm">
      <Html html={draft.prompt} className="font-medium" />
      {Array.isArray(config.choices) && (
        <ul className="flex flex-col gap-1">
          {config.choices.map((c) => (
            <li key={c.id} className="flex flex-col rounded-md border px-3 py-1.5">
              <span className="flex items-start gap-2">
                <span className="w-20 shrink-0 text-xs font-semibold uppercase tracking-wide">
                  {c.correct ? "Correct" : "Wrong"}
                </span>
                <Html html={c.html} />
              </span>
              {c.feedback && (
                <span className="flex items-start gap-2 text-muted-foreground">
                  <span className="w-20 shrink-0 text-xs">Feedback</span>
                  <Html html={c.feedback} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {draft.type === "FILL_BLANK" && typeof config.text === "string" && (
        <p className="rounded-md border px-3 py-1.5">
          {fillBlankToBrackets({ text: config.text, blanks: config.blanks ?? [] })}
          <span className="block text-xs text-muted-foreground">
            Accepted answers sit in square brackets.
          </span>
        </p>
      )}
      {draft.type === "FREE_RESPONSE" && config.rubric && (
        <div className="rounded-md border px-3 py-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide">
            Grading guide (only you see this)
          </span>
          <Html html={config.rubric} />
        </div>
      )}
      {draft.explanation && (
        <div className="text-muted-foreground">
          <span className="text-xs font-semibold uppercase tracking-wide">Shown after answering</span>
          <Html html={draft.explanation} />
        </div>
      )}
    </div>
  );
}

export function AiDraftsPanel({ lesson, ai, onAdded }: Props) {
  const id = useId();
  const [drafts, setDrafts] = useState(ai.drafts);
  const [count, setCount] = useState(5);
  const [types, setTypes] = useState<DraftType[]>(["MULTIPLE_CHOICE", "FREE_RESPONSE"]);
  const [focus, setFocus] = useState("");
  const [prompt, setPrompt] = useState("");
  const [answer, setAnswer] = useState("");
  const [optionNote, setOptionNote] = useState<Note | null>(null);
  const [pasteNote, setPasteNote] = useState<Note | null>(null);
  const [apiNote, setApiNote] = useState<Note | null>(null);
  const [listNote, setListNote] = useState<Note | null>(null);
  const [pending, startTransition] = useTransition();
  const [working, setWorking] = useState<"" | "prompt" | "import" | "api" | "list">("");
  const listRef = useRef<HTMLHeadingElement>(null);

  const hasCaptions = lesson.clips.some((c) => c.captions.length > 0);
  const options = { count, types, focus };
  const optionsOk = types.length > 0 && Number.isInteger(count) && count >= 1 && count <= MAX_DRAFT_COUNT;
  const clipNumber = (clipId: string) => lesson.clips.findIndex((c) => c.id === clipId) + 1;

  const act = (kind: typeof working, work: () => Promise<void>) => {
    setWorking(kind);
    startTransition(async () => {
      try {
        await work();
      } finally {
        setWorking("");
      }
    });
  };
  const OOPS = "Something went wrong. Try again.";

  const summary = (added: number, dropped: string[]): Note => ({
    kind: "ok",
    text: `${added} draft${added === 1 ? "" : "s"} added to the review list below.${
      dropped.length ? ` ${dropped.length} left out:` : ""
    }`,
    details: dropped,
  });

  const makePrompt = () =>
    act("prompt", async () => {
      setOptionNote(null);
      const result = await aiPrompt(lesson.id, options).catch(() => ({ ok: false as const, error: OOPS }));
      if (!result.ok) return setOptionNote({ kind: "error", text: result.error });
      setPrompt(result.prompt);
      const copied = await navigator.clipboard
        .writeText(result.prompt)
        .then(() => true)
        .catch(() => false);
      setOptionNote({
        kind: "ok",
        text: copied
          ? "Prompt copied. Paste it into a new Claude chat."
          : "Prompt ready. Select the text in the box and copy it by hand.",
      });
    });

  const importAnswer = () =>
    act("import", async () => {
      setPasteNote(null);
      const result = await aiImport(lesson.id, options, answer).catch(() => ({
        ok: false as const,
        error: OOPS,
      }));
      if (!result.ok) return setPasteNote({ kind: "error", text: result.error });
      setDrafts(result.drafts);
      setAnswer("");
      setPasteNote(summary(result.added, result.dropped));
    });

  const generate = () =>
    act("api", async () => {
      setApiNote({ kind: "ok", text: "Claude is drafting. This takes up to a minute or two." });
      const result = await aiGenerate(lesson.id, options).catch(() => ({ ok: false as const, error: OOPS }));
      if (!result.ok) return setApiNote({ kind: "error", text: result.error });
      setDrafts(result.drafts);
      setApiNote(summary(result.added, result.dropped));
    });

  const accept = (draft: StoredDraft, edit: boolean) =>
    act("list", async () => {
      setListNote(null);
      const result = await aiAccept(lesson.id, draft.id).catch(() => ({ ok: false as const, error: OOPS }));
      if (!result.ok) return setListNote({ kind: "error", text: result.error });
      setDrafts(result.drafts ?? []);
      setListNote({ kind: "ok", text: `Question added to the lesson at ${clock(draft.timeSec)}.` });
      onAdded(result.lesson, result.savedId, edit);
      if (!edit) listRef.current?.focus();
    });

  const discard = (draftId: string | null) =>
    act("list", async () => {
      setListNote(null);
      const result = await aiDiscard(lesson.id, draftId).catch(() => ({ ok: false as const, error: OOPS }));
      if (!result.ok) return setListNote({ kind: "error", text: result.error });
      setDrafts(result.drafts);
      setListNote({ kind: "ok", text: draftId ? "Draft discarded." : "All drafts discarded." });
      listRef.current?.focus();
    });

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <section aria-labelledby={`${id}-intro`} className="flex flex-col gap-2">
        <h2 id={`${id}-intro`} className="text-lg font-semibold">
          AI question drafts
        </h2>
        <p className="text-sm">
          Claude reads this lesson&apos;s captions and drafts questions with timestamps. Each draft waits in a
          review list. Learners see a question only after you add it to the lesson.
        </p>
        <p className="text-sm text-muted-foreground">
          Only the lesson title and captions go to Claude. No learner names, answers or scores are sent.
        </p>
      </section>

      {!hasCaptions ? (
        <p data-testid="ai-no-captions" className="rounded-md border bg-card px-3 py-2 text-sm">
          This lesson has no captions yet. Open Build, upload a .vtt or .srt caption file for the video, then
          come back here.
        </p>
      ) : (
        <>
          <section aria-labelledby={`${id}-options`} className="flex flex-col gap-4">
            <h3 id={`${id}-options`} className="font-semibold">
              1. Choose what to draft
            </h3>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-count`}>Number of questions (1 to {MAX_DRAFT_COUNT})</Label>
              <Input
                id={`${id}-count`}
                type="number"
                min={1}
                max={MAX_DRAFT_COUNT}
                className="w-24"
                value={Number.isNaN(count) ? "" : count}
                onChange={(e) => setCount(e.target.valueAsNumber)}
              />
            </div>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">Question types</legend>
              {DRAFT_TYPES.map((t) => (
                <label key={t} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={types.includes(t)}
                    onChange={(e) =>
                      setTypes((current) =>
                        e.target.checked
                          ? DRAFT_TYPES.filter((x) => x === t || current.includes(x))
                          : current.filter((x) => x !== t),
                      )
                    }
                  />
                  {INTERACTION_LABELS[t]}
                </label>
              ))}
              {types.length === 0 && (
                <p role="alert" className="text-sm font-medium">
                  Pick at least one question type.
                </p>
              )}
            </fieldset>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-focus`}>Focus (optional)</Label>
              <Input
                id={`${id}-focus`}
                maxLength={500}
                value={focus}
                placeholder="For example: the difference between mitosis and meiosis"
                onChange={(e) => setFocus(e.target.value)}
              />
            </div>
          </section>

          {ai.ready && (
            <section
              aria-labelledby={`${id}-api`}
              className="flex flex-col gap-3 rounded-lg border bg-card p-4"
            >
              <h3 id={`${id}-api`} className="font-semibold">
                2. Draft with one click
              </h3>
              <p className="text-sm">
                Switchback sends the captions to Claude through this site&apos;s Anthropic API key. Each run
                costs the key&apos;s owner a few cents. Limit: {ai.limit} runs in 24 hours. A run takes up to
                a minute or two.
              </p>
              <Button
                type="button"
                className="self-start"
                disabled={pending || !optionsOk}
                onClick={generate}
              >
                {working === "api" ? "Claude is drafting…" : "Draft questions"}
              </Button>
              <NoteLine note={apiNote} testId="ai-api-note" />
            </section>
          )}

          <section
            aria-labelledby={`${id}-paste`}
            className="flex flex-col gap-3 rounded-lg border bg-card p-4"
          >
            <h3 id={`${id}-paste`} className="font-semibold">
              {ai.ready ? "Or use your own Claude chat (free)" : "2. Use your own Claude chat (free)"}
            </h3>
            <ol className="list-decimal pl-5 text-sm">
              <li>Copy the prompt.</li>
              <li>Paste it into a new chat at claude.ai and send it.</li>
              <li>Copy Claude&apos;s whole answer, paste it below and import.</li>
            </ol>
            <Button
              type="button"
              variant="outline"
              className="self-start"
              disabled={pending || !optionsOk}
              onClick={makePrompt}
            >
              {working === "prompt" ? "Writing the prompt…" : "Copy the prompt"}
            </Button>
            <NoteLine note={optionNote} testId="ai-prompt-note" />
            {prompt && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-prompt`}>The prompt</Label>
                <textarea
                  id={`${id}-prompt`}
                  readOnly
                  className={areaClass}
                  value={prompt}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-answer`}>Claude&apos;s answer</Label>
              <textarea
                id={`${id}-answer`}
                className={areaClass}
                value={answer}
                maxLength={200000}
                onChange={(e) => setAnswer(e.target.value)}
              />
            </div>
            <Button
              type="button"
              className="self-start"
              disabled={pending || !optionsOk || !answer.trim()}
              onClick={importAnswer}
            >
              {working === "import" ? "Importing…" : "Import drafts"}
            </Button>
            <NoteLine note={pasteNote} testId="ai-paste-note" />
          </section>
        </>
      )}

      <section aria-labelledby={`${id}-list`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            id={`${id}-list`}
            ref={listRef}
            tabIndex={-1}
            className="rounded-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Review list ({drafts.length})
          </h3>
          {drafts.length > 1 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Discard all ${drafts.length} drafts?`)) discard(null);
              }}
            >
              Discard all
            </Button>
          )}
        </div>
        <NoteLine note={listNote} testId="ai-list-note" />
        {drafts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No drafts are waiting.</p>
        ) : (
          <ul className="flex flex-col gap-4" data-testid="ai-draft-list">
            {drafts.map((draft, index) => {
              const name = `draft ${index + 1}`;
              const gone = clipNumber(draft.clipId) === 0;
              return (
                <li key={draft.id} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Draft {index + 1} · {INTERACTION_LABELS[draft.type]} ·{" "}
                    {gone
                      ? "removed video part, "
                      : lesson.clips.length > 1
                        ? `Video ${clipNumber(draft.clipId)} at `
                        : "at "}
                    {clock(draft.timeSec)} · {draft.points} point{draft.points === 1 ? "" : "s"}
                  </p>
                  <DraftBody draft={draft} />
                  {gone && (
                    <p className="text-sm font-medium">
                      The video part for this draft was removed. Discard the draft.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={pending || gone}
                      aria-label={`Add to lesson: ${name}`}
                      onClick={() => accept(draft, false)}
                    >
                      Add to lesson
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending || gone}
                      aria-label={`Add and edit: ${name}`}
                      onClick={() => accept(draft, true)}
                    >
                      Add and edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      aria-label={`Discard: ${name}`}
                      onClick={() => discard(draft.id)}
                    >
                      Discard
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
