from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

import numpy as np

QUANTILES = (0.1, 0.5, 0.9)
HORIZON = 7
RISK_HORIZON = 35
SIMS = 1000
LARGE_DEBIT = 150000
# Below this many days of history, income timing is unknown, so a month-long
# projection would assume spending with no salary and always look like overdraft.
SHORT_HISTORY_DAYS = 14


def _features(days: list[date], origin: date) -> np.ndarray:
    rows = []
    for d in days:
        dom = d.day / 31.0
        rows.append([
            1.0,
            1.0 if d.weekday() >= 5 else 0.0,
            math.sin(2 * math.pi * dom),
            math.cos(2 * math.pi * dom),
            (d - origin).days / 90.0,
        ])
    return np.asarray(rows, dtype=float)


def fit_quantile(x: np.ndarray, y: np.ndarray, q: float, iters: int = 100) -> np.ndarray:
    ridge = 1e-3 * np.eye(x.shape[1])
    beta = np.linalg.solve(x.T @ x + ridge, x.T @ y)
    for _ in range(iters):
        r = y - x @ beta
        w = np.where(r >= 0, q, 1 - q) / np.maximum(np.abs(r), 1.0)
        w = w / w.mean()
        xw = x.T * w
        nxt = np.linalg.solve(xw @ x + ridge, xw @ y)
        if np.max(np.abs(nxt - beta)) < 1e-4:
            beta = nxt
            break
        beta = nxt
    return beta


@dataclass
class DayBand:
    day: date
    p10: float
    p50: float
    p90: float


@dataclass
class Forecast:
    bands: list[DayBand]
    paths: np.ndarray
    scheduled: np.ndarray
    income: np.ndarray
    next_income_day: date | None
    expected_income: float
    bills: list[dict]
    method: str
    total: dict = field(default_factory=dict)
    risk_days: int = RISK_HORIZON

    def _net(self) -> np.ndarray:
        n = self.risk_days
        return self.paths[:, :n] + self.scheduled[:n] - self.income[:n]

    def overdraft_prob(self, balance: float, transfer: float) -> float:
        start = balance - transfer
        if start < 0:
            return 1.0
        return float(np.mean((start - self._net()).min(axis=1) < 0))

    def p90_dip(self) -> float:
        return float(np.quantile(np.maximum(self._net().max(axis=1), 0.0), 0.9))

    def p50_total(self) -> float:
        return float(np.quantile(self.paths[:, HORIZON - 1], 0.5))

    def to_json(self) -> dict:
        return {
            "method": self.method,
            "days": [
                {"date": b.day.isoformat(), "p10": round(b.p10), "p50": round(b.p50), "p90": round(b.p90)}
                for b in self.bands
            ],
            "total": {k: round(v) for k, v in self.total.items()},
            "bills": [{"date": b["date"].isoformat(), "amount": b["amount"]} for b in self.bills],
            "next_income_day": self.next_income_day.isoformat() if self.next_income_day else None,
            "expected_income": round(self.expected_income),
        }


def _as_date(t) -> date:
    if isinstance(t, datetime):
        return t.date()
    if isinstance(t, date):
        return t
    return datetime.fromisoformat(str(t).replace("Z", "+00:00")).date()


def _daily_series(history: list[dict], today: date, lookback: int = 90) -> tuple[list[date], np.ndarray]:
    start = today - timedelta(days=lookback)
    spend: dict[date, float] = {}
    first = None
    for h in history:
        if h["direction"] != "debit" or float(h["amount"]) >= LARGE_DEBIT:
            continue
        d = _as_date(h["time"])
        if d < start or d >= today:
            continue
        spend[d] = spend.get(d, 0.0) + float(h["amount"])
        first = d if first is None or d < first else first
    for h in history:
        d = _as_date(h["time"])
        if start <= d < today:
            first = d if first is None or d < first else first
    if first is None:
        return [], np.zeros(0)
    days = [first + timedelta(days=i) for i in range((today - first).days)]
    return days, np.asarray([spend.get(d, 0.0) for d in days])


