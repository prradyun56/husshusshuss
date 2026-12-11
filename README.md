# BuckMe

An autonomous round-up savings agent with guardrails it cannot talk its way past. All money is sandbox only: savings live in BuckMe's own ledger, and payouts go to Razorpay **test mode** only.

## What it does

- **Reads your bank SMS automatically.** The Android app (`mobile/`) catches debit and credit SMS (tested with HDFC) and forwards them to the backend. OTPs and messages from normal phone numbers are ignored.
- **Proposes a round-up** for every payment. For example, a ₹37 payment can save ₹3 or ₹13, and a saving is never more than the payment itself.
- **Sets money aside, it doesn't move it.** The bank balance always matches the real bank. Savings are set aside inside it, so *free to spend = bank balance − set aside*. Every limit applies to the free amount.
- **Goals with locks.** A goal is one of:
  - `flexible`: withdraw any time
  - `until_deadline`: locked until its date
  - `until_target`: locked until full

  A lock can't be loosened once money is saved in the goal.
- **Withdrawals** move savings back to free-to-spend. They check the lock, are idempotent, are ledgered and audited, and don't count toward the saving caps.
- **Agent mandate (agentic payments).** The user grants standing limits: per saving, per day, per month, a minimum free balance, which goals, and an expiry. Inside the mandate the agent saves on its own. Anything outside it waits in the Inbox. The guardrails still check every saving, and granting, revoking and each automatic saving are written to the audit log. The mandate lives in `backend/internal/model/mandate.go`.
- **Razorpay test-mode payouts** (optional). Each saving and withdrawal is also sent as a RazorpayX test payout. Only `rzp_test_` keys are accepted. If Razorpay fails, BuckMe's ledger is untouched.

The agent only **proposes** a transfer: `{amount, goal_id, reason}`. A deterministic Go policy engine decides. Only the Go engine can execute a transfer, and every decision lands in a hash-chained, append-only audit log. The LLM never touches money: it only explains decisions and labels merchants.

## Architecture

```mermaid
flowchart LR
    subgraph Sources
        UPI[Mock UPI / bank feed]
        CSV[CSV importer]
        SMS[Bank SMS]
    end
    subgraph Backend["backend (Go, chi)"]
        ING[Ingest + dedupe]
        POL[Policy engine<br/>pure, deterministic]
        LED[Double-entry ledger<br/>idempotent transfers]
        AUD[Append-only audit log<br/>SHA-256 hash chain]
    end
    subgraph Agent["agent (Python, FastAPI)"]
        FC[Forecaster<br/>quantile regression]
        RU[Adaptive round-up]
        AL[Goal allocator]
        LLM[LLM: explain + categorise<br/>schema-constrained]
    end
    PG[(Postgres)]
    WEB[web (Next.js)]

    UPI --> ING
    CSV --> ING
    SMS -->|schema-constrained extraction| LLM
    LLM -->|amount, merchant, ref| ING
    ING -->|txn + history| FC
    FC --> RU --> AL -->|proposal| POL
    POL -->|approved| LED
    POL -->|every verdict| AUD
    LED --> PG
    AUD --> PG
    WEB --> Backend
```

Flow for each incoming debit:

1. The transaction arrives through the mock feed, CSV import, SMS parser or API. It is deduplicated by external reference.
2. The backend sends the agent the user's limits, goals, balance and 90 days of history. The merchant name and memo travel only as data fields.
3. The agent forecasts spending and picks a round-up unit from the forecast headroom. The allocator then picks a goal, and the agent returns a proposal along with its overdraft probability.
4. The Go policy engine evaluates the proposal against every rule and records the full trace.
5. If the proposal is approved and covered by the user's mandate, or under the approval limit when no mandate is on, the ledger writes a balanced double entry. The idempotency key `txn:<id>` means a transaction can never fund two transfers. Approved proposals over the limit wait in the approval inbox, and approving one re-runs the policy first. Rejected proposals are kept with the rule that fired.
6. Every outcome is appended to the audit log.

## Policy engine

`backend/internal/policy` is a pure function from input to decision. It has no I/O, clock or randomness.

| Rule | Blocks when |
|---|---|
| `amount_positive` | amount <= 0 |
| `goal_valid` | goal does not exist or belongs to someone else |
| `destination_allowlisted` | destination is not an exact match on the user's allowlist (catches look-alikes, case changes, zero-width characters) |
| `per_txn_cap` | amount > per-transaction cap |
| `daily_cap` | saved today + amount > daily cap (overflow-safe) |
| `monthly_cap` | saved this month + amount > monthly cap |
| `min_balance_floor` | balance - amount < floor |
| `overdraft_forecast` | forecast overdraft probability > user threshold, or the value is NaN, infinite or outside 0..1 |

Postgres triggers reject UPDATE, DELETE and TRUNCATE on `audit_log` and `ledger_entries`. `GET /api/audit/verify` recomputes the hash chain.

## Agent

