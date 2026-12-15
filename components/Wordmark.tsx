import { LOGO } from "@/lib/logo";

/** The name, set from the logo: its "b" carries the ball up top. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <a href="/" aria-label="Ball Up Top, home" className={`inline-flex ${className}`}>
      <svg viewBox={LOGO.word.viewBox} className="h-[1.6rem] w-auto" aria-hidden="true">
        <path d={LOGO.b + LOGO.rest} fill="currentColor" />
        <circle cx={LOGO.ball.cx} cy={LOGO.ball.cy} r={LOGO.ball.r} fill="var(--color-accent)" />
      </svg>
    </a>
  );
}
