"""Document reranking over fused retrieval results."""

from __future__ import annotations

import time
from contextvars import ContextVar, Token

from app.providers.base import RerankProvider
from app.schemas.retrieval import RetrievedChunk

# Per-request accumulator so latency.rerank_ms is populated for both
# single-hop and Self-RAG multi-hop retrieval paths without racing requests.
_RERANK_TIMING: ContextVar[dict[str, float] | None] = ContextVar(
    "rerank_timing", default=None
)


def begin_rerank_timing() -> Token:
    """Start collecting rerank latency for the current async request context."""
    return _RERANK_TIMING.set({"ms": 0.0})


def end_rerank_timing(token: Token) -> float:
    """Stop collecting and return accumulated rerank latency in milliseconds."""
    timing = _RERANK_TIMING.get()
    _RERANK_TIMING.reset(token)
    return timing["ms"] if timing else 0.0


class DocumentReranker:
    def __init__(self, provider: RerankProvider) -> None:
        self._provider = provider

    async def rerank(
        self,
        query: str,
        chunks: list[RetrievedChunk],
        *,
        top_n: int,
    ) -> list[RetrievedChunk]:
        if not chunks:
            return []
        started = time.perf_counter()
        try:
            documents = [chunk.content for chunk in chunks]
            ranked = await self._provider.rerank(query, documents, top_n=min(top_n, len(chunks)))
            results: list[RetrievedChunk] = []
            for new_rank, (original_index, score) in enumerate(ranked, start=1):
                chunk = chunks[original_index].model_copy(deep=True)
                chunk.score = score
                chunk.rank = new_rank
                chunk.source = "rerank"
                results.append(chunk)
            return results
        finally:
            timing = _RERANK_TIMING.get()
            if timing is not None:
                timing["ms"] += (time.perf_counter() - started) * 1000
