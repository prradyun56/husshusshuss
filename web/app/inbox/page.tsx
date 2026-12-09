"use client";

import { useCallback, useEffect, useState } from "react";
import type { Proposal } from "@/lib/api";
import { USER, api, post, rs } from "@/lib/api";
import { ProposalRow } from "@/lib/ui";

export default function Inbox() {
  const [items, setItems] = useState<Proposal[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      setItems(await api<Proposal[]>(`/users/${USER}/proposals?status=pending_approval`));
    } catch (e) {
      setMsg((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [load]);

  async function act(p: Proposal, action: "approve" | "decline") {
    setBusy(p.id);
    try {
      const r = await post<Proposal>(`/proposals/${p.id}/${action}`);
      setMsg(`${rs(r.amount)}: ${r.status.replace("_", " ")} (${r.rule}). ${r.explanation}`);
    } catch (e) {
      setMsg((e as Error).message);
    }
    setBusy("");
    load();
  }

  return (
    <div>
      <h1>Approval inbox</h1>
      <p className="text-sm muted mb-3">
        Proposals that passed every rule but are above your approval limit. Approving re-runs the policy engine against
        your current balance and caps before anything moves.
      </p>
      {msg && <p className="text-sm mb-3">{msg}</p>}
      <div className="space-y-2">
        {items.map((p) => (
          <ProposalRow
            key={p.id}
            p={p}
            actions={
              <>
                <button className="btn btn-primary" disabled={busy === p.id} onClick={() => act(p, "approve")}>
                  Approve
                </button>
                <button className="btn" disabled={busy === p.id} onClick={() => act(p, "decline")}>
                  Decline
                </button>
              </>
            }
          />
        ))}
        {items.length === 0 && <p className="muted text-sm">Nothing waiting for you.</p>}
      </div>
    </div>
  );
}
