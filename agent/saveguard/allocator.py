from __future__ import annotations

from datetime import datetime

PRIORITY_WEIGHT = {1: 1.0, 2: 0.6, 3: 0.35}


def _parse(t) -> datetime:
    if isinstance(t, datetime):
        return t
    return datetime.fromisoformat(str(t).replace("Z", "+00:00"))


def weights(goals: list[dict], now) -> dict[str, float]:
    now = _parse(now)
    raw: dict[str, float] = {}
    for g in goals:
        remaining = int(g["target"]) - int(g["saved"])
        if remaining <= 0:
            continue
        days = max((_parse(g["deadline"]) - now).days, 1)
        pw = PRIORITY_WEIGHT.get(int(g["priority"]), 0.2)
        raw[g["id"]] = pw * (remaining / days)
    total = sum(raw.values())
    if total <= 0:
        return {}
    return {k: v / total for k, v in raw.items()}


def split(amount: int, goals: list[dict], now) -> dict[str, int]:
    w = weights(goals, now)
    if not w or amount <= 0:
        return {}
    exact = {k: amount * v for k, v in w.items()}
    out = {k: int(v) for k, v in exact.items()}
    left = amount - sum(out.values())
    for k in sorted(exact, key=lambda k: exact[k] - out[k], reverse=True)[:left]:
        out[k] += 1
    return out


def pick_goal(amount: int, goals: list[dict], now) -> str | None:
    w = weights(goals, now)
    if not w:
        return None
    active = [g for g in goals if g["id"] in w]
    pot = sum(int(g["saved"]) for g in active) + amount
    deficit = {g["id"]: w[g["id"]] * pot - int(g["saved"]) for g in active}
    return max(sorted(deficit), key=lambda k: deficit[k])
