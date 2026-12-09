from __future__ import annotations

from dataclasses import dataclass

from .forecaster import Forecast

UNITS = (0, 1000, 2000, 5000, 10000)
FIXED_UNIT = 1000


def round_up(amount: int, unit: int) -> int:
    if unit <= 0 or amount <= 0:
        return 0
    return (-amount) % unit


@dataclass
class RoundUp:
    amount: int
    unit: int
    headroom: float
    overdraft_prob: float
    reason: str


def remaining_room(limits: dict, saved_today: int, saved_month: int) -> int:
    return max(0, min(
        int(limits["per_txn_cap"]),
        int(limits["daily_cap"]) - saved_today,
        int(limits["monthly_cap"]) - saved_month,
    ))


def headroom(fc: Forecast, balance: int, min_balance: int) -> float:
    return balance - min_balance - fc.p90_dip()


def pick_unit(room: float, typical: float) -> int:
    if room <= 0:
        return 0
    ratio = room / max(typical, 10000.0)
    if ratio < 0.5:
        return UNITS[1]
    if ratio < 1.5:
        return UNITS[2]
    if ratio < 3:
        return UNITS[3]
    return UNITS[4]


def adaptive(txn_amount: int, fc: Forecast, balance: int, limits: dict, saved_today: int, saved_month: int) -> RoundUp:
    threshold = float(limits["overdraft_threshold"])
    room = headroom(fc, balance, int(limits["min_balance"]))
    unit = pick_unit(room, fc.p50_total())
    cap = remaining_room(limits, saved_today, saved_month)
    floor_room = balance - int(limits["min_balance"])
    idx = UNITS.index(unit)
    while idx > 0:
        unit = UNITS[idx]
        amt = round_up(txn_amount, unit)
        prob = fc.overdraft_prob(balance, amt)
        if amt == 0:
            return RoundUp(0, unit, room, prob, f"purchase is already a multiple of Rs {unit // 100}")
        if amt > txn_amount:
            idx -= 1
            continue
        if amt <= cap and amt <= floor_room and prob <= 0.8 * threshold:
            return RoundUp(amt, unit, room, prob, f"round up to the next Rs {unit // 100}; 7-day headroom Rs {room / 100:,.0f}")
        idx -= 1
    prob = fc.overdraft_prob(balance, 0)
    why = "no headroom over the 7-day p90 spend forecast" if room <= 0 else "every round-up unit would breach a limit or the overdraft threshold"
    return RoundUp(0, 0, room, prob, why)


def fixed(txn_amount: int, fc: Forecast, balance: int, unit: int = FIXED_UNIT) -> RoundUp:
    amt = round_up(txn_amount, unit)
    return RoundUp(amt, unit, headroom(fc, balance, 0), fc.overdraft_prob(balance, amt), f"fixed round up to Rs {unit // 100}")
