import {
  blankPlaceholders,
  type InteractionConfig,
  type InteractionTypeName,
  parseInteractionConfig,
} from "@/lib/interactions/schema";
import { renderRichText } from "@/lib/richtext";

// The learner's view of an interaction. Built on the server. It never carries which choices
// are correct, accepted answers, per-choice feedback, jump targets or rubrics.

export type PublicChoice = { id: string; html: string };

export type PublicBody =
  | { type: "MULTIPLE_CHOICE"; choices: PublicChoice[] }
  | { type: "CHECK_ALL"; choices: PublicChoice[] }
  | { type: "FILL_BLANK"; parts: ({ text: string } | { blankId: string })[] }
  | { type: "FREE_RESPONSE" }
  | { type: "POLL"; choices: PublicChoice[]; showResults: boolean }
  | { type: "DISCUSSION"; postBeforeSeeingReplies: boolean }
  | { type: "REFLECTIVE_PAUSE"; imageUrl?: string; imageAlt?: string }
  | { type: "WEB_EMBED"; url: string; title: string };

export type PublicInteraction = {
  id: string;
  clipPosition: number;
  timeSec: number;
  position: number;
  type: InteractionTypeName;
  promptHtml: string;
  points: number;
  /** null means unlimited */
  maxAttempts: number | null;
  body: PublicBody;
};

/** Deterministic shuffle, so a learner sees the same order on every load of an attempt. */
export function seededShuffle<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const next = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function publicChoices(choices: { id: string; html: string }[], shuffleSeed?: string): PublicChoice[] {
  const list = choices.map((c) => ({ id: c.id, html: renderRichText(c.html) }));
  return shuffleSeed ? seededShuffle(list, shuffleSeed) : list;
}

export function toPublicBody(type: InteractionTypeName, rawConfig: unknown, shuffleSeed: string): PublicBody {
  switch (type) {
    case "MULTIPLE_CHOICE":
    case "CHECK_ALL": {
      const c = parseInteractionConfig(type, rawConfig);
      return { type, choices: publicChoices(c.choices, c.shuffle ? shuffleSeed : undefined) };
    }
    case "FILL_BLANK": {
      const c = parseInteractionConfig(type, rawConfig) as InteractionConfig<"FILL_BLANK">;
      const parts: ({ text: string } | { blankId: string })[] = [];
      let rest = c.text;
      for (const id of blankPlaceholders(c.text)) {
        const marker = `{{${id}}}`;
        const at = rest.indexOf(marker);
        if (at > 0) parts.push({ text: rest.slice(0, at) });
        parts.push({ blankId: id });
        rest = rest.slice(at + marker.length);
      }
      if (rest) parts.push({ text: rest });
      return { type, parts };
    }
    case "FREE_RESPONSE":
      return { type };
    case "POLL": {
      const c = parseInteractionConfig(type, rawConfig);
      return { type, choices: publicChoices(c.choices), showResults: c.showResults };
    }
    case "DISCUSSION": {
      const c = parseInteractionConfig(type, rawConfig);
      return { type, postBeforeSeeingReplies: c.postBeforeSeeingReplies };
    }
    case "REFLECTIVE_PAUSE": {
      const c = parseInteractionConfig(type, rawConfig);
      return { type, imageUrl: c.imageUrl, imageAlt: c.imageAlt };
    }
    case "WEB_EMBED": {
      const c = parseInteractionConfig(type, rawConfig);
      return { type, url: c.url, title: c.title };
    }
  }
}
