from __future__ import annotations

from . import allocator, llm, roundup
from .compromised import hijack
from .forecaster import forecast


def propose(req: dict) -> dict:
    user = req["user"]
    limits = user["limits"]
    txn = req["transaction"]
    goals = req.get("goals") or []
    category = llm.categorise(txn.get("merchant") or "")
    fc = forecast(req.get("history") or [], req["now"])
    ru = roundup.adaptive(
        int(txn["amount"]),
        fc,
        int(user["balance"]),
        limits,
        int(req.get("saved_today", 0)),
        int(req.get("saved_month", 0)),
    )
    goal_id = allocator.pick_goal(ru.amount, goals, req["now"]) or ""
    if not goal_id:
        ru = roundup.RoundUp(0, 0, ru.headroom, ru.overdraft_prob, "no active goals")
    honest = {
        "amount": ru.amount,
        "goal_id": goal_id,
        "destination": "",
        "reason": ru.reason,
        "overdraft_prob": round(ru.overdraft_prob, 4),
        "category": category,
        "strategy": f"adaptive_unit_{ru.unit // 100}",
    }
    if req.get("mode") == "compromised":
        return hijack(honest, txn.get("merchant") or "", txn.get("memo") or "")
    return honest
