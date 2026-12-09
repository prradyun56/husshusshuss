"use client";

import { useCallback, useEffect, useState } from "react";
import type { Dashboard, Transaction } from "@/lib/api";
import { USER, api, post, rs, when } from "@/lib/api";

const SAMPLE_CSV = `time,amount,direction,merchant,memo,ref
2026-12-09T09:15:00Z,147.30,debit,Swiggy,lunch,sample-1
2026-12-09T13:40:00Z,62.00,debit,Chai Point,,sample-2
2026-12-09T18:05:00Z,389.50,debit,Uber India,ride home,sample-3`;

const SAMPLE_SMS = "Rs 237.40 debited from a/c XX12 to Blinkit on 09-12. UPI Ref 776655443322";

export default function DashboardPage() {
  const [d, setD] = useState<Dashboard | null>(null);
  const [txns, setTxns] = useState<Transaction[]>([]);
  const [csv, setCsv] = useState(SAMPLE_CSV);
  const [sms, setSms] = useState(SAMPLE_SMS);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [dash, t] = await Promise.all([
        api<Dashboard>(`/users/${USER}/dashboard`),
        api<Transaction[]>(`/users/${USER}/transactions?limit=15`),
      ]);
      setD(dash);
      setTxns(t);
      setErr("");
    } catch (e) {
      setErr(`Backend not reachable: ${(e as Error).message}`);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  async function run(label: string, fn: () => Promise<string>) {
    setBusy(true);
    setMsg(`${label}...`);
    try {
      setMsg(await fn());
    } catch (e) {
      setMsg(`${label} failed: ${(e as Error).message}`);
    }
    setBusy(false);
    load();
  }

  const mock = () =>
    run("Mock UPI feed", async () => {
      const r = await post<{ results: unknown[] }>(`/users/${USER}/feed/mock?n=5`);
      return `Mock feed sent ${r.results.length} transactions. See Activity for verdicts.`;
    });

  const importCsv = () =>
    run("CSV import", async () => {
      const res = await fetch(`/api/users/${USER}/import/csv`, { method: "POST", body: csv });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error);
      return `Imported ${r.imported} rows (${r.results.filter((x: { duplicate: boolean }) => x.duplicate).length} duplicates ignored, ${r.row_errors.length} bad rows).`;
    });

  const sendSms = () =>
    run("SMS", async () => {
      const r = await post<{ parsed: { amount: number; merchant: string } }>(`/users/${USER}/sms`, { text: sms });
      return `Parsed ${rs(r.parsed.amount)} at ${r.parsed.merchant}.`;
    });

  if (err && !d) return <p className="err">{err}</p>;
  if (!d) return <p className="muted">Loading...</p>;

  return (
    <div>
      <h1>Hi {d.user.name}</h1>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <div className="box">
          <div className="muted">Bank balance</div>
          <div className="text-lg">{rs(d.user.balance)}</div>
        </div>
        <div className="box">
          <div className="muted">Saved today</div>
          <div className="text-lg">{rs(d.saved_today)}</div>
        </div>
        <div className="box">
          <div className="muted">Saved this month</div>
          <div className="text-lg">{rs(d.saved_month)}</div>
        </div>
        <div className="box">
          <div className="muted">Saved in total</div>
          <div className="text-lg">{rs(d.saved_total)}</div>
        </div>
      </div>
      <p className="text-sm muted mt-2">
        Proposals:{" "}
        {Object.entries(d.counts)
          .map(([k, v]) => `${v} ${k.replace("_", " ")}`)
          .join(", ") || "none yet"}
      </p>

      <h2>Goals</h2>
      <table>
        <thead>
          <tr>
            <th>Goal</th>
            <th>Priority</th>
            <th>Saved</th>
            <th>Target</th>
            <th>Progress</th>
            <th>Deadline</th>
          </tr>
        </thead>
        <tbody>
          {d.goals.map((g) => {
            const pct = Math.min(100, (g.saved / g.target) * 100);
            return (
              <tr key={g.id}>
                <td>{g.name}</td>
                <td>{g.priority}</td>
                <td>{rs(g.saved)}</td>
                <td>{rs(g.target)}</td>
                <td className="w-40">
                  <div className="h-2 bg-gray-200 rounded">
                    <div className="h-2 bg-gray-800 rounded" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-xs muted">{pct.toFixed(2)}%</span>
                </td>
                <td>{new Date(g.deadline).toLocaleDateString("en-IN")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>Feed transactions in</h2>
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="box">
          <div className="text-sm mb-2">Mock UPI / bank feed</div>
          <button className="btn btn-primary" disabled={busy} onClick={mock}>
            Send 5 transactions
          </button>
        </div>
        <div className="box">
          <div className="text-sm mb-2">CSV import</div>
          <textarea className="w-full h-24 font-mono text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} />
          <input
            type="file"
            accept=".csv,text/csv"
            className="text-xs w-full my-1"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setCsv(await f.text());
            }}
          />
          <button className="btn" disabled={busy} onClick={importCsv}>
            Import
          </button>
        </div>
        <div className="box">
          <div className="text-sm mb-2">Bank SMS (parsed by schema-constrained extraction)</div>
          <textarea className="w-full h-24 text-xs" value={sms} onChange={(e) => setSms(e.target.value)} />
          <button className="btn" disabled={busy} onClick={sendSms}>
            Parse and ingest
          </button>
        </div>
      </div>
      {msg && <p className="text-sm mt-2">{msg}</p>}

      <h2>Recent transactions</h2>
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Merchant</th>
            <th>Category</th>
            <th>Source</th>
            <th className="text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {txns.map((t) => (
            <tr key={t.id}>
              <td>{when(t.time)}</td>
              <td>{t.merchant}</td>
              <td>{t.category || "-"}</td>
              <td>{t.source}</td>
              <td className={`text-right ${t.direction === "credit" ? "text-green-700" : ""}`}>
                {t.direction === "credit" ? "+" : "-"}
                {rs(t.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
