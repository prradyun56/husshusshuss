export type Limits = {
  min_balance: number;
  per_txn_cap: number;
  daily_cap: number;
  monthly_cap: number;
  overdraft_threshold: number;
  approval_above: number;
  allowlist: string[] | null;
};

export type User = { id: string; name: string; balance: number; limits: Limits; onboarded: boolean };

export type Goal = {
  id: string;
  user_id: string;
  name: string;
  target: number;
  saved: number;
  priority: number;
  deadline: string;
  destination: string;
};

export type Transaction = {
  id: string;
  amount: number;
  direction: string;
  merchant: string;
  memo: string;
  category: string;
  source: string;
  time: string;
};

export type RuleResult = { rule: string; passed: boolean; detail: string };

export type Proposal = {
  id: string;
  txn_id: string;
  goal_id: string;
  destination: string;
  amount: number;
  reason: string;
  overdraft_prob: number;
  strategy: string;
  status: string;
  rule: string;
  policy_reason: string;
  explanation: string;
  trace: RuleResult[] | null;
  created_at: string;
  transaction?: Transaction;
};

export type Dashboard = {
  user: User;
  goals: Goal[];
  saved_today: number;
  saved_month: number;
  saved_total: number;
  counts: Record<string, number>;
};

export const USER = "demo";

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    cache: "no-store",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(body?.error || body?.detail || `${res.status} ${res.statusText}`);
  return body as T;
}

export const post = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export function rs(paise: number): string {
  const v = paise / 100;
  return `Rs ${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
