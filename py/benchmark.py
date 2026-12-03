import time
from app.pipeline import chunk_text, compute_embedding, cosine_similarity


def run_benchmark() -> dict[str, float | int]:
    sample = (
        "AgentSphere ensures strict tenant isolation across document chunks, "
        "prompt versions, tool allowlists, and bounded workflow steps. "
    ) * 40

    t0 = time.perf_counter()
    chunks = chunk_text(sample, chunk_size=300, chunk_overlap=40)
    chunk_ms = (time.perf_counter() - t0) * 1000

    qvec = compute_embedding("tenant isolation bounded workflow steps")
    t1 = time.perf_counter()
    scores = [cosine_similarity(qvec, c["embedding"]) for c in chunks]
    search_ms = (time.perf_counter() - t1) * 1000

    return {
        "chunks_generated": len(chunks),
        "chunk_and_embed_ms": round(chunk_ms, 2),
        "vector_scan_ms": round(search_ms, 2),
        "top_score": max(scores) if scores else 0.0,
    }


if __name__ == "__main__":
    print(run_benchmark())
