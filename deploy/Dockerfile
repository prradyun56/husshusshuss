# One container for hosting: the Go backend and the Python agent together.
# Only the token-protected listener ($PORT) is reachable from outside; the
# no-auth listener and the agent stay on localhost inside the container.
# Build from the repo root: docker build -f deploy/Dockerfile .

FROM golang:1.25-alpine AS backend
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ .
RUN go test ./... && CGO_ENABLED=0 go build -o /out/server ./cmd/server

FROM python:3.12-slim
WORKDIR /app
COPY agent/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY agent/ ./agent/
COPY --from=backend /out/server /app/server
COPY deploy/start.sh /app/start.sh
RUN chmod +x /app/start.sh && useradd -m app
USER app
ENV ADDR=127.0.0.1:8080 \
    AGENT_URL=http://127.0.0.1:8000 \
    SEED=false \
    PORT=10000
EXPOSE 10000
CMD ["/app/start.sh"]
