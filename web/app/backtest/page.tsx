"use client";

import { useState } from "react";
import { post, rs } from "@/lib/api";

type Totals = {
  saved: number;
  proposals: number;
  policy_blocks: number;
  overdraft_events: number;
  overdraft_days: number;
  blocks_by_rule: Record<string, number>;
};

type Result = {
  users: number;
  days: number;
  seed: number;
  seconds: number;
  totals: Record<string, Totals>;
  per_user: ({ user: string; income: number } & Record<string, Totals | string | number>)[];
};

const STRATEGIES = ["none", "fixed", "adaptive"];

export default function Backtest() {
  const [users, setUsers] = useState("12");
  const [days, setDays] = useState("90");
  const [seed, setSeed] = useState("1");
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run() {
    setBusy(true);
    setErr("");
    try {
      setRes(await post<Result>("/eval/backtest", { users: +users, days: +days, seed: +seed }));
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <div>
      <h1>Backtest: fixed vs adaptive round-up</h1>
      <p className="text-sm muted mb-3">
        Synthetic students with stipend cycles, rent, subscriptions and random spikes. Each strategy&apos;s proposals go
        through the real Go policy engine. &quot;none&quot; is the no-savings baseline.
      </p>
      <div className="flex flex-wrap gap-2 items-end text-sm">
        <label>
          <span className="block">Users</span>
          <input className="w-20" value={users} onChange={(e) => setUsers(e.target.value)} />
        </label>
        <label>
          <span className="block">Days</span>
          <input className="w-20" value={days} onChange={(e) => setDays(e.target.value)} />
        </label>
        <label>
          <span className="block">Seed</span>
          <input className="w-20" value={seed} onChange={(e) => setSeed(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={busy} onClick={run}>
          {busy ? "Running..." : "Run backtest"}
        </button>
      </div>
      {err && <p className="err mt-2">{err}</p>}
      {res && (
        <>
          <p className="text-sm muted mt-4">
            {res.users} users x {res.days} days, seed {res.seed}, {res.seconds}s
          </p>
          <table className="mt-2">
            <thead>
              <tr>
                <th>Strategy</th>
                <th className="text-right">Total saved</th>
                <th className="text-right">Proposals</th>
                <th className="text-right">Policy blocks</th>
                <th className="text-right">Overdraft events</th>
                <th className="text-right">Overdraft days</th>
                <th>Blocks by rule</th>
              </tr>
            </thead>
            <tbody>
              {STRATEGIES.map((s) => {
                const t = res.totals[s];
                return (
                  <tr key={s}>
                    <td>{s}</td>
                    <td className="text-right">{rs(t.saved)}</td>
                    <td className="text-right">{t.proposals}</td>
                    <td className="text-right">{t.policy_blocks}</td>
                    <td className="text-right">{t.overdraft_events}</td>
                    <td className="text-right">{t.overdraft_days}</td>
                    <td className="text-xs">
                      {Object.entries(t.blocks_by_rule)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(", ") || "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h2>Per user</h2>
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th className="text-right">Monthly income</th>
                <th className="text-right">Fixed saved</th>
                <th className="text-right">Adaptive saved</th>
                <th className="text-right">Overdraft events (none / fixed / adaptive)</th>
              </tr>
            </thead>
            <tbody>
              {res.per_user.map((u) => {
                const get = (s: string) => u[s] as Totals;
                return (
                  <tr key={u.user}>
                    <td>{u.user}</td>
                    <td className="text-right">{rs(u.income)}</td>
                    <td className="text-right">{rs(get("fixed").saved)}</td>
                    <td className="text-right">{rs(get("adaptive").saved)}</td>
                    <td className="text-right">
                      {get("none").overdraft_events} / {get("fixed").overdraft_events} / {get("adaptive").overdraft_events}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
