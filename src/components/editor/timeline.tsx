"use client";

import { useRef, useState } from "react";
import type { EditorClip, EditorInteraction } from "@/lib/editor/types";
import { INTERACTION_LABELS } from "@/lib/interactions/schema";
import { formatTimestamp } from "@/lib/time";

type Props = {
  clip: EditorClip;
  /** Video length in seconds, or null until the player reports it */
  duration: number | null;
  interactions: EditorInteraction[];
  selectedId: string | null;
  currentTime: number;
  onSeek: (seconds: number) => void;
  onSelect: (id: string) => void;
  onMove: (id: string, seconds: number) => void;
};

/**
 * The clip as a bar. Markers show where interactions sit. Drag a marker, or focus it and use
 * the arrow keys (Shift for 10 seconds), to move it. Click the bar to move the video there.
 */
export function Timeline(props: Props) {
  const { clip, duration, interactions, selectedId, currentTime, onSeek, onSelect, onMove } = props;
  const barRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; time: number; moved: boolean } | null>(null);

  if (!duration || duration <= 0) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
        The timeline appears once the video has loaded.
      </p>
    );
  }

  const end = clip.endSec ?? duration;
  const pct = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`;
  const clamp = (seconds: number) => Math.round(Math.min(end, Math.max(clip.startSec, seconds)) * 10) / 10;
  const timeAt = (clientX: number) => {
    const box = barRef.current!.getBoundingClientRect();
    return ((clientX - box.left) / box.width) * duration;
  };

  return (
    <div className="flex flex-col gap-1">
      <div
        ref={barRef}
        className="relative h-14 rounded-lg border bg-muted"
        data-testid="timeline"
        onClick={(event) => {
          if (event.target === event.currentTarget) onSeek(clamp(timeAt(event.clientX)));
        }}
      >
        {/* Trimmed-off ends */}
        {clip.startSec > 0 && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0 rounded-l-lg bg-foreground/25"
            style={{ width: pct(clip.startSec) }}
          />
        )}
        {end < duration && (
          <div
            className="pointer-events-none absolute inset-y-0 right-0 rounded-r-lg bg-foreground/25"
            style={{ left: pct(end) }}
          />
        )}
        {/* Skipped parts */}
        {clip.skipSegments.map((s, i) => (
          <div
            key={i}
            className="pointer-events-none absolute inset-y-0 border-x border-dashed border-foreground/50 bg-foreground/15"
            style={{ left: pct(s.startSec), width: `calc(${pct(s.endSec)} - ${pct(s.startSec)})` }}
          />
        ))}
        {/* Playhead */}
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-foreground"
          style={{ left: pct(currentTime) }}
        />
        {interactions.map((interaction, order) => {
          const time = drag?.id === interaction.id ? drag.time : interaction.timeSec;
          const selected = interaction.id === selectedId;
          return (
            <button
              key={interaction.id}
              type="button"
              role="slider"
              aria-label={`Marker ${order + 1}: ${INTERACTION_LABELS[interaction.type]}${selected ? ", selected" : ""}`}
              aria-valuemin={Math.round(clip.startSec)}
              aria-valuemax={Math.round(end)}
              aria-valuenow={Math.round(time)}
              aria-valuetext={formatTimestamp(time)}
              aria-orientation="horizontal"
              data-testid={`marker-${interaction.id}`}
              className={`absolute top-1.5 bottom-1.5 w-4 -translate-x-1/2 cursor-grab touch-none rounded-sm border-2 border-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing ${selected ? "bg-accent" : "bg-primary"}`}
              style={{ left: pct(time) }}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                setDrag({ id: interaction.id, time: interaction.timeSec, moved: false });
              }}
              onPointerMove={(event) => {
                if (drag?.id !== interaction.id) return;
                const next = clamp(timeAt(event.clientX));
                if (drag.moved || Math.abs(next - interaction.timeSec) >= 0.5) {
                  setDrag({ id: interaction.id, time: next, moved: true });
                }
              }}
              onPointerUp={() => {
                if (drag?.id !== interaction.id) return;
                if (drag.moved) onMove(interaction.id, drag.time);
                else onSelect(interaction.id);
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 10 : 1;
                if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                  event.preventDefault();
                  onMove(interaction.id, clamp(interaction.timeSec - step));
                } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                  event.preventDefault();
                  onMove(interaction.id, clamp(interaction.timeSec + step));
                } else if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(interaction.id);
                }
              }}
            />
          );
        })}
      </div>
      <div className="flex justify-between font-mono text-xs text-muted-foreground tabular-nums">
        <span>0:00</span>
        <span>
          Video time {formatTimestamp(currentTime)} of {formatTimestamp(duration)}
        </span>
        <span>{formatTimestamp(duration)}</span>
      </div>
      <p className="text-sm text-muted-foreground">
        Drag a marker to move it, or focus it and press the arrow keys (Shift moves 10 seconds). Click the bar
        to move the video. Darker ends are trimmed off. Dashed areas are skipped.
      </p>
    </div>
  );
}
