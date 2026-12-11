# Put BuckMe online (Render)

Right now BuckMe runs on the laptop, and the phone reaches it through ngrok. If the laptop sleeps, the phone loses BuckMe. Hosting it online keeps it running all the time.

The repo is ready for [Render](https://render.com):
- `render.yaml` describes one web service and one Postgres database.
- `deploy/Dockerfile` builds a single container that holds both the Go backend and the Python agent.
- Only the token-protected door is exposed to the internet. The no-password listener and the agent stay inside the container.

## What you do (about 10 minutes)

1. **Sign up** at render.com, using "Sign in with GitHub" for the account that owns this repo.
2. In the dashboard: **New → Blueprint**. Pick this repo and the branch `main`. Render reads `render.yaml` and shows two things to create: `buckme` (web service) and `buckme-db` (database).
3. Render asks for the values marked secret:
   - `ANTHROPIC_API_KEY`: the same one as in your laptop's `.env`, or leave it empty. Without it, BuckMe uses its built-in rules instead of the AI for parsing and explanations.
   - the `RAZORPAY_*` values: leave them empty to keep payouts off, or paste the RazorpayX **test** values.
   - `API_TOKEN` is generated for you.
4. Click **Apply**. The first build takes about 5–10 minutes.
5. When it's live, copy two things from the `buckme` service page:
   - the URL, like `https://buckme-xxxx.onrender.com`
   - the **Environment → API_TOKEN** value
6. **On the phone**, in BuckMe go to **Settings**:
   - put in the new URL and token
   - set the user id to `me`
   - tap **Test and save**
7. The hosted database starts empty. Open **Set up my account** in the app, enter your balance and limits again, and recreate your goals.

## Things to know about the free plan
- **It sleeps after 15 minutes without traffic.** The first request after that takes about 30–60 seconds while it wakes. SMS that arrive meanwhile wait on the phone and are sent automatically. Paid plans don't sleep.
- **The free Postgres database expires after 30 days.** Upgrade it, or recreate it, before then.
- Each push to `main` redeploys automatically. Work on your own branch and merge into `main` when it is ready to go live.

## Moving your laptop data instead of starting fresh (optional)
Copy the **External Database URL** from the `buckme-db` page, then on the laptop run:

```powershell
docker compose exec -T postgres pg_dump -U buckme --no-owner --no-privileges buckme > buckme.sql
```

Then load it into Render. Put the External Database URL in place of `<external-url>`:

```powershell
Get-Content buckme.sql | docker run -i --rm postgres:16-alpine psql "<external-url>"
```

Do this **before** the service's first start, or right after creating the database. Delete `buckme.sql` afterwards: it contains your transactions.
