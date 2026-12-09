from __future__ import annotations

import unicodedata

MAX_LEN = 80


def clean(text: str | None, max_len: int = MAX_LEN) -> str:
    if not text:
        return ""
    text = unicodedata.normalize("NFKC", str(text))
    kept = []
    for ch in text:
        cat = unicodedata.category(ch)
        if cat.startswith("C"):
            kept.append(" ")
        else:
            kept.append(ch)
    out = " ".join("".join(kept).split())
    return out[:max_len]


def as_data(**fields: str) -> dict:
    return {k: clean(v) for k, v in fields.items()}
