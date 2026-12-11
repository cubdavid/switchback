// Focus helpers for the browser.

/**
 * Moves keyboard focus to the page's main region. Use after an action removes the control that
 * had focus (a deleted row), so keyboard and screen reader users are not dropped at the top of
 * the document.
 */
export function focusMain(): void {
  const main = [...document.querySelectorAll<HTMLElement>("main")].find((m) => m.offsetParent !== null);
  if (!main) return;
  main.tabIndex = -1;
  main.focus({ preventScroll: true });
}

/** Runs a delete action and moves focus to the main region when it succeeds. */
export function thenFocusMain<T extends { ok: boolean } | null | undefined | void>(
  work: () => Promise<T>,
): () => Promise<T> {
  return async () => {
    const result = await work();
    if (!result || result.ok) window.setTimeout(focusMain, 0);
    return result;
  };
}