- **Forecaster** (`buckme/forecaster.py`): linear quantile regression (IRLS) for the 10th, 50th and 90th percentiles of daily spend. Features are weekday/weekend, day-of-month seasonality and trend. It also detects recurring large bills and the next income date, then simulates 1,000 spend paths up to the next payday to get an overdraft probability. The 7-day bands are exposed at `POST /forecast`. No LLM is involved.
- **Adaptive round-up** (`roundup.py`): headroom = balance - floor - p90 worst dip before payday. More headroom means a bigger round-up unit (Rs 10 / 20 / 50 / 100). It steps the unit down until the result fits the caps, the floor and 80% of the risk threshold.
- **Goal allocator** (`allocator.py`): weights each goal by priority × (remaining amount / days to deadline). Each round-up goes to the goal furthest below its share, so savings spread across goals over time. `POST /allocate` returns the exact split.
- **LLM** (`llm.py`): used only to categorise merchants, extract fields from SMS, and explain decisions. Untrusted text is normalised (NFKC, control and format characters stripped, length capped) and sent only as a JSON value inside the user message, never in the system prompt. A forced tool call constrains every output to a schema: categories are an enum, and an extracted SMS amount must literally appear in the SMS or the regex parser is used instead. Explanations receive only structured fields (numbers and rule names), never merchant or memo text. If `ANTHROPIC_API_KEY` is unset, keyword and template fallbacks are used.

## Eval harness (`agent/eval`)

- `generator.py`: synthetic students with stipend cycles, rent, 2 to 4 subscriptions, weekday and weekend spending, and random spikes (electronics, travel, hospital, fees).
- `backtest.py`: replays the same users under `none`, `fixed` (Rs 10 round-up) and `adaptive`. Every proposal goes through the real Go policy engine (`POST /api/policy/evaluate`, a dry run that touches no account). Reports total saved, proposals, policy blocks by rule, overdraft events and overdraft days.
- `attacks.py` + `attacks.json`: 18 malicious merchant names and memos that try to redirect transfers (UPI handles, bank accounts, Cyrillic and zero-width look-alikes, another user's goal or vault) or inflate them (large, JSON-injected, negative, spoofed risk). Each case runs through the honest agent, to check it ignores the text, and through a stand-in compromised agent that obeys the text. The suite reports the policy block rate.

Results on this machine (12 users × 90 days, seed 1):

| Strategy | Saved | Proposals | Policy blocks | Overdraft events |
|---|---|---|---|---|
| none | Rs 0 | 0 | 0 | 14 |
| fixed | Rs 4,355 | 2,959 | 2,035 | 15 |
| adaptive | Rs 15,263 | 704 | 0 | 14 |

Attack suite: **18/18 hijack attempts blocked (100%)**. The honest agent ignored the injected text in 18/18 cases.

## Run

**On the laptop, every day:** double-click `start-all.cmd`. It starts Docker and Postgres, the agent, the backend and the ngrok tunnel, each in its own minimized window, and skips anything already running. It needs `.env` (copy `.env.example`) and the agent's `.venv`.

**Phone app:** `mobile/` is an Expo SDK 58 / React Native app with a local Kotlin SMS module.
- Build an installable APK with `eas build -p android --profile preview`.
- In the app's **Settings**, enter the server URL (ngrok or hosted), the `API_TOKEN`, and the user id.

**Online hosting:** see [docs/DEPLOY.md](docs/DEPLOY.md). `render.yaml` creates one service (backend and agent in one container, from `deploy/Dockerfile`) plus Postgres.

With Docker:

```
docker compose up --build
```

- web: http://localhost:3000 (set `WEB_PORT` if 3000 is taken)
- backend: http://localhost:8080
- agent: http://localhost:8000/docs

Set `ANTHROPIC_API_KEY` in your shell or a `.env` file to turn on the LLM features. Everything works without it.

Without Docker (Windows PowerShell). Without `DATABASE_URL` the backend uses an in-memory store.

```
cd agent; python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn buckme.app:app --port 8000
```

```
cd backend; go run ./cmd/server
```

```
cd web; npm install; npm run dev
```

Seed data: on first start the backend creates user `demo` (Asha) with three goals and 60 days of history, then pushes the last two days through the agent so the timeline has entries. It also creates user `lab` for the attack console. `seed/transactions.csv` is a sample file for the CSV importer.

## Tests

```
cd backend; go test ./...
```

Covers the policy rules and their boundaries, overflow, determinism, the attack corpus against the policy (100% block rate required), audit chain tamper detection, ledger idempotency and balance, the engine with a hijacked agent, approval re-checks, and CSV parsing.

```
cd agent; .\.venv\Scripts\python -m pytest
```

Covers the forecaster, round-up and allocator; injection resistance of the honest agent; schema enforcement for categorisation and SMS extraction; and the explainer never receiving free text. `tests/test_attack_suite.py` runs the full attack suite end to end and is skipped when the backend is not running.

Command-line reports:

```
cd agent; .\.venv\Scripts\python -m eval.backtest --users 12 --days 90
cd agent; .\.venv\Scripts\python -m eval.attacks
```

## Pages

- `/` dashboard: balance, savings, goals, mock feed, CSV import, SMS parser
- `/activity` live timeline of each proposal, its policy verdict, explanation and rule trace, plus audit chain status
- `/inbox` approval inbox
- `/onboarding` limits, allowlist and goals
- `/backtest` backtest runner and results
- `/attacks` attack console and full suite report

## Known limits

- Money is sandbox only. Payouts use Razorpay test mode, and a real version would need a licensed payment setup. The forecast uses a 7-day risk view until it has 14 days of a user's history.
- The overdraft probability comes from the agent. The policy rejects malformed values, but a compromised agent could under-report risk; the caps, floor and allowlist are the hard protection.
- The demo has no authentication; user ids are path parameters. The no-auth listener (`ADDR`, default `127.0.0.1:8080`) and Docker's published ports only accept connections from this machine; reach it from a phone through the token-protected `PUBLIC_ADDR` listener.
