export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <a href="/" aria-label="Ball Up Top, home" className={`court-brand ${className}`}>
      <svg viewBox="0 0 26 26" width="25" height="25" aria-hidden="true">
        <circle cx="13" cy="13" r="13" fill="#ffc72c" />
        <path d="M2 6L24 20M6 24L20 2M0 15Q12 16 11 0M15 26Q14 10 26 11" stroke="#102445" strokeWidth="1.7" fill="none" />
      </svg>
      Ball Up Top
    </a>
  );
}
