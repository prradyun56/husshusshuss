#!/bin/sh
# Starts the agent (private, localhost only) and the backend. If either stops, the container stops,
# so the host restarts it.
set -e
: "${API_TOKEN:?API_TOKEN must be set (at least 16 characters)}"
: "${DATABASE_URL:?DATABASE_URL must be set}"
export PUBLIC_ADDR=":${PORT:-10000}"

cd /app/agent
python -m uvicorn buckme.app:app --host 127.0.0.1 --port 8000 &
AGENT=$!

i=0
until python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/docs')" 2>/dev/null; do
  i=$((i + 1))
  [ "$i" -gt 60 ] && echo "agent did not start" && exit 1
  sleep 1
done

/app/server &
SERVER=$!

while kill -0 "$AGENT" 2>/dev/null && kill -0 "$SERVER" 2>/dev/null; do
  sleep 5
done
echo "a process stopped; exiting so the host restarts the service"
exit 1
