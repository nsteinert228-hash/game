import { LOGO } from "@/lib/logo";

/**
 * The mark: the "b" in the text colour with the ball in the accent colour.
 * Size it with a height class (the width follows). Pass `title` when it stands alone.
 */
export function Logo({ className = "h-8", title }: { className?: string; title?: string }) {
  return (
    <svg viewBox={LOGO.mark.viewBox} className={`w-auto ${className}`} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <path d={LOGO.b} fill="currentColor" />
      <circle cx={LOGO.ball.cx} cy={LOGO.ball.cy} r={LOGO.ball.r} fill="var(--color-accent)" />
    </svg>
  );
}
