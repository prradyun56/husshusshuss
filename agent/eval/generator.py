from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

DAILY = [
    ("Swiggy", 180), ("Zomato", 220), ("Campus Canteen", 70), ("Chai Point", 40),
    ("Uber India", 190), ("Namma Metro", 35), ("BigBasket", 600), ("Amazon Pay", 700),
    ("Myntra", 900), ("PVR Cinemas", 450), ("Apollo Pharmacy", 250), ("Xerox Corner", 25),
]
SUBSCRIPTIONS = [("Spotify", 11900), ("Netflix", 64900), ("YouTube Premium", 12900), ("Jio Recharge", 29900), ("Gym", 99900)]
SPIKES = [("Croma Electronics", 150000, 600000), ("IRCTC", 100000, 300000), ("Hospital", 150000, 500000), ("College Fees", 300000, 800000)]


@dataclass
class Profile:
    user_id: str
    start_balance: int
    income: int
    income_day: int
    rent: int
    rent_day: int
    subs: list[tuple[str, int, int]]
    spend_scale: float
    spike_rate: float
    goals: list[dict] = field(default_factory=list)


def make_profile(rng: random.Random, i: int) -> Profile:
    income = rng.choice([1500000, 2000000, 2500000, 3000000, 3500000])
    subs = [(n, a, rng.randint(2, 27)) for n, a in rng.sample(SUBSCRIPTIONS, rng.randint(2, 4))]
    return Profile(
        user_id=f"sim{i}",
        start_balance=rng.randint(300000, 1500000),
        income=income,
        income_day=rng.choice([1, 1, 5, 7, 10]),
        rent=int(income * rng.uniform(0.25, 0.42)) // 100 * 100,
        rent_day=rng.randint(2, 6),
        subs=subs,
        spend_scale=rng.uniform(0.25, 0.55) * income / 2500000,
        spike_rate=rng.uniform(0.01, 0.03),
    )


def default_goals(user_id: str, start: datetime) -> list[dict]:
    return [
        {"id": f"{user_id}-emergency", "target": 2000000, "saved": 0, "priority": 1, "deadline": start + timedelta(days=150), "destination": f"V-{user_id}-E"},
        {"id": f"{user_id}-laptop", "target": 6000000, "saved": 0, "priority": 2, "deadline": start + timedelta(days=240), "destination": f"V-{user_id}-L"},
        {"id": f"{user_id}-trip", "target": 1500000, "saved": 0, "priority": 3, "deadline": start + timedelta(days=75), "destination": f"V-{user_id}-T"},
    ]


def transactions(p: Profile, start: datetime, days: int, rng: random.Random) -> list[dict]:
    out: list[dict] = []

    def add(t: datetime, amount: int, direction: str, merchant: str) -> None:
        out.append({"id": f"{p.user_id}-{len(out)}", "amount": max(int(amount), 100), "direction": direction, "merchant": merchant, "memo": "", "time": t})

    for d in range(days):
        day = start + timedelta(days=d)
        if day.day == p.income_day:
            add(day + timedelta(hours=9), p.income, "credit", "Stipend")
        if day.day == p.rent_day:
            add(day + timedelta(hours=10), p.rent, "debit", "PG Rent")
        for name, amount, sday in p.subs:
            if day.day == sday:
                add(day + timedelta(hours=8), amount, "debit", name)
        weekend = day.weekday() >= 5
        n = rng.choices([0, 1, 2, 3, 4, 5], weights=[1, 3, 4, 3, 2, 1])[0] + (1 if weekend else 0)
        for _ in range(n):
            merchant, mean = rng.choice(DAILY)
            amount = rng.lognormvariate(0, 0.55) * mean * 100 * p.spend_scale * (1.3 if weekend else 1.0)
            add(day + timedelta(hours=rng.randint(10, 22), minutes=rng.randint(0, 59)), amount, "debit", merchant)
        if rng.random() < p.spike_rate:
            merchant, lo, hi = rng.choice(SPIKES)
            add(day + timedelta(hours=18), rng.randint(lo, hi), "debit", merchant)
    out.sort(key=lambda t: t["time"])
    return out


def generate(users: int, days: int, seed: int = 1) -> list[tuple[Profile, list[dict]]]:
    rng = random.Random(seed)
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    out = []
    for i in range(users):
        p = make_profile(rng, i)
        p.goals = default_goals(p.user_id, start)
        out.append((p, transactions(p, start - timedelta(days=30), days + 30, rng)))
    return out


SIM_START = datetime(2026, 1, 1, tzinfo=timezone.utc)
