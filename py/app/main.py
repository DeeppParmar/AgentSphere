import os
from typing import Any

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .gateway import generate_with_policy, stream_generation_events
from .pipeline import chunk_text, compute_embedding, cosine_similarity, validate_and_extract_text

app = FastAPI(
    title="AgentSphere Python Document & Model Gateway",
    version="1.0.0",
    description="Stateless Python 3 FastAPI service for document extraction, deterministic embeddings, vector search, and model provider gateway.",
)


class DocumentChunkRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=3, max_length=120)
    raw_content: str = Field(min_length=1)
    chunk_size: int = Field(default=400, ge=100, le=4000)
    chunk_overlap: int = Field(default=60, ge=0, le=1000)
    metadata: dict[str, Any] = Field(default_factory=dict)


class ChunkCandidate(BaseModel):
    id: str
    document_id: str
    document_title: str | None = None
    content: str
    embedding: list[float]


class RetrievalRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    top_k: int = Field(default=4, ge=1, le=20)
    candidates: list[ChunkCandidate] = Field(default_factory=list)


class ModelGenerateRequest(BaseModel):
    provider: str = Field(default="mock-primary")
    model: str = Field(default="gpt-4o-mini")
    system_prompt: str = Field(default="You are a helpful AgentSphere assistant.")
    user_prompt: str = Field(min_length=1, max_length=8000)
    context: str = Field(default="")
    available_tools: list[str] = Field(default_factory=list)
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    timeout_seconds: float = Field(default=4.0, ge=0.2, le=30.0)
    max_retries: int = Field(default=1, ge=0, le=3)
    fallback_provider: str = Field(default="mock-fallback")
    simulate_outage: bool = Field(default=False)
    api_key: str | None = None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "agentsphere-py"}


@app.get("/ready")
def ready() -> dict[str, str]:
    return {"status": "ready"}


@app.get("/providers/health")
def providers_health() -> dict[str, Any]:
    openai_configured = bool(os.getenv("OPENAI_API_KEY"))
    return {
        "providers": [
            {"id": "mock-primary", "status": "healthy", "mode": "deterministic-sandbox"},
            {"id": "mock-fallback", "status": "healthy", "mode": "deterministic-fallback"},
            {
                "id": "openai",
                "status": "configured" if openai_configured else "standby",
                "mode": "external-rest" if openai_configured else "requires-api-key",
            },
        ]
    }


@app.post("/documents/extract-and-chunk")
def extract_and_chunk(req: DocumentChunkRequest) -> dict[str, Any]:
    extracted, content_sha256 = validate_and_extract_text(req.filename, req.mime_type, req.raw_content)
    chunks = chunk_text(extracted, req.chunk_size, req.chunk_overlap, req.metadata)
    return {
        "filename": req.filename,
        "mime_type": req.mime_type,
        "content_sha256": content_sha256,
        "extracted_chars": len(extracted),
        "chunk_count": len(chunks),
        "chunks": chunks,
    }


@app.post("/retrieval/search")
def retrieval_search(req: RetrievalRequest) -> dict[str, Any]:
    query_vec = compute_embedding(req.query)
    query_terms = set(req.query.lower().split())
    scored: list[dict[str, Any]] = []

    for c in req.candidates:
        vec_score = cosine_similarity(query_vec, c.embedding)
        content_terms = set(c.content.lower().split())
        overlap = len(query_terms & content_terms) / max(1, len(query_terms))
        hybrid_score = round((0.65 * max(0.0, vec_score)) + (0.35 * overlap), 4)
        scored.append(
            {
                "id": c.id,
                "document_id": c.document_id,
                "document_title": c.document_title,
                "content": c.content,
                "score": hybrid_score,
            }
        )

    scored.sort(key=lambda item: item["score"], reverse=True)
    return {"query": req.query, "matches": scored[: req.top_k]}


@app.post("/gateway/generate")
async def gateway_generate(req: ModelGenerateRequest) -> dict[str, Any]:
    return await generate_with_policy(
        provider=req.provider,
        model=req.model,
        system_prompt=req.system_prompt,
        user_prompt=req.user_prompt,
        context=req.context,
        available_tools=req.available_tools,
        temperature=req.temperature,
        timeout_seconds=req.timeout_seconds,
        max_retries=req.max_retries,
        fallback_provider=req.fallback_provider,
        simulate_outage=req.simulate_outage,
        api_key=req.api_key,
    )


@app.post("/gateway/stream")
async def gateway_stream(req: ModelGenerateRequest) -> StreamingResponse:
    return StreamingResponse(
        stream_generation_events(
            provider=req.provider,
            model=req.model,
            system_prompt=req.system_prompt,
            user_prompt=req.user_prompt,
            context=req.context,
            available_tools=req.available_tools,
            simulate_outage=req.simulate_outage,
        ),
        media_type="text/event-stream",
    )
