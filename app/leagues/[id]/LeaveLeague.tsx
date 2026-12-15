"use client";
export function LeaveLeague({ id, isOwner }: { id: string; isOwner: boolean }) {
  return (
    <button
      type="button"
      className="w-full rounded-xl border border-miss/50 px-4 py-3 text-sm text-miss"
      onClick={async () => {
        if (!confirm(isOwner ? "Delete this league for everyone?" : "Leave this league?")) return;
        const r = await fetch(`/api/leagues/${id}`, { method: "DELETE" });
        if (r.ok) window.location.href = "/leagues";
      }}
    >
      {isOwner ? "Delete league" : "Leave league"}
    </button>
  );
}
