"use client";

import { useId } from "react";
import { type CanvasInfo, SendToCanvas } from "@/components/canvas/send-to-canvas";
import { ScormExport } from "@/components/scorm/scorm-export";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { embedCode } from "@/lib/canvas/canvas";
import type { EditorLesson } from "@/lib/editor/types";

type Props = {
  lesson: EditorLesson;
  origin: string;
  canvas: CanvasInfo;
  busy: boolean;
  onStatus: (status: "DRAFT" | "PUBLISHED") => void;
  onCopyLink: (enabled: boolean) => void;
  onNotice: (message: string) => void;
};

export function SharePanel({ lesson, origin, canvas, busy, onStatus, onCopyLink, onNotice }: Props) {
  const id = useId();
  const published = lesson.status === "PUBLISHED";
  const missingCaptions = lesson.clips.filter((c) => c.captions.length === 0).length;
  const link = `${origin}/l/${lesson.shareSlug}`;
  const embed = embedCode(link, lesson.title);
  const copyLink = lesson.copyToken ? `${origin}/copy/${lesson.copyToken}` : null;

  const copy = (text: string, what: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => onNotice(`${what} copied.`))
      .catch(() => onNotice(`Copy did not work. Select the ${what.toLowerCase()} and copy by hand.`));
  };

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <section aria-labelledby={`${id}-status`} className="flex flex-col gap-3">
        <h2 id={`${id}-status`} className="text-lg font-semibold">
          Publish
        </h2>
        <p className="text-sm">
          {published
            ? "This lesson is published. Anyone with the link opens it."
            : "This lesson is a draft. Only you open it. Publish when learners should see it."}
        </p>
        {missingCaptions > 0 && (
          <p data-testid="captions-missing" className="rounded-md border bg-card px-3 py-2 text-sm">
            {missingCaptions === lesson.clips.length
              ? "This lesson has no captions."
              : `${missingCaptions} of ${lesson.clips.length} video parts have no captions.`}{" "}
            Learners who are deaf or hard of hearing need them. Upload a caption file in Build. Publishing
            still works without one.
          </p>
        )}
        <Button
          type="button"
          className="self-start"
          variant={published ? "outline" : "default"}
          disabled={busy}
          onClick={() => onStatus(published ? "DRAFT" : "PUBLISHED")}
        >
          {published ? "Return to draft" : "Publish lesson"}
        </Button>
      </section>

      <section aria-labelledby={`${id}-learners`} className="flex flex-col gap-3">
        <h2 id={`${id}-learners`} className="text-lg font-semibold">
          Give learners the lesson
        </h2>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-link`}>Share link</Label>
          <div className="flex gap-2">
            <Input id={`${id}-link`} readOnly value={link} onFocus={(e) => e.target.select()} />
            <Button type="button" variant="outline" onClick={() => copy(link, "Share link")}>
              Copy<span className="sr-only"> share link</span>
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-embed`}>Embed code for a Canvas page</Label>
          <textarea
            id={`${id}-embed`}
            readOnly
            rows={5}
            className="rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            value={embed}
            onFocus={(e) => e.target.select()}
          />
          <p className="text-sm text-muted-foreground">
            In Canvas, edit a page, open the HTML editor (the &lt;/&gt; button) and paste this code. Or let
            Switchback build the page for you with Send to Canvas below.
          </p>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => copy(embed, "Embed code")}
          >
            Copy embed code
          </Button>
        </div>
      </section>

      <ScormExport
        href={`/dashboard/lessons/${lesson.id}/scorm`}
        published={published}
        what="lesson"
        points={canvas.points}
      />

      <SendToCanvas kind="lesson" targetId={lesson.id} published={published} canvas={canvas} />

      <section aria-labelledby={`${id}-colleague`} className="flex flex-col gap-3">
        <h2 id={`${id}-colleague`} className="text-lg font-semibold">
          Share a copy with a colleague
        </h2>
        <p className="text-sm text-muted-foreground">
          A copy link lets another Switchback instructor add their own copy of this lesson. Learner answers
          and scores never travel with the copy.
        </p>
        {copyLink && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-copy`}>Copy link</Label>
            <div className="flex gap-2">
              <Input id={`${id}-copy`} readOnly value={copyLink} onFocus={(e) => e.target.select()} />
              <Button type="button" variant="outline" onClick={() => copy(copyLink, "Copy link")}>
                Copy<span className="sr-only"> the copy link</span>
              </Button>
            </div>
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={busy}
          onClick={() => onCopyLink(!copyLink)}
        >
          {copyLink ? "Turn off the copy link" : "Create a copy link"}
        </Button>
      </section>
    </div>
  );
}
