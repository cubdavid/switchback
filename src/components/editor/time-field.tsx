"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPreciseTimestamp, parseTimestamp } from "@/lib/time";

type Props = {
  label: string;
  /** Seconds, or null when the field may be empty (for example "play to the end") */
  value: number | null;
  onChange: (seconds: number | null) => void;
  /** Allows an empty field */
  optional?: boolean;
  /** Reads the video's current time for the "Use video time" button */
  getVideoTime?: () => number | null;
  help?: string;
};

/** A time typed as minutes and seconds ("1:30"), with a button that copies the video's time. */
export function TimeField({ label, value, onChange, optional = false, getVideoTime, help }: Props) {
  const id = useId();
  const [text, setText] = useState(value === null ? "" : formatPreciseTimestamp(value));
  const [last, setLast] = useState(value);
  const [invalid, setInvalid] = useState(false);
  // Follow changes made elsewhere (dragging a marker, loading another item).
  if (value !== last) {
    setLast(value);
    setText(value === null ? "" : formatPreciseTimestamp(value));
    setInvalid(false);
  }

  function commit(raw: string) {
    if (!raw.trim() && optional) {
      setInvalid(false);
      setLast(null);
      return onChange(null);
    }
    const seconds = parseTimestamp(raw);
    if (seconds === null) return setInvalid(true);
    setInvalid(false);
    setLast(seconds);
    onChange(seconds);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          value={text}
          inputMode="numeric"
          placeholder={optional ? "End of video" : "0:00"}
          className="w-28"
          aria-invalid={invalid}
          aria-describedby={`${id}-help`}
          onChange={(event) => {
            setText(event.target.value);
            commit(event.target.value);
          }}
        />
        {getVideoTime && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const now = getVideoTime();
              if (now === null) return;
              const rounded = Math.round(now * 10) / 10;
              setText(formatPreciseTimestamp(rounded));
              commit(String(rounded));
            }}
          >
            Use video time<span className="sr-only"> for {label}</span>
          </Button>
        )}
      </div>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        {invalid ? "Type a time like 1:30." : (help ?? "Minutes and seconds, like 1:30.")}
      </p>
    </div>
  );
}
