export const metadata = { title: "Check your email" };

export default function CheckEmail() {
  return (
    <div className="animate-rise mt-16 text-center">
      <span aria-hidden="true" className="mx-auto block h-4 w-4 rounded-full bg-accent" />
      <h1 className="mt-6 font-display text-4xl font-semibold tracking-[-0.03em]">Check your email</h1>
      <p className="mx-auto mt-3 max-w-xs text-muted">We sent you a sign-in link. Open it on this device to continue. Your selection is saved.</p>
      <p className="mx-auto mt-6 max-w-xs text-sm text-muted">Once you&apos;re in, you can create a password on your profile and skip the email next time.</p>
    </div>
  );
}
