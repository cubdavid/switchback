"use client";

import Image from "@tiptap/extension-image";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useState } from "react";
import { previewRichText } from "@/app/dashboard/actions";
import { Rich } from "@/components/player/interaction-card";

type Props = {
  /** Accessible name of the text box */
  label: string;
  value: string;
  onChange: (html: string) => void;
  /** One short line (answer choices): fewer buttons, no lists, links or images. */
  compact?: boolean;
};

const buttonClass =
  "inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-transparent px-1.5 text-sm font-medium outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-secondary aria-pressed:text-secondary-foreground";

/**
 * Rich text box for prompts and answer choices. The toolbar buttons are plain buttons with
 * pressed states, so they work from the keyboard and with screen readers. LaTeX is typed
 * between dollar signs and rendered for learners on the server.
 */
export function RichTextEditor({ label, value, onChange, compact = false }: Props) {
  const [preview, setPreview] = useState<string | null>(null);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: compact ? false : { levels: [3, 4] },
        bulletList: compact ? false : undefined,
        orderedList: compact ? false : undefined,
        listItem: compact ? false : undefined,
        blockquote: compact ? false : undefined,
        codeBlock: false,
        horizontalRule: false,
        link: compact
          ? false
          : { openOnClick: false, protocols: ["https", "mailto"], defaultProtocol: "https" },
      }),
      Subscript,
      Superscript,
      ...(compact ? [] : [Image.configure({ inline: true })]),
    ],
    content: value,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": compact ? "false" : "true",
        "aria-label": label,
        class: `rich ${compact ? "min-h-8" : "min-h-24"} w-full px-3 py-2 text-sm outline-none`,
      },
    },
    onUpdate: ({ editor: current }) => {
      onChange(current.isEmpty ? "" : current.getHTML());
      setPreview(null);
    },
  });

  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current?.isActive("bold") ?? false,
      italic: current?.isActive("italic") ?? false,
      underline: current?.isActive("underline") ?? false,
      subscript: current?.isActive("subscript") ?? false,
      superscript: current?.isActive("superscript") ?? false,
      bulletList: current?.isActive("bulletList") ?? false,
      orderedList: current?.isActive("orderedList") ?? false,
      link: current?.isActive("link") ?? false,
    }),
  });

  if (!editor) {
    return <div className="min-h-16 rounded-lg border border-input bg-background" aria-hidden="true" />;
  }

  const chain = () => editor.chain().focus();
  const tool = (name: string, pressed: boolean, onClick: () => void, face: React.ReactNode) => (
    <button
      type="button"
      className={buttonClass}
      aria-label={name}
      aria-pressed={pressed}
      title={name}
      onClick={onClick}
    >
      {face}
    </button>
  );

  function addLink() {
    const previous = (editor!.getAttributes("link").href as string | undefined) ?? "https://";
    const href = window.prompt("Link address (https://…). Leave empty to remove the link.", previous);
    if (href === null) return;
    if (!href.trim()) return void chain().unsetLink().run();
    if (!/^(https:\/\/|mailto:)/i.test(href.trim())) {
      window.alert("Links must start with https:// or mailto:");
      return;
    }
    chain().extendMarkRange("link").setLink({ href: href.trim() }).run();
  }

  function addImage() {
    const src = window.prompt("Image address (must start with https://)");
    if (!src) return;
    if (!/^https:\/\//i.test(src.trim())) {
      window.alert("Image addresses must start with https://");
      return;
    }
    const alt = window.prompt(
      "Describe the image for people who cannot see it (alt text). Leave empty only for decoration.",
      "",
    );
    if (alt === null) return;
    chain().setImage({ src: src.trim(), alt: alt.trim() }).run();
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="rounded-lg border border-input bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <div
          role="toolbar"
          aria-label={`Formatting for ${label}`}
          className="flex flex-wrap gap-0.5 border-b px-1.5 py-1"
        >
          {tool("Bold", active?.bold ?? false, () => chain().toggleBold().run(), <b>B</b>)}
          {tool("Italic", active?.italic ?? false, () => chain().toggleItalic().run(), <i>I</i>)}
          {!compact &&
            tool("Underline", active?.underline ?? false, () => chain().toggleUnderline().run(), <u>U</u>)}
          {tool(
            "Subscript",
            active?.subscript ?? false,
            () => chain().unsetSuperscript().toggleSubscript().run(),
            <span>
              x<sub>2</sub>
            </span>,
          )}
          {tool(
            "Superscript",
            active?.superscript ?? false,
            () => chain().unsetSubscript().toggleSuperscript().run(),
            <span>
              x<sup>2</sup>
            </span>,
          )}
          {!compact && (
            <>
              {tool(
                "Bulleted list",
                active?.bulletList ?? false,
                () => chain().toggleBulletList().run(),
                "• List",
              )}
              {tool(
                "Numbered list",
                active?.orderedList ?? false,
                () => chain().toggleOrderedList().run(),
                "1. List",
              )}
              {tool("Link", active?.link ?? false, addLink, "Link")}
              {tool("Image", false, addImage, "Image")}
            </>
          )}
        </div>
        <EditorContent editor={editor} />
      </div>
      {!compact && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>
            Math: type LaTeX between dollar signs, like <code>$x^2$</code>.
          </span>
          <button
            type="button"
            className="font-medium text-primary underline underline-offset-4"
            onClick={async () =>
              setPreview(preview === null ? await previewRichText(editor.getHTML()) : null)
            }
          >
            {preview === null ? "Show learner view" : "Hide learner view"}
          </button>
        </div>
      )}
      {preview !== null && (
        <div
          className="rounded-lg border bg-muted px-3 py-2"
          aria-label={`Learner view of ${label}`}
          role="group"
        >
          <Rich html={preview} className="text-sm" />
        </div>
      )}
    </div>
  );
}
