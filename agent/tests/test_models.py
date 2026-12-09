from datetime import datetime, timedelta, timezone

from buckme import allocator, roundup
from buckme.forecaster import forecast

NOW = datetime(2026, 3, 15, 12, tzinfo=timezone.utc)


def history(days=60, daily=50000, salary=3000000):
    out = []
    for d in range(days, 0, -1):
        t = NOW - timedelta(days=d)
        out.append({"amount": daily + (20000 if t.weekday() >= 5 else 0), "direction": "debit", "time": t})
        if t.day == 1:
            out.append({"amount": salary, "direction": "credit", "time": t})
    return out


LIMITS = {"min_balance": 200000, "per_txn_cap": 20000, "daily_cap": 50000, "monthly_cap": 500000, "overdraft_threshold": 0.15}


def test_forecast_bands_are_ordered_and_sized():
    fc = forecast(history(), NOW)
    assert fc.method == "quantile_regression"
    assert len(fc.bands) == 7
    for b in fc.bands:
        assert 0 <= b.p10 <= b.p50 <= b.p90
    assert 300000 < fc.total["p50"] < 600000


def test_forecast_without_history():
    fc = forecast([], NOW)
    assert fc.method == "no_history"
    assert fc.overdraft_prob(1000, 0) == 0.0


def test_overdraft_probability_rises_as_balance_falls():
    fc = forecast(history(), NOW)
    assert fc.overdraft_prob(5000000, 0) < fc.overdraft_prob(300000, 0) <= fc.overdraft_prob(100000, 0)
    assert fc.overdraft_prob(100, 1000) == 1.0


def test_round_up_math():
    assert roundup.round_up(14730, 1000) == 270
    assert roundup.round_up(15000, 1000) == 0
    assert roundup.round_up(14730, 0) == 0


def test_adaptive_bigger_with_more_headroom():
    fc = forecast(history(), NOW)
    rich = roundup.adaptive(14730, fc, 5000000, LIMITS, 0, 0)
    tight = roundup.adaptive(14730, fc, 800000, LIMITS, 0, 0)
    assert rich.unit > tight.unit
    assert rich.amount >= tight.amount


def test_adaptive_skips_without_headroom():
    fc = forecast(history(), NOW)
    r = roundup.adaptive(14730, fc, 250000, LIMITS, 0, 0)
    assert r.amount == 0


def test_adaptive_respects_caps():
    fc = forecast(history(), NOW)
    r = roundup.adaptive(14730, fc, 5000000, LIMITS, 49900, 0)
    assert r.amount <= 100


def goals():
    return [
        {"id": "a", "target": 100000, "saved": 0, "priority": 1, "deadline": NOW + timedelta(days=30)},
        {"id": "b", "target": 100000, "saved": 0, "priority": 3, "deadline": NOW + timedelta(days=30)},
        {"id": "done", "target": 100, "saved": 100, "priority": 1, "deadline": NOW + timedelta(days=30)},
    ]


def test_allocator_weights_priority_and_skips_finished():
    w = allocator.weights(goals(), NOW)
    assert "done" not in w
    assert w["a"] > w["b"]
    assert abs(sum(w.values()) - 1) < 1e-9


def test_allocator_split_is_exact():
    s = allocator.split(1001, goals(), NOW)
    assert sum(s.values()) == 1001
    assert s["a"] > s["b"]


def test_allocator_urgency_beats_priority_when_deadline_close():
    g = goals()
    g[1]["deadline"] = NOW + timedelta(days=2)
    w = allocator.weights(g, NOW)
    assert w["b"] > w["a"]


def test_pick_goal_spreads_over_time():
    g = goals()
    picks = []
    for _ in range(20):
        gid = allocator.pick_goal(100, g, NOW)
        picks.append(gid)
        next(x for x in g if x["id"] == gid)["saved"] += 100
    assert picks.count("a") > picks.count("b") > 0


def test_roundup_never_exceeds_payment():
    fc = forecast(history(), NOW)
    for paise in (1000, 1050, 2500, 4999, 9900, 14730):
        r = roundup.adaptive(paise, fc, 5000000, LIMITS, 0, 0)
        assert r.amount <= paise, (paise, r)
