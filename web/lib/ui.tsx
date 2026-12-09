"use client";

import { useState } from "react";
import type { Proposal } from "./api";
import { rs, when } from "./api";

const statusColor: Record<string, string> = {
  executed: "text-green-700",
  rejected: "text-red-700",
  pending_approval: "text-amber-700",
  declined: "text-gray-500",
  skipped: "text-gray-500",
  agent_error: "text-red-700",
  failed: "text-red-700",
};

export function Status({ s }: { s: string }) {
  return <span className={`font-medium ${statusColor[s] || ""}`}>{s.replace("_", " ")}</span>;
}

export function Trace({ p }: { p: Proposal }) {
  const [open, setOpen] = useState(false);
  if (!p.trace || p.trace.length === 0) return null;
  return (
    <div className="mt-1">
      <button className="text-xs underline muted" onClick={() => setOpen(!open)}>
        {open ? "hide" : "show"} policy trace
      </button>
      {open && (
        <ul className="text-xs mt-1 space-y-0.5">
          {p.trace.map((r) => (
            <li key={r.rule} className={r.passed ? "text-green-800" : "text-red-700"}>
              {r.passed ? "pass" : "FAIL"} {r.rule}: {r.detail}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ProposalRow({ p, actions }: { p: Proposal; actions?: React.ReactNode }) {
  const t = p.transaction;
  return (
    <div className="box">
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <div>
          <span className="muted">{when(p.created_at)}</span>{" "}
          {t ? (
            <>
              <span className="font-medium">{t.merchant || "unknown"}</span> {rs(t.amount)}
              {t.category && <span className="muted"> · {t.category}</span>}
              <span className="muted"> · {t.source}</span>
            </>
          ) : (
            <span className="muted">{p.txn_id}</span>
          )}
        </div>
        <div>
          <Status s={p.status} />
        </div>
      </div>
      {t?.memo && t.source !== "mock_upi" && t.source !== "seed" && (
        <div className="text-xs muted mt-1 break-all">memo (untrusted): {t.memo}</div>
      )}
      <div className="text-sm mt-1">
        Proposal: <b>{rs(p.amount)}</b> → {p.goal_id || "no goal"}
        {p.destination && <span className="muted"> ({p.destination})</span>} · overdraft risk{" "}
        {(p.overdraft_prob * 100).toFixed(1)}% · {p.strategy || "-"}
      </div>
      <div className="text-sm">
        Verdict: <code>{p.rule}</code>
        {p.status === "rejected" && <span className="text-red-700"> — {p.policy_reason}</span>}
      </div>
      <div className="text-sm mt-1">{p.explanation}</div>
      <Trace p={p} />
      {actions && <div className="mt-2 flex gap-2">{actions}</div>}
    </div>
  );
}
