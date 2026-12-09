"use client";

import { useEffect, useState } from "react";
import type { Proposal } from "@/lib/api";
import { USER, api } from "@/lib/api";
import { ProposalRow } from "@/lib/ui";

type AuditReport = { ok: boolean; entries: number; bad_seq?: number };

const filters = ["", "executed", "pending_approval", "rejected", "skipped"];

export default function Activity() {
  const [items, setItems] = useState<Proposal[]>([]);
  const [status, setStatus] = useState("");
  const [audit, setAudit] = useState<AuditReport | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const [p, a] = await Promise.all([
          api<Proposal[]>(`/users/${USER}/proposals?limit=50${status ? `&status=${status}` : ""}`),
          api<AuditReport>(`/audit/verify`),
        ]);
        if (!live) return;
        setItems(p);
        setAudit(a);
        setErr("");
      } catch (e) {
        if (live) setErr((e as Error).message);
      }
    };
    load();
    const id = setInterval(load, 3000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [status]);

  return (
    <div>
      <h1>Agent activity</h1>
      <p className="text-sm muted mb-3">
        Every transaction, the agent&apos;s proposal and the policy engine&apos;s verdict. Refreshes every 3 seconds.
      </p>
      <div className="flex flex-wrap items-center gap-3 mb-4 text-sm">
        <label>
          Show{" "}
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {filters.map((f) => (
              <option key={f} value={f}>
                {f ? f.replace("_", " ") : "all"}
              </option>
            ))}
          </select>
        </label>
        {audit && (
          <span className={audit.ok ? "text-green-700" : "text-red-700"}>
            Audit log: {audit.entries} entries, hash chain {audit.ok ? "intact" : `broken at #${audit.bad_seq}`}
          </span>
        )}
      </div>
      {err && <p className="err">{err}</p>}
      <div className="space-y-2">
        {items.map((p) => (
          <ProposalRow key={p.id} p={p} />
        ))}
        {items.length === 0 && <p className="muted text-sm">No proposals yet. Send some transactions from the dashboard.</p>}
      </div>
    </div>
  );
}
