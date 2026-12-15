"use client";
import { useEffect, useState } from "react";
import { api, btn, fmtTime } from "@/components/admin/api";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function AuditPage() {
  const [actor, setActor] = useState("all");
  const [page, setPage] = useState(1);
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    api<any>(`/api/admin/audit?actor=${actor}&page=${page}`).then(setD);
  }, [actor, page]);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl">Audit log</h1>
      <div className="flex gap-1" role="tablist">
        {["all", "system", "admin"].map((a) => (
          <button key={a} role="tab" aria-selected={actor === a} className={`${btn} ${actor === a ? "bg-panel-2" : ""}`} onClick={() => (setActor(a), setPage(1))}>
            {a}
          </button>
        ))}
      </div>
      <ul className="space-y-1 text-sm">
        {d?.entries.map((e: any) => (
          <li key={e.id} className="rounded-lg border border-line p-2">
            <div>
              <span className="text-muted">{fmtTime(e.createdAt)}</span> <span className="font-mono">{e.action}</span> · {e.entityType} {e.entityId} · by{" "}
              <strong>{e.actorName}</strong>
            </div>
            {(e.before || e.after) && (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted">Details</summary>
                <pre className="overflow-x-auto">{JSON.stringify({ before: e.before, after: e.after }, null, 2)}</pre>
              </details>
            )}
          </li>
        ))}
      </ul>
      {d && (
        <div className="flex items-center gap-2 text-sm">
          <button className={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="text-muted">Page {page} of {Math.max(1, Math.ceil(d.total / 50))}</span>
          <button className={btn} disabled={page * 50 >= d.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
