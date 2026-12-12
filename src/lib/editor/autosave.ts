// Auto-save status for the lesson editor. Several parts of the editor save on their own
// (settings, the open question, trim and skips). The header shows one line for all of them.
// Framework-free and unit tested.

export type SaveState =
  { kind: "saved" } | { kind: "dirty" } | { kind: "saving" } | { kind: "error"; message: string };

export const SAVED: SaveState = { kind: "saved" };

const RANK: Record<SaveState["kind"], number> = { saved: 0, dirty: 1, saving: 2, error: 3 };

/** The state worth showing: a problem first, then work in progress, then "saved". */
export function worstState(states: SaveState[]): SaveState {
  return states.reduce<SaveState>((worst, s) => (RANK[s.kind] > RANK[worst.kind] ? s : worst), SAVED);
}

/** True while something typed has not reached the server. */
export function hasUnsaved(states: SaveState[]): boolean {
  return states.some((s) => s.kind !== "saved");
}

export function saveStatusText(state: SaveState): string {
  switch (state.kind) {
    case "saved":
      return "All changes saved";
    case "dirty":
      return "Unsaved changes";
    case "saving":
      return "Saving…";
    case "error":
      return `Not saved. ${state.message}`;
  }
}

/** How long the editor waits after the last change before it saves. */
export const AUTOSAVE_DELAY_MS = 1200;
