export type Limits = {
  min_balance: number;
  per_txn_cap: number;
  daily_cap: number;
  monthly_cap: number;
  overdraft_threshold: number;
  approval_above: number;
  mandate?: Mandate;
  allowlist: string[] | null;
};

export type Mandate = {
  active: boolean;
  max_per_save: number;
  daily_max: number;
  monthly_max: number;
  min_free: number;
  goals: string[] | null;
  expires_at?: string;
};

export type User = { id: string; name: string; balance: number; limits: Limits; onboarded: boolean };

export type Goal = {
  id: string;
  name: string;
  target: number;
  saved: number;
  priority: number;
  deadline: string;
  destination: string;
  lock?: string;
  available?: boolean;
  unlock_note?: string;
};

export type Transaction = {
  id: string;
  amount: number;
  direction: string;
  merchant: string;
  category: string;
  source: string;
  time: string;
};

export type Proposal = {
  id: string;
  goal_id: string;
  amount: number;
  reason: string;
  status: string;
  rule: string;
  policy_reason: string;
  explanation: string;
  created_at: string;
  transaction?: Transaction;
  transfer?: Transfer;
};

export type Transfer = {
  id: string;
  amount: number;
  kind: string;
  time: string;
  provider_ref?: string;
  provider_status?: string;
};

export type Dashboard = {
  user: User;
  goals: Goal[];
  saved_today: number;
  saved_month: number;
  saved_total: number;
  set_aside?: number;
  free?: number;
  counts: Record<string, number>;
  transfers?: Transfer[];
};

export type LedgerEntry = { id: number; transfer_id: string; account: string; amount: number; time: string };

export type Config = { url: string; token: string; user: string };

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function call<T>(cfg: Config, path: string, init?: RequestInit): Promise<T> {
  if (!cfg.url) throw new ApiError(0, "Add the server address in Settings");
  const base = cfg.url.replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}/api${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.token}`,
        "ngrok-skip-browser-warning": "1",
        ...(init?.headers || {}),
      },
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Is the laptop on and ngrok running?");
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (res.status === 401) throw new ApiError(401, "Wrong access token. Check Settings.");
  if (!res.ok) throw new ApiError(res.status, body?.error || `Server error ${res.status}`);
  return body as T;
}

export const userPath = (cfg: Config, rest = "") => `/users/${encodeURIComponent(cfg.user)}${rest}`;

export function rs(paise: number): string {
  const neg = paise < 0;
  const v = Math.abs(paise) / 100;
  // Whole rupees read cleaner without ".00"; keep paise when there are any.
  const digits = Math.abs(paise) % 100 === 0 ? 0 : 2;
  const s = v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${neg ? "-" : ""}₹${s}`;
}

export function when(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function day(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
