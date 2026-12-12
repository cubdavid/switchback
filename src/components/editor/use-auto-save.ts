"use client";

import { useCallback, useEffect, useRef } from "react";
import { AUTOSAVE_DELAY_MS, type SaveState } from "@/lib/editor/autosave";

const RETRY_MS = 5000;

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
    /** Lets the editor flush every open form before it moves on. Returns the undo. */
    register?: (flush: () => Promise<boolean>) => () => void;
  },
): { flush: () => Promise<boolean> } {
  const text = JSON.stringify(value);
  const latest = useRef({ value, text, ...options });
  const savedText = useRef(text);
  const timer = useRef(0);
  const running = useRef<Promise<void> | null>(null);
  /** True once this form reported anything other than "saved". */
  const reported = useRef(false);
  /** The value of the last save the server refused, so leaving does not send it again. */
  const failedText = useRef<string | null>(null);
  const retry = useRef(0);

  useEffect(() => {
    latest.current = { value, text, ...options };
  });

  const again = useRef<() => Promise<boolean>>(async () => true);

  /** Saves now. True when everything on this form is stored. */
  const flush = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    window.clearTimeout(retry.current);
    // Every caller waits for the save in flight, then only the first one sends.
    while (running.current) await running.current;
    const now = latest.current;
    if (!now.enabled || now.text === savedText.current) return true;
    const sending = now.text;
    let ok = false;
    let offline = false;
    const mine = (async () => {
      now.onState({ kind: "saving" });
      const result = await now.save(now.value).catch((): SaveResult => {
        offline = true;
        return { ok: false, error: "Check your connection. Your changes are still on this page." };
      });
      ok = result.ok;
      if (result.ok) savedText.current = sending;
      failedText.current = result.ok ? null : sending;
      // A newer change is waiting: its own save reports the final state.
      const stale = latest.current.text !== sending;
      latest.current.onState(
        result.ok ? { kind: stale ? "dirty" : "saved" } : { kind: "error", message: result.error },
      );
    })();
    running.current = mine;
    await mine;
    if (running.current === mine) running.current = null;
    if (latest.current.text !== sending && latest.current.text !== savedText.current) {
      timer.current = window.setTimeout(() => void again.current(), AUTOSAVE_DELAY_MS);
    } else if (offline) {
      // The network dropped. Try again without waiting for another keystroke.
      retry.current = window.setTimeout(() => void again.current(), RETRY_MS);
    }
    return ok;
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

  const { register } = options;
  useEffect(() => register?.(flush), [register, flush]);

  // Leaving the form: send what is left. A value the server already refused is dropped (the
  // editor asked first), and the status line goes back to "saved" for the next form.
  useEffect(
    () => () => {
      window.clearTimeout(retry.current);
      if (failedText.current !== null && failedText.current === latest.current.text) {
        window.clearTimeout(timer.current);
        latest.current.onState({ kind: "saved" });
        return;
      }
      void flush();
    },
    [flush],
  );

  return { flush };
}
