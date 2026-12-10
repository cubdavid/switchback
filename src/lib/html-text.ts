/** Rough plain text of an HTML fragment, for length checks and labels. Not a sanitizer. */
export function htmlToText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when rich text holds no words and no image (an empty editor saves "<p></p>"). */
export function isBlankHtml(html: string | null | undefined): boolean {
  if (!html) return true;
  return htmlToText(html) === "" && !/<img\b/i.test(html);
}

/** Plain text typed by an author, as safe HTML. Line breaks become <br>. */
export function plainToHtml(text: string): string {
  return text
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "<br>");
}

/** Stored HTML as editable plain text. The reverse of plainToHtml, and tolerant of richer HTML. */
export function htmlToPlain(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|h3|h4|blockquote)>\s*(?=<)/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}
