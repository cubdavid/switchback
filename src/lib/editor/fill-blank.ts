import type { InteractionConfig } from "@/lib/interactions/schema";

// Instructors write fill-in-the-blank sentences with the answers in square brackets:
//   "Plants take in [carbon dioxide|CO2] during [photosynthesis]."
// Several accepted answers for one blank are separated by a bar. The stored config keeps the
// sentence with {{id}} placeholders and the answers apart, so answers never reach the browser.

type FillBlank = InteractionConfig<"FILL_BLANK">;

export function fillBlankFromBrackets(
  source: string,
  options: { caseSensitive: boolean; partialCredit: boolean },
): FillBlank {
  const blanks: FillBlank["blanks"] = [];
  const text = source.replace(/\[([^\[\]]*)\]/g, (_, inner: string) => {
    const id = `b${blanks.length + 1}`;
    const accepted = inner
      .split("|")
      .map((a) => a.trim())
      .filter(Boolean);
    blanks.push({ id, accepted, caseSensitive: options.caseSensitive });
    return `{{${id}}}`;
  });
  return { text: text.trim(), blanks, partialCredit: options.partialCredit };
}

export function fillBlankToBrackets(config: Pick<FillBlank, "text" | "blanks">): string {
  const byId = new Map(config.blanks.map((b) => [b.id, b]));
  return config.text.replace(/\{\{([^{}]*)\}\}/g, (_, id: string) => {
    const blank = byId.get(id);
    return `[${blank ? blank.accepted.join("|") : ""}]`;
  });
}
