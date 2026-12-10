/** Switchback wordmark: a blue trail zigzagging up a slope to a yellow summit. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className ?? ""}`}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 20h13l-10-5h11L9 10h8"
          stroke="var(--primary)"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M17 10l-5-6" stroke="var(--accent)" strokeWidth="2.25" strokeLinecap="round" />
      </svg>
      Switchback
    </span>
  );
}
