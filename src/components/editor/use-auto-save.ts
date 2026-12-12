"use client";

import { useCallback, useEffect, useRef } from "react";
import { AUTOSAVE_DELAY_MS, type SaveState } from "@/lib/editor/autosave";

export type SaveResult = { ok: true } | { ok: false; error: string };

/**
 * Saves `value` a moment after it stops changing. One save runs at a time: a change made during
 * a save is sent right after it. `flush` saves now (before the editor moves on to something
 * else), and leaving the form flushes too, so nothing typed is dropped.
 */
export function useAutoSave<T>(
  value: T,
  options: {
    enabled: boolean;
    save: (value: T) => Promise<SaveResult>;
    onState: (state: SaveState) => void;
  },
): { flush: () => Promise<void> } {
  const text = JSON.stringify(value);
  const latest = useRef({ value, text, ...options });
  const savedText = useRef(text);
  const timer = useRef(0);
  const running = useRef<Promise<void> | null>(null);
  /** True once this form reported anything other than "saved". */
  const reported = useRef(false);

  useEffect(() => {
    latest.current = { value, text, ...options };
  });

  const again = useRef<() => Promise<void>>(async () => undefined);

  const flush = useCallback(async (): Promise<void> => {
    window.clearTimeout(timer.current);
    if (running.current) await running.current;
    const now = latest.current;
    if (!now.enabled || now.text === savedText.current) return;
    const sending = now.text;
    running.current = (async () => {
      now.onState({ kind: "saving" });
      const result = await now.save(now.value).catch((): SaveResult => ({
        ok: false,
        error: "Check your connection. Your changes are still on this page.",
      }));
      if (result.ok) savedText.current = sending;
      // A newer change is waiting: its own save reports the final state.
      const stale = latest.current.text !== sending;
      latest.current.onState(
        result.ok ? { kind: stale ? "dirty" : "saved" } : { kind: "error", message: result.error },
      );
    })();
    await running.current;
    running.current = null;
    if (latest.current.text !== sending && latest.current.text !== savedText.current) {
      timer.current = window.setTimeout(() => void again.current(), AUTOSAVE_DELAY_MS);
    }
  }, []);
  // The follow-up save calls flush through a ref, so flush does not name itself.
  useEffect(() => {
    again.current = flush;
  }, [flush]);

  useEffect(() => {
    if (!options.enabled) return;
    if (text === savedText.current) {
      // Back to what is stored (an undo, or a fix that returns to the saved value).
      if (reported.current) options.onState({ kind: "saved" });
      reported.current = false;
      return;
    }
    reported.current = true;
    options.onState({ kind: "dirty" });
    timer.current = window.setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer.current);
  }, [text, options.enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the form: send what is left.
  useEffect(() => () => void flush(), [flush]);

  return { flush };
}
