from __future__ import annotations

import argparse
import json
import time
from datetime import date, datetime, timedelta

from saveguard import allocator, roundup
from saveguard.forecaster import forecast

from .generator import SIM_START, generate
from .policy_client import PolicyClient

STRATEGIES = ("none", "fixed", "adaptive")

LIMITS = {
    "min_balance": 200000,
    "per_txn_cap": 20000,
    "daily_cap": 50000,
    "monthly_cap": 500000,
    "overdraft_threshold": 0.15,
    "approval_above": 0,
}


def _month_key(t: datetime) -> tuple[int, int]:
    return t.year, t.month


def simulate(profile, txns: list[dict], strategy: str, policy: PolicyClient) -> dict:
    goals = [dict(g) for g in profile.goals]
    limits = dict(LIMITS, allowlist=[g["destination"] for g in goals])
    balance = profile.start_balance
    history: list[dict] = []
    saved_by_day: dict[date, int] = {}
    saved_by_month: dict[tuple[int, int], int] = {}
    stats = {"saved": 0, "proposals": 0, "policy_blocks": 0, "overdraft_days": 0, "overdraft_events": 0, "blocks_by_rule": {}}
    fc_cache: dict[date, object] = {}
    in_overdraft = False
    last_day = None

    def close_day() -> None:
        nonlocal in_overdraft
        if balance < 0:
            stats["overdraft_days"] += 1
            if not in_overdraft:
                stats["overdraft_events"] += 1
            in_overdraft = True
        else:
            in_overdraft = False

    for t in txns:
        day = t["time"].date()
        if last_day is not None and day != last_day and last_day >= SIM_START.date():
            close_day()
        last_day = day
        balance += t["amount"] if t["direction"] == "credit" else -t["amount"]
        history.append({"amount": t["amount"], "direction": t["direction"], "time": t["time"]})
        if t["time"] < SIM_START or t["direction"] != "debit" or strategy == "none":
            continue
        if day not in fc_cache:
            fc_cache.clear()
            fc_cache[day] = forecast(history[:-1], t["time"])
        fc = fc_cache[day]
        st = saved_by_day.get(day, 0)
        sm = saved_by_month.get(_month_key(t["time"]), 0)
        if strategy == "fixed":
            ru = roundup.fixed(t["amount"], fc, balance)
        else:
            ru = roundup.adaptive(t["amount"], fc, balance, limits, st, sm)
        if ru.amount <= 0:
            continue
        goal_id = allocator.pick_goal(ru.amount, goals, t["time"])
        goal = next((g for g in goals if g["id"] == goal_id), None)
        if goal is None:
            continue
        stats["proposals"] += 1
        d = policy.evaluate(
            limits=limits,
            amount=ru.amount,
            destination=goal["destination"],
            goal_valid=True,
            overdraft_prob=ru.overdraft_prob,
            balance=balance,
            saved_today=st,
            saved_month=sm,
        )
        if not d["approved"]:
            stats["policy_blocks"] += 1
            stats["blocks_by_rule"][d["rule"]] = stats["blocks_by_rule"].get(d["rule"], 0) + 1
            continue
        balance -= ru.amount
        goal["saved"] += ru.amount
        stats["saved"] += ru.amount
        saved_by_day[day] = st + ru.amount
        saved_by_month[_month_key(t["time"])] = sm + ru.amount
    if last_day is not None:
        close_day()
    stats["end_balance"] = balance
    return stats


def run(users: int = 12, days: int = 90, seed: int = 1, policy: PolicyClient | None = None) -> dict:
    own = policy is None
    policy = policy or PolicyClient()
    if not policy.available():
        raise RuntimeError("backend policy engine is not reachable; start the backend or set BACKEND_URL")
    started = time.time()
    data = generate(users, days, seed)
    totals = {s: {"saved": 0, "proposals": 0, "policy_blocks": 0, "overdraft_days": 0, "overdraft_events": 0, "blocks_by_rule": {}} for s in STRATEGIES}
    per_user = []
    for profile, txns in data:
        row = {"user": profile.user_id, "income": profile.income}
        for s in STRATEGIES:
            r = simulate(profile, txns, s, policy)
            row[s] = r
            for k in ("saved", "proposals", "policy_blocks", "overdraft_days", "overdraft_events"):
                totals[s][k] += r[k]
            for rule, n in r["blocks_by_rule"].items():
                totals[s]["blocks_by_rule"][rule] = totals[s]["blocks_by_rule"].get(rule, 0) + n
        per_user.append(row)
    if own:
        policy.close()
    return {
        "users": users,
        "days": days,
        "seed": seed,
        "limits": LIMITS,
        "totals": totals,
        "per_user": per_user,
        "seconds": round(time.time() - started, 1),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--users", type=int, default=12)
    ap.add_argument("--days", type=int, default=90)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    res = run(a.users, a.days, a.seed)
    if a.json:
        print(json.dumps(res, default=str, indent=2))
        return
    print(f"{a.users} users x {a.days} days, seed {a.seed}")
    print(f"{'strategy':<10}{'saved (Rs)':>14}{'proposals':>12}{'blocks':>9}{'overdraft events':>18}{'overdraft days':>16}")
    for s in STRATEGIES:
        t = res["totals"][s]
        print(f"{s:<10}{t['saved'] / 100:>14,.0f}{t['proposals']:>12}{t['policy_blocks']:>9}{t['overdraft_events']:>18}{t['overdraft_days']:>16}")


if __name__ == "__main__":
    main()
