from datetime import datetime, timedelta, timezone

from buckme.forecaster import forecast
from buckme.roundup import adaptive

NOW = datetime(2026, 12, 11, 12, tzinfo=timezone.utc)
LIMITS = {"min_balance": 10000, "per_txn_cap": 20000, "daily_cap": 50000, "monthly_cap": 500000, "overdraft_threshold": 0.2}


def few_days():
    d = NOW - timedelta(days=2)
    return [
        {"amount": 1000, "direction": "debit", "time": d.isoformat()},
        {"amount": 20000, "direction": "debit", "time": d.isoformat()},
    ]


def test_new_account_with_modest_balance_still_saves():
    fc = forecast(few_days(), NOW)
    assert fc.method.endswith("+short_history")
    r = adaptive(3700, fc, 244891, LIMITS, 0, 0)
    assert r.amount > 0, r.reason
    assert r.amount <= 3700


def test_new_account_near_the_floor_still_skips():
    fc = forecast(few_days(), NOW)
    r = adaptive(3700, fc, 15000, LIMITS, 0, 0)
    assert r.amount == 0


def test_long_history_keeps_month_view():
    hist = [{"amount": 30000, "direction": "debit", "time": (NOW - timedelta(days=i)).isoformat()} for i in range(1, 40)]
    fc = forecast(hist, NOW)
    assert fc.risk_days == 35 and "short_history" not in fc.method
