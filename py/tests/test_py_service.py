import json
from pathlib import Path
from fastapi.testclient import TestClient

from app.main import app
from app.pipeline import compute_embedding

client = TestClient(app)


def test_health_and_providers():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    pr = client.get("/providers/health")
    assert pr.status_code == 200
    ids = {p["id"] for p in pr.json()["providers"]}
    assert {"mock-primary", "mock-fallback", "openai"} <= ids


def test_extract_chunk_and_repeatable_reindex():
    sample = Path(__file__).resolve().parents[1] / "sample_io.json"
    data = json.loads(sample.read_text(encoding="utf-8"))
    payload = data["document_input"]

    r1 = client.post("/documents/extract-and-chunk", json=payload)
    r2 = client.post("/documents/extract-and-chunk", json=payload)
    assert r1.status_code == 200
    assert r2.status_code == 200
    b1, b2 = r1.json(), r2.json()
    assert b1["content_sha256"] == b2["content_sha256"]
    assert b1["chunk_count"] >= 2
    assert b1["chunks"][0]["chunk_sha256"] == b2["chunks"][0]["chunk_sha256"]
    assert len(b1["chunks"][0]["embedding"]) == 64


def test_invalid_document_type_rejected():
    r = client.post(
        "/documents/extract-and-chunk",
        json={"filename": "payload.exe", "mime_type": "application/octet-stream", "raw_content": "MZ"},
    )
    assert r.status_code == 400


def test_retrieval_ranking():
    c1 = "Standard hardware orders qualify for full replacement within 30 days."
    c2 = "Office catering requests must be submitted on Fridays."
    r = client.post(
        "/retrieval/search",
        json={
            "query": "hardware replacement days",
            "top_k": 2,
            "candidates": [
                {"id": "1", "document_id": "d1", "document_title": "Policy", "content": c1, "embedding": compute_embedding(c1)},
                {"id": "2", "document_id": "d2", "document_title": "Lunch", "content": c2, "embedding": compute_embedding(c2)},
            ],
        },
    )
    assert r.status_code == 200
    matches = r.json()["matches"]
    assert matches[0]["id"] == "1"
    assert matches[0]["score"] > matches[1]["score"]


def test_gateway_fallback_on_provider_outage():
    r = client.post(
        "/gateway/generate",
        json={
            "provider": "mock-primary",
            "fallback_provider": "mock-fallback",
            "user_prompt": "What is the warranty window?",
            "context": "Standard hardware orders qualify for 30 days replacement.",
            "simulate_outage": True,
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["fallback_triggered"] is True
    assert body["provider_used"] == "mock-fallback"
    assert body["total_tokens"] > 0


def test_gateway_streaming():
    with client.stream(
        "POST",
        "/gateway/stream",
        json={
            "provider": "mock-primary",
            "user_prompt": "Summarize return policy",
            "context": "30 day replacement policy applies.",
        },
    ) as resp:
        assert resp.status_code == 200
        text = "".join(resp.iter_text())
        assert '"type": "delta"' in text
        assert '"type": "done"' in text
