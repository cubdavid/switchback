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
