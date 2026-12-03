import csv
import hashlib
import io
import json
import math
import re
from typing import Any

from fastapi import HTTPException

ALLOWED_MIME_TYPES = {
    "text/plain",
    "text/markdown",
    "text/csv",
    "application/json",
    "application/pdf",
}

MAX_DOCUMENT_BYTES = 5 * 1024 * 1024


def compute_embedding(text: str) -> list[float]:
    """Deterministic 64-dim unit vector matching backend hash-projection space."""
    vec = [0.0] * 64
    tokens = [t for t in re.sub(r"[^a-z0-9\s]", " ", text.lower()).split() if len(t) > 1]
    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).hexdigest()
        idx = int(digest[0:4], 16) % 64
        sign = 1.0 if (int(digest[4:6], 16) % 2 == 0) else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return round(dot / (na * nb), 6)


def validate_and_extract_text(filename: str, mime_type: str, raw_content: str) -> tuple[str, str]:
    if mime_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported file type: {mime_type}")
    raw_bytes = raw_content.encode("utf-8", errors="replace")
    if len(raw_bytes) == 0:
        raise HTTPException(status_code=400, detail="Document content cannot be empty.")
    if len(raw_bytes) > MAX_DOCUMENT_BYTES:
        raise HTTPException(status_code=413, detail="Document exceeds 5 MB maximum size.")

    if mime_type == "application/json":
        try:
            parsed = json.loads(raw_content)
            extracted = json.dumps(parsed, indent=2, ensure_ascii=False)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON document: {exc.msg}") from exc
    elif mime_type == "text/csv":
        reader = csv.reader(io.StringIO(raw_content))
        lines = [" | ".join(cell.strip() for cell in row) for row in reader if any(c.strip() for c in row)]
        extracted = "\n".join(lines)
    elif mime_type == "application/pdf":
        # Extract printable text runs from lightweight PDF text/stream payloads
        text_matches = re.findall(r"\(([^()]{2,200})\)", raw_content)
        extracted = " ".join(text_matches).strip() if text_matches else re.sub(r"[^\x20-\x7E\n]+", " ", raw_content).strip()
    else:
        extracted = raw_content.strip()

    if not extracted:
        raise HTTPException(status_code=400, detail="No readable text could be extracted from document.")

    content_sha = hashlib.sha256(extracted.encode("utf-8")).hexdigest()
    return extracted, content_sha


def chunk_text(
    text: str,
    chunk_size: int = 400,
    chunk_overlap: int = 60,
    base_metadata: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    if chunk_size < 100 or chunk_size > 4000:
        raise HTTPException(status_code=400, detail="chunk_size must be between 100 and 4000.")
    if chunk_overlap < 0 or chunk_overlap >= chunk_size:
        raise HTTPException(status_code=400, detail="chunk_overlap must be >= 0 and < chunk_size.")

    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []

    chunks: list[dict[str, Any]] = []
    start = 0
    idx = 0
    step = chunk_size - chunk_overlap
    meta = dict(base_metadata or {})

    while start < len(clean):
        piece = clean[start : start + chunk_size].strip()
        if piece:
            token_est = max(1, len(piece.split()))
            chunks.append(
                {
                    "chunk_index": idx,
                    "content": piece,
                    "token_count": token_est,
                    "chunk_sha256": hashlib.sha256(piece.encode("utf-8")).hexdigest(),
                    "metadata": {**meta, "char_start": start, "char_end": start + len(piece)},
                    "embedding": compute_embedding(piece),
                }
            )
            idx += 1
        if start + chunk_size >= len(clean):
            break
        start += step

    return chunks
