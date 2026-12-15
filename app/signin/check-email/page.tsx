export const metadata = { title: "Check your email" };

export default function CheckEmail() {
  return (
    <div className="mt-10 rounded-3xl border border-line bg-panel p-8 text-center">
      <h1 className="font-display text-3xl">Check your email</h1>
      <p className="mt-3 text-muted">We sent you a sign-in link. Open it on this device to continue — your pick selection is saved.</p>
    </div>
  );
}
