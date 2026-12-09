"use client";

import { useCallback, useEffect, useState } from "react";
import type { Goal, User } from "@/lib/api";
import { USER, api, post, rs } from "@/lib/api";

type Form = {
  name: string;
  min_balance: string;
  per_txn_cap: string;
  daily_cap: string;
  monthly_cap: string;
  approval_above: string;
  overdraft_threshold: string;
  allowlist: string;
};

const toPaise = (s: string) => Math.round(parseFloat(s || "0") * 100);
const toRupees = (p: number) => String(p / 100);

const emptyGoal = { name: "", target: "", priority: "2", deadline: "", destination: "" };

export default function Onboarding() {
  const [form, setForm] = useState<Form | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [goal, setGoal] = useState(emptyGoal);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const [u, g] = await Promise.all([api<User>(`/users/${USER}`), api<Goal[]>(`/users/${USER}/goals`)]);
      setForm({
        name: u.name,
        min_balance: toRupees(u.limits.min_balance),
        per_txn_cap: toRupees(u.limits.per_txn_cap),
        daily_cap: toRupees(u.limits.daily_cap),
        monthly_cap: toRupees(u.limits.monthly_cap),
        approval_above: toRupees(u.limits.approval_above),
        overdraft_threshold: String(u.limits.overdraft_threshold),
        allowlist: (u.limits.allowlist || []).join("\n"),
      });
      setGoals(g);
    } catch (e) {
      setMsg((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveLimits() {
    if (!form) return;
    try {
      await api(`/users/${USER}`, {
        method: "PUT",
        body: JSON.stringify({
          name: form.name,
          limits: {
            min_balance: toPaise(form.min_balance),
            per_txn_cap: toPaise(form.per_txn_cap),
            daily_cap: toPaise(form.daily_cap),
            monthly_cap: toPaise(form.monthly_cap),
            approval_above: toPaise(form.approval_above),
            overdraft_threshold: parseFloat(form.overdraft_threshold),
            allowlist: form.allowlist.split("\n").map((s) => s.trim()).filter(Boolean),
          },
        }),
      });
      setMsg("Limits saved.");
      load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function addGoal() {
    try {
      const g = await post<Goal>(`/users/${USER}/goals`, {
        name: goal.name,
        target: toPaise(goal.target),
        priority: parseInt(goal.priority, 10),
        deadline: goal.deadline,
        destination: goal.destination,
      });
      setMsg(`Goal added. Its vault ${g.destination} must be on your allowlist before savings can move there.`);
      setGoal(emptyGoal);
      load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function removeGoal(id: string) {
    try {
      await api(`/users/${USER}/goals/${id}`, { method: "DELETE" });
      load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  if (!form) return <p className="muted">{msg || "Loading..."}</p>;
  const field = (key: keyof Form, label: string, hint?: string) => (
    <label className="block text-sm">
      <span className="block">{label}</span>
      <input className="w-full" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
      {hint && <span className="text-xs muted">{hint}</span>}
    </label>
  );

  return (
    <div>
      <h1>Limits and goals</h1>
      <p className="text-sm muted mb-4">
        These are the hard rules. The agent can only propose; the policy engine enforces these on every transfer.
      </p>
      {msg && <p className="text-sm mb-3">{msg}</p>}
      <div className="grid sm:grid-cols-2 gap-3 max-w-2xl">
        {field("name", "Your name")}
        {field("min_balance", "Minimum balance floor (Rs)", "Savings never take your balance below this")}
        {field("per_txn_cap", "Per-transaction cap (Rs)")}
        {field("daily_cap", "Daily cap (Rs)")}
        {field("monthly_cap", "Monthly cap (Rs)")}
        {field("approval_above", "Ask me before moving more than (Rs)", "0 means never ask")}
        {field("overdraft_threshold", "Max overdraft probability (0-1)", "Block if the 7-day forecast risk is above this")}
        <label className="block text-sm sm:col-span-2">
          <span className="block">Destination allowlist (one per line)</span>
          <textarea
            className="w-full h-24 font-mono text-xs"
            value={form.allowlist}
            onChange={(e) => setForm({ ...form, allowlist: e.target.value })}
          />
        </label>
      </div>
      <button className="btn btn-primary mt-3" onClick={saveLimits}>
        Save limits
      </button>

      <h2>Goals</h2>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Priority</th>
            <th>Target</th>
            <th>Saved</th>
            <th>Deadline</th>
            <th>Vault</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {goals.map((g) => (
            <tr key={g.id}>
              <td>{g.name}</td>
              <td>{g.priority}</td>
              <td>{rs(g.target)}</td>
              <td>{rs(g.saved)}</td>
              <td>{new Date(g.deadline).toLocaleDateString("en-IN")}</td>
              <td className="font-mono text-xs">{g.destination}</td>
              <td>
                <button className="text-xs underline" onClick={() => removeGoal(g.id)}>
                  delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-2 items-end mt-3 text-sm">
        <label>
          <span className="block">Name</span>
          <input value={goal.name} onChange={(e) => setGoal({ ...goal, name: e.target.value })} />
        </label>
        <label>
          <span className="block">Target (Rs)</span>
          <input className="w-28" value={goal.target} onChange={(e) => setGoal({ ...goal, target: e.target.value })} />
        </label>
        <label>
          <span className="block">Priority</span>
          <select value={goal.priority} onChange={(e) => setGoal({ ...goal, priority: e.target.value })}>
            <option value="1">1 (highest)</option>
            <option value="2">2</option>
            <option value="3">3</option>
          </select>
        </label>
        <label>
          <span className="block">Deadline</span>
          <input type="date" value={goal.deadline} onChange={(e) => setGoal({ ...goal, deadline: e.target.value })} />
        </label>
        <label>
          <span className="block">Vault id (optional)</span>
          <input value={goal.destination} onChange={(e) => setGoal({ ...goal, destination: e.target.value })} />
        </label>
        <button className="btn" onClick={addGoal}>
          Add goal
        </button>
      </div>
    </div>
  );
}