def _income(history: list[dict], today: date) -> tuple[date | None, float]:
    credits = sorted(
        ((_as_date(h["time"]), float(h["amount"])) for h in history if h["direction"] == "credit" and float(h["amount"]) >= 100000),
        key=lambda c: c[0],
    )
    if not credits:
        return None, 0.0
    if len(credits) >= 2:
        gaps = [(credits[i][0] - credits[i - 1][0]).days for i in range(1, len(credits))]
        gap = int(np.median(gaps)) or 30
    else:
        gap = 30
    nxt = credits[-1][0] + timedelta(days=gap)
    while nxt < today:
        nxt += timedelta(days=gap)
    return nxt, float(np.median([a for _, a in credits]))


def _bills(history: list[dict], today: date, horizon: int) -> list[dict]:
    out = []
    for h in history:
        if h["direction"] != "debit" or float(h["amount"]) < LARGE_DEBIT:
            continue
        d = _as_date(h["time"])
        age = (today - d).days
        if not 0 < age <= 35:
            continue
        due = d + timedelta(days=30)
        if today <= due < today + timedelta(days=horizon):
            out.append({"date": due, "amount": int(h["amount"])})
    return out


def _sample(rng: np.random.Generator, p10: np.ndarray, p50: np.ndarray, p90: np.ndarray) -> np.ndarray:
    tail = p90 + 1.5 * (p90 - p50) + 1.0
    u = rng.random((SIMS, len(p50)))
    out = np.empty_like(u)
    for j in range(len(p50)):
        out[:, j] = np.interp(u[:, j], [0.0, 0.1, 0.5, 0.9, 1.0], [0.0, p10[j], p50[j], p90[j], tail[j]])
    return out


def forecast(history: list[dict], now, seed: int = 7) -> Forecast:
    today = _as_date(now)
    days, y = _daily_series(history, today)
    future = [today + timedelta(days=i) for i in range(RISK_HORIZON)]
    if len(y) >= 21:
        origin = days[0]
        x = _features(days, origin)
        xf = _features(future, origin)
        preds = np.stack([np.maximum(xf @ fit_quantile(x, y, q), 0.0) for q in QUANTILES])
        preds.sort(axis=0)
        method = "quantile_regression"
    elif len(y) > 0:
        qs = np.quantile(y, QUANTILES)
        preds = np.repeat(qs[:, None], RISK_HORIZON, axis=1)
        method = "empirical_quantiles"
    else:
        preds = np.zeros((3, RISK_HORIZON))
        method = "no_history"
    short = len(y) < SHORT_HISTORY_DAYS
    if short and len(y) > 0:
        method += "+short_history"
    p10, p50, p90 = preds
    rng = np.random.default_rng(seed)
    paths = np.cumsum(_sample(rng, p10, p50, p90), axis=1)
    nxt, amount = _income(history, today)
    income = np.zeros(RISK_HORIZON)
    if nxt is not None:
        offset = (nxt - today).days
        if 0 <= offset < RISK_HORIZON:
            income[offset:] = amount
    bills = _bills(history, today, RISK_HORIZON)
    scheduled = np.zeros(RISK_HORIZON)
    for b in bills:
        scheduled[(b["date"] - today).days:] += b["amount"]
    bills_7 = [b for b in bills if (b["date"] - today).days < HORIZON]
    bands = []
    for i in range(HORIZON):
        extra = sum(b["amount"] for b in bills_7 if (b["date"] - today).days == i)
        bands.append(DayBand(future[i], float(p10[i]) + extra, float(p50[i]) + extra, float(p90[i]) + extra))
    week = paths[:, HORIZON - 1] + scheduled[HORIZON - 1]
    return Forecast(
        bands=bands,
        paths=paths,
        scheduled=scheduled,
        income=income,
        next_income_day=nxt,
        expected_income=amount,
        bills=bills,
        method=method,
        risk_days=HORIZON if short else RISK_HORIZON,
        total={"p10": float(np.quantile(week, 0.1)), "p50": float(np.quantile(week, 0.5)), "p90": float(np.quantile(week, 0.9))},
    )
