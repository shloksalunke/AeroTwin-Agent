"""
db.py — Async database layer for AeroTwin MCP backend.
Handles PostgreSQL (asyncpg + pgvector) and DuckDB (parquet analytics).
"""

import os
import asyncio
import logging
from typing import Any, Dict, List, Optional

import asyncpg
import duckdb
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
DATABASE_URL: str = os.getenv(
    "DATABASE_URL", "postgresql://postgres:password@localhost:5432/aerotwin"
)
PARQUET_PATH: str = os.path.join(
    os.path.dirname(__file__), "..", "data", "flights_history.parquet"
)

# ---------------------------------------------------------------------------
# PostgreSQL connection pool (module-level singleton)
# ---------------------------------------------------------------------------
_pool: Optional[asyncpg.Pool] = None


async def get_pool() -> asyncpg.Pool:
    """Return (and lazily create) the shared asyncpg connection pool."""
    global _pool
    if _pool is None:
        _pool = await asyncpg.create_pool(
            dsn=DATABASE_URL,
            min_size=2,
            max_size=10,
            command_timeout=30,
        )
        logger.info("PostgreSQL connection pool created.")
    return _pool


async def close_pool() -> None:
    """Gracefully close the connection pool on shutdown."""
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
        logger.info("PostgreSQL connection pool closed.")


# ---------------------------------------------------------------------------
# PostgreSQL helper functions
# ---------------------------------------------------------------------------

async def execute_query(sql: str, *args: Any) -> str:
    """
    Execute a write (DDL/DML) query and return its status string.
    For read-only use cases prefer fetch_all / fetch_one.
    """
    pool = await get_pool()
    async with pool.acquire() as conn:
        result = await conn.execute(sql, *args)
    return result


async def fetch_all(sql: str, *args: Any) -> List[Dict[str, Any]]:
    """
    Execute a SELECT and return all rows as a list of plain dicts.
    """
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)
    return [dict(row) for row in rows]


async def fetch_one(sql: str, *args: Any) -> Optional[Dict[str, Any]]:
    """
    Execute a SELECT and return the first row as a plain dict, or None.
    """
    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(sql, *args)
    return dict(row) if row else None


# ---------------------------------------------------------------------------
# pgvector helpers
# ---------------------------------------------------------------------------

async def upsert_aviation_doc(
    doc_id: str,
    content: str,
    embedding: List[float],
    metadata: Optional[Dict] = None,
) -> None:
    """Insert or update a document in the aviation_docs RAG table."""
    meta = metadata or {}
    doc_type = meta.get("doc_type", "NOTAM")
    title = meta.get("title", doc_id)
    source = meta.get("source", "ETL")
    sql = """
        INSERT INTO aviation_docs (doc_type, title, content, source, embedding)
        VALUES ($1, $2, $3, $4, $5::vector)
        ON CONFLICT DO NOTHING;
    """
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(sql, doc_type, title, content, source, str(embedding))


async def similarity_search(
    embedding: List[float],
    top_k: int = 5,
    threshold: float = 0.35,
) -> List[Dict[str, Any]]:
    """
    Return the top-k aviation_docs most similar to the query embedding.
    Uses pgvector cosine distance (<=>).
    """
    sql = """
        SELECT id,
               doc_type,
               title,
               content,
               source,
               1 - (embedding <=> $1::vector) AS similarity
        FROM   aviation_docs
        WHERE  embedding IS NOT NULL
          AND  1 - (embedding <=> $1::vector) >= $2
        ORDER  BY embedding <=> $1::vector
        LIMIT  $3;
    """
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, str(embedding), threshold, top_k)
    return [dict(row) for row in rows]


async def keyword_search_docs(
    query: str,
    top_k: int = 4,
) -> List[Dict[str, Any]]:
    """Lightweight keyword fallback over aviation_docs when vector embeddings are unavailable."""
    words = [w.strip(".,?!:;()[]\"'") for w in query.split() if len(w.strip(".,?!:;()[]\"'")) >= 3]
    if not words:
        return []
    patterns = [f"%{w}%" for w in words[:6]]
    sql = """
        SELECT id, doc_type, title, content, source, 0.5 AS similarity
        FROM   aviation_docs
        WHERE  content ILIKE ANY($1::text[])
            OR title   ILIKE ANY($1::text[])
        ORDER  BY id DESC
        LIMIT  $2;
    """
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, patterns, top_k)
    return [dict(row) for row in rows]


# ---------------------------------------------------------------------------
# Audit-log helper
# ---------------------------------------------------------------------------

async def log_agent_audit(
    user_query: str,
    provider: str,
    response_summary: str,
    tool_calls_json: str,
) -> None:
    """Write a row to agent_audit_logs (best-effort; swallows errors)."""
    try:
        sql = """
            INSERT INTO agent_audit_logs
                (user_query, provider, final_response, tools_called)
            VALUES ($1, $2, $3, $4::jsonb);
        """
        await execute_query(sql, user_query, provider, response_summary, tool_calls_json)
    except Exception as exc:
        logger.warning("audit log failed: %s", exc)


# ---------------------------------------------------------------------------
# DuckDB (parquet analytics)
# ---------------------------------------------------------------------------

def get_duckdb_conn() -> duckdb.DuckDBPyConnection:
    """
    Return an in-process DuckDB connection with the flights history parquet
    registered as a view called ``flights_history``.
    """
    conn = duckdb.connect(database=":memory:")
    parquet_abs = os.path.abspath(PARQUET_PATH)
    if os.path.exists(parquet_abs):
        conn.execute(
            f"CREATE OR REPLACE VIEW flights_history AS "
            f"SELECT * FROM read_parquet('{parquet_abs}');"
        )
        logger.debug("DuckDB view 'flights_history' registered from %s", parquet_abs)
    else:
        logger.warning(
            "Parquet file not found at %s — flights_history view not available.",
            parquet_abs,
        )
    return conn


def duckdb_fetch_all(sql: str) -> List[Dict[str, Any]]:
    """Execute a DuckDB SQL query and return rows as a list of dicts."""
    conn = get_duckdb_conn()
    rel = conn.execute(sql)
    columns = [desc[0] for desc in rel.description]
    rows = rel.fetchall()
    conn.close()
    return [dict(zip(columns, row)) for row in rows]
