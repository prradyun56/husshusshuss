# Handoff: add Razorpay test mode to BuckMe

Paste everything below into your AI assistant (Claude Code or similar), opened in a fresh clone of this repo.

---

You're joining **BuckMe**, a round-up savings agent. When a bank SMS shows a payment, an AI agent proposes saving the spare change into a goal. A Go policy engine checks the proposal against guardrails, and the user approves it in the app.

**All money is sandbox only. Never use live keys and never move real money.**

Your task is to add **Razorpay test mode**, so that "set aside" and "withdraw" also create real-looking test transactions in Razorpay. Before you change anything, read the code named below.

## Repo layout and how to run it
- Work on branch **`dev-prradyun`**. Commit small, push often, and don't merge into `main`. This repo is **public**: never commit keys, real account numbers, UPI IDs or SMS text. Use fake values in tests.
- `backend/` is Go (chi + Postgres).
  - Run it with `scripts/run-backend.ps1`, which loads `.env`.
  - It has two listeners: `:8080` is local with no auth, and `:8081` (`PUBLIC_ADDR`) needs `Authorization: Bearer $API_TOKEN`.
  - Postgres runs from `docker compose up -d postgres`, at `127.0.0.1:5433`. The database, user and password are all `buckme`.
- `agent/` is Python FastAPI (package `buckme`) on `:8000`. It parses SMS and computes round-ups.
- `mobile/` is the Expo SDK 58 Android app (expo-router, screens in `src/app`, shared code in `src/lib`). It includes a local Kotlin module `modules/sms-forwarder` that forwards bank SMS to the backend.
- `web/` is a Next.js dashboard.
- Copy `.env.example` to `.env`. `.env` is gitignored.

## How money works now (keep these rules)
- **Bank balance** mirrors the user's real bank balance. It changes only through SMS or a manual "Correct balance" (`POST /api/users/{uid}/balance`).
- **Set aside:** approving a saving does *not* lower the bank balance. It raises `goal.saved`.
  - **Free to spend** = bank balance − sum of saved (`model.SetAside` / `model.FreeBalance` in `backend/internal/model/model.go`).
  - The policy engine (`backend/internal/policy`) runs on the free balance. Its rules are: amount_positive, goal_valid, destination_allowlisted, per_txn_cap, daily_cap, monthly_cap, min_balance_floor, overdraft_forecast.
- **Saving path:** `backend/internal/engine/engine.go` (propose/Approve), then `Store.ExecuteTransfer`. The idempotency key is `"txn:"+TxnID`, and `Kind = "save"`.
- **Withdraw path:** `POST /api/users/{uid}/goals/{gid}/withdraw` with `{amount, request_id}`, handled by `withdraw` in `backend/internal/api/api.go`, then `Store.Withdraw`.
  - The idempotency key is `"withdraw:"+uid+":"+request_id`, and `Kind = "withdraw"`.
  - The goal's lock is enforced: `flexible`, `until_deadline` or `until_target`, via `Goal.Unlocked`.
- Both stores (`backend/internal/store/memory.go` and `postgres.go`) write double-entry `ledger_entries`.
- Every decision is written to an append-only, **hash-chained audit log**. `GET /api/audit/verify` must keep returning `ok:true`.
- Withdrawals don't count toward the daily or monthly saving caps (`SavedBetween` filters on `kind = 'save'`).

## What to build
1. **Pick the Razorpay product.**
   - **RazorpayX Payouts in test mode** is preferred: test balance, contacts, fund accounts and payouts.
   - The docs don't say whether RazorpayX test mode needs KYC or activation. If it does, fall back to **Razorpay Payments test mode** (Orders API), which works right after sign-up.
   - Ask your human which one worked in the dashboard.
2. **Config.** Read `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` from env, plus `RAZORPAY_ACCOUNT_NUMBER` if you use RazorpayX.
   - **Refuse to start if the key doesn't begin with `rzp_test_`.**
   - If the keys are missing, Razorpay is simply off and everything works as it does today.
   - Add the names (with no values) to `.env.example`. Your human types the real values into `.env`; never ask them to paste secrets into chat.
3. **Provider interface.** Add a small Go interface in a new package, e.g. `backend/internal/payout`: `Send(ctx, transfer) (providerRef, status, error)`.
   - Provide a no-op implementation and a Razorpay one. Use plain `net/http` with basic auth; no SDK is needed.
   - Pass BuckMe's idempotency key as Razorpay's `X-Payout-Idempotency` header, so retries never double-pay.
4. **Wire it in** after a successful `ExecuteTransfer` (save) and `Withdraw` (withdraw).
   - Store the provider reference and status: add nullable columns to `transfers`, using `alter table ... add column if not exists`, as in `postgres.go`.
   - Write a `payout` audit entry with the outcome.
   - If Razorpay fails, BuckMe's own ledger stays correct: mark the transfer as provider-failed and keep going. Never roll back the ledger silently.
5. **Status updates.** Test payouts sit at `processing` until moved by hand in the Razorpay dashboard. Add either a refresh endpoint or a webhook (`payout.processed` / `payout.reversed`), and verify the webhook signature.
6. **Show it in the app.** Show the Razorpay reference and status on the Activity tab (`mobile/src/app/(tabs)/activity.tsx`) and in the dashboard JSON.
7. **Tests.**
   - Use a fake HTTP server (`httptest`) for the Razorpay client: a successful payout, a retry with the same idempotency key, a refusal of non-test keys, and a failure that leaves the ledger intact.
   - Run `go vet ./...` and `go test ./...`.
   - Run `npx tsc --noEmit` and `npx expo lint` in `mobile/`.

## Gotchas
- On Windows, write regexes and escape sequences with your editor or file tools, not shell heredocs, which mangle `\b` and `\n`.
- After changing the backend, restart it. The phone app reaches it through an ngrok tunnel to `:8081`.
- Mobile JS changes reach the installed APK only after a new EAS build (`eas build -p android --profile preview`). Expo Go picks them up live.
- Amounts are integers in **paise** everywhere, and Razorpay also uses paise. Never use floats.
