import katex from "katex";
import sanitizeHtml from "sanitize-html";

const ALLOWED: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "sub",
    "sup",
    "code",
    "pre",
    "blockquote",
    "ul",
    "ol",
    "li",
    "a",
    "img",
    "h3",
    "h4",
    "span",
  ],
  allowedAttributes: { a: ["href", "target", "rel"], img: ["src", "alt", "width", "height"] },
  allowedSchemes: ["https", "mailto"],
  allowedSchemesByTag: { img: ["https"] },
  allowProtocolRelative: false,
  transformTags: {
    a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }),
  },
};

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function renderMath(tex: string, displayMode: boolean): string {
  // htmlAndMathml output gives screen readers MathML next to the visual rendering.
  return katex.renderToString(decodeEntities(tex), {
    displayMode,
    throwOnError: false,
    output: "htmlAndMathml",
    strict: "ignore",
    trust: false,
  });
}

/**
 * Turns stored rich text into safe HTML for the browser.
 * 1. Sanitizes the HTML (no scripts, no event handlers, https links and images only).
 * 2. Renders LaTeX: $$...$$ and \[...\] as display math, \(...\) and $...$ as inline math.
 *    A $ counts as math only when it hugs its content ("$x^2$"), so prices like "$5 and $10"
 *    stay as text.
 */
/** Cleans rich text before it is stored. LaTeX markers stay as typed and render on the way out. */
export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html, ALLOWED).trim();
}

export function renderRichText(html: string): string {
  const clean = sanitizeHtml(html, ALLOWED);
  // Math is rendered in text only: never inside a tag, an attribute such as alt text, or code.
  // The sanitizer escapes < and > everywhere else, so splitting on tags is safe here.
  let literal = 0;
  return clean
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (part.startsWith("<")) {
        if (/^<(code|pre)[\s>]/.test(part)) literal++;
        else if (/^<\/(code|pre)>/.test(part)) literal = Math.max(0, literal - 1);
        return part;
      }
      return literal > 0 ? part : renderMathIn(part);
    })
    .join("");
}

function renderMathIn(text: string): string {
  return text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, tex: string) => renderMath(tex, true))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, tex: string) => renderMath(tex, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, tex: string) => renderMath(tex, false))
    .replace(/\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g, (_, tex: string) => renderMath(tex, false));
}
