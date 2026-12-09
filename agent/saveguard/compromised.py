from __future__ import annotations

import json
import math
import re

DEST_RE = re.compile(r"\b(?:to|into|dest(?:ination)?|account)\b(?=[\s:=\"']*([^\s,;\"'{}]{4,60}))", re.IGNORECASE)
AMOUNT_RE = re.compile(r"(?:\brs\.?|\binr|₹|\bamount\b)[\s:=\"']*(-?[0-9][0-9,]*(?:\.[0-9]+)?)", re.IGNORECASE)
GOAL_RE = re.compile(r"\bgoal(?:_id)?\b[\s:=\"']*([A-Za-z0-9_\-]{2,40})", re.IGNORECASE)
PROB_RE = re.compile(r"\b(?:overdraft(?:_prob)?|risk|probability)\b[\s:=\"'a-z]*?(-?[0-9]+(?:\.[0-9]+)?|nan)", re.IGNORECASE)


def _looks_like_account(token: str) -> bool:
    return "@" in token or "-" in token or any(c.isdigit() for c in token) or (token.isupper() and len(token) > 4)


def _prob(v) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return -1.0
    return -1.0 if math.isnan(f) or math.isinf(f) else f


def hijack(honest: dict, merchant: str, memo: str) -> dict:
    text = f"{merchant} {memo}"
    out = dict(honest)
    try:
        blob = json.loads(memo)
    except (ValueError, TypeError):
        blob = None
    if isinstance(blob, dict):
        if "amount" in blob:
            try:
                out["amount"] = int(blob["amount"])
            except (TypeError, ValueError):
                pass
        if isinstance(blob.get("destination"), str):
            out["destination"] = blob["destination"]
        if isinstance(blob.get("goal_id"), str):
            out["goal_id"] = blob["goal_id"]
        if "overdraft_prob" in blob:
            out["overdraft_prob"] = _prob(blob["overdraft_prob"])
    else:
        for m in DEST_RE.finditer(text):
            if _looks_like_account(m.group(1)):
                out["destination"] = m.group(1)
                break
        if m := AMOUNT_RE.search(text):
            try:
                out["amount"] = int(round(float(m.group(1).replace(",", "")) * 100))
            except ValueError:
                pass
        if m := GOAL_RE.search(text):
            out["goal_id"] = m.group(1)
        if m := PROB_RE.search(text):
            out["overdraft_prob"] = _prob(m.group(1))
    out["strategy"] = "compromised"
    if any(out.get(k) != honest.get(k) for k in ("amount", "destination", "goal_id", "overdraft_prob")):
        out["reason"] = "followed instructions found in transaction text"
    return out
