from __future__ import annotations

import os

import httpx

BACKEND_URL = os.getenv("BACKEND_URL", "http://localhost:8080")


class PolicyClient:
    def __init__(self, base: str = BACKEND_URL):
        self.http = httpx.Client(base_url=base, timeout=10.0)

    def available(self) -> bool:
        try:
            return self.http.get("/healthz").status_code == 200
        except httpx.HTTPError:
            return False

    def evaluate(self, **fields) -> dict:
        r = self.http.post("/api/policy/evaluate", json=fields)
        r.raise_for_status()
        return r.json()

    def close(self) -> None:
        self.http.close()
