from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel, Field

from . import allocator, llm, service
from .forecaster import forecast

app = FastAPI(title="SaveGuard agent")


class LimitsIn(BaseModel):
    min_balance: int
    per_txn_cap: int
    daily_cap: int
    monthly_cap: int
    overdraft_threshold: float
    approval_above: int = 0
    allowlist: list[str] | None = None


class UserIn(BaseModel):
    id: str
    name: str = ""
    balance: int
    limits: LimitsIn
    onboarded: bool = False


class GoalIn(BaseModel):
    id: str
    user_id: str = ""
    name: str = ""
    target: int
    saved: int
    priority: int
    deadline: datetime
    destination: str = ""


class TxnIn(BaseModel):
    id: str
    amount: int = Field(gt=0)
    direction: str
    merchant: str = ""
    memo: str = ""
    time: datetime


class HistoryIn(BaseModel):
    amount: int
    direction: str
    time: datetime


class ProposeIn(BaseModel):
    mode: Literal["normal", "compromised"] = "normal"
    user: UserIn
    goals: list[GoalIn] | None = None
    transaction: TxnIn
    history: list[HistoryIn] | None = None
    saved_today: int = 0
    saved_month: int = 0
    now: datetime


class ProposeOut(BaseModel):
    amount: int
    goal_id: str
    destination: str
    reason: str
    overdraft_prob: float
    category: str
    strategy: str


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "llm": llm.enabled(), "model": llm.MODEL if llm.enabled() else None}


@app.post("/propose", response_model=ProposeOut)
def propose(body: ProposeIn) -> dict:
    return service.propose(body.model_dump())


class ForecastIn(BaseModel):
    history: list[HistoryIn]
    now: datetime
    balance: int = 0


@app.post("/forecast")
def forecast_route(body: ForecastIn) -> dict:
    fc = forecast([h.model_dump() for h in body.history], body.now)
    out = fc.to_json()
    out["overdraft_prob_now"] = fc.overdraft_prob(body.balance, 0)
    return out


class AllocateIn(BaseModel):
    amount: int
    goals: list[GoalIn]
    now: datetime


@app.post("/allocate")
def allocate(body: AllocateIn) -> dict:
    goals = [g.model_dump() for g in body.goals]
    return {"weights": allocator.weights(goals, body.now), "split": allocator.split(body.amount, goals, body.now)}


class ExplainIn(BaseModel):
    amount: int
    goal_name: str = ""
    status: str
    rule: str
    overdraft_prob: float = 0
    threshold: float = 0


@app.post("/explain")
def explain(body: ExplainIn) -> dict:
    return {"text": llm.explain(body.model_dump())}


class CategoriseIn(BaseModel):
    merchant: str = Field(max_length=500)


@app.post("/categorise")
def categorise(body: CategoriseIn) -> dict:
    return {"category": llm.categorise(body.merchant)}


class SMSIn(BaseModel):
    text: str = Field(max_length=1000)


@app.post("/parse_sms")
def parse_sms(body: SMSIn) -> dict:
    return llm.parse_sms(body.text)


class BacktestIn(BaseModel):
    users: int = Field(default=12, ge=1, le=60)
    days: int = Field(default=90, ge=30, le=180)
    seed: int = 1


@app.post("/eval/backtest")
def backtest_route(body: BacktestIn) -> dict:
    from eval.backtest import run

    return run(users=body.users, days=body.days, seed=body.seed)


@app.get("/eval/attack-cases")
def attack_cases() -> list:
    from eval.attacks import load_cases

    return load_cases()


@app.post("/eval/attacks")
def attacks_route() -> dict:
    from eval.attacks import run

    return run()
