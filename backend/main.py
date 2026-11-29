"""
main.py — FastAPI application for AeroTwin MCP Backend.

Exposes:
    GET  /api/health       — Service & ETL health status
    GET  /api/flights      — Live flight telemetry from PostgreSQL
    GET  /api/weather      — Active weather hazards / SIGMETs from PostgreSQL
    POST /api/etl/trigger  — Manually trigger OpenSky + NOAA ETL cycle
    POST /api/chat         — SSE-streaming Agentic AI endpoint (Gemini -> Groq -> Mistral)
    WS   /ws/globe         — WebSocket for real-time 3D Globe control commands
"""

import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional, Set

from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from agent import preload_embedder, run_agent_stream
from db import close_pool, fetch_all, get_pool
from etl_pipeline import get_etl_status, run_etl, start_scheduler, stop_scheduler
from mcp_server import compute_freshness, get_data_freshness

load_dotenv()
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("aerotwin.main")

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000")


# ---------------------------------------------------------------------------
# WebSocket Connection Manager for 3D Globe
# ---------------------------------------------------------------------------

class GlobeConnectionManager:
    def __init__(self) -> None:
        self.active_connections: Set[WebSocket] = set()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.add(websocket)
        logger.info("Globe WS connected (%d active).", len(self.active_connections))

    def disconnect(self, websocket: WebSocket) -> None:
        self.active_connections.discard(websocket)
        logger.info("Globe WS disconnected (%d active).", len(self.active_connections))

    async def broadcast(self, message: Dict[str, Any]) -> None:
        if not self.active_connections:
            return
        payload = json.dumps(message)
        stale: List[WebSocket] = []
        for ws in list(self.active_connections):
            try:
                await ws.send_text(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(ws)


globe_manager = GlobeConnectionManager()


# ---------------------------------------------------------------------------
# Lifespan (startup / shutdown)
# ---------------------------------------------------------------------------

async def _init_db_and_etl() -> None:
    """Initialize DB pool and run first ETL cycle in the background."""
    try:
        await get_pool()
        logger.info("Database pool initialized.")
        await run_etl()
        logger.info("Initial ETL cycle complete.")
    except Exception as exc:
        logger.warning(
            "Startup DB/ETL init failed (check DATABASE_URL / PostgreSQL): %s", exc
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Fire DB init + ETL in background so uvicorn binds the port immediately
    asyncio.create_task(_init_db_and_etl())
    start_scheduler()
    asyncio.create_task(asyncio.to_thread(preload_embedder))
    yield
    stop_scheduler()
    await close_pool()


app = FastAPI(
    title="AeroTwin MCP API",
    description="Autonomous Airspace & Flight Disruption Twin",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_URL, "http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class ChatRequest(BaseModel):
    query: str
    api_key: Optional[str] = None
    provider: str = "gemini"
    history: Optional[list] = None  # multi-turn conversation history


# ---------------------------------------------------------------------------
# REST Endpoints
# ---------------------------------------------------------------------------

@app.get("/api/health")
async def health_check() -> Dict[str, Any]:
    db_ok = False
    try:
        await fetch_all("SELECT 1;")
        db_ok = True
    except Exception:
        db_ok = False

    freshness = await get_data_freshness("all") if db_ok else compute_freshness(None)
    return {
        "status": "ok" if db_ok else "degraded",
        "database": "connected" if db_ok else "disconnected",
        "etl": get_etl_status(),
        "ws_clients": len(globe_manager.active_connections),
        **freshness,
    }


@app.get("/api/flights")
async def get_live_flights(limit: int = 1200) -> Dict[str, Any]:
    try:
        rows = await fetch_all(
            """
            SELECT icao24, callsign, origin_country, longitude, latitude,
                   baro_altitude, velocity, true_track, vertical_rate,
                   on_ground, last_contact, squawk,
                   COALESCE(fetched_at, updated_at) AS fetched_at,
                   updated_at
            FROM live_flights
            ORDER BY updated_at DESC
            LIMIT $1;
            """,
            limit,
        )
        latest_ts = rows[0].get("fetched_at") or rows[0].get("updated_at") if rows else None
        for r in rows:
            for dt_key in ("fetched_at", "updated_at"):
                if r.get(dt_key):
                    r[dt_key] = r[dt_key].isoformat()
        freshness = compute_freshness(latest_ts)
        return {"count": len(rows), "flights": rows, **freshness}
    except Exception as exc:
        logger.error("Failed to fetch live_flights: %s", exc)
        return {"count": 0, "flights": [], "error": str(exc), **compute_freshness(None)}


@app.get("/api/weather")
async def get_weather_hazards() -> Dict[str, Any]:
    try:
        rows = await fetch_all(
            """
            SELECT hazard_id, hazard_type, severity, description,
                   polygon_coords, valid_from, valid_to, updated_at
            FROM weather_hazards
            ORDER BY updated_at DESC;
            """
        )
        latest_ts = rows[0].get("updated_at") if rows else None
        for r in rows:
            for dt_key in ("valid_from", "valid_to", "updated_at"):
                if r.get(dt_key):
                    r[dt_key] = r[dt_key].isoformat()
            if isinstance(r.get("polygon_coords"), str):
                r["polygon_coords"] = json.loads(r["polygon_coords"])
        freshness = compute_freshness(latest_ts)
        return {"count": len(rows), "hazards": rows, **freshness}
    except Exception as exc:
        logger.error("Failed to fetch weather_hazards: %s", exc)
        return {"count": 0, "hazards": [], "error": str(exc), **compute_freshness(None)}


@app.post("/api/etl/trigger")
async def trigger_etl() -> Dict[str, Any]:
    result = await run_etl()
    # Notify connected globes to refresh data
    await globe_manager.broadcast({"action": "refresh_data", "etl": result})
    return {"triggered": True, "etl": result}


# ---------------------------------------------------------------------------
# SSE Chat Endpoint
# ---------------------------------------------------------------------------

def _resolve_api_key(provider: str, user_key: Optional[str]) -> str:
    if user_key and user_key.strip():
        return user_key.strip()
    env_map = {
        "gemini": "GEMINI_API_KEY",
        "groq": "GROQ_API_KEY",
        "mistral": "MISTRAL_API_KEY",
        "openai": "OPENAI_API_KEY",
    }
    env_var = env_map.get(provider.lower(), "GEMINI_API_KEY")
    return os.getenv(env_var, "").strip()


@app.post("/api/chat")
async def chat_endpoint(req: ChatRequest) -> StreamingResponse:
    provider = (req.provider or os.getenv("LLM_PROVIDER", "gemini")).lower()
    api_key = _resolve_api_key(provider, req.api_key)

    async def event_generator():
        if not api_key:
            # Try automatic fallback keys from .env before failing
            for fallback_prov, env_name in [
                ("gemini", "GEMINI_API_KEY"),
                ("groq", "GROQ_API_KEY"),
                ("mistral", "MISTRAL_API_KEY"),
            ]:
                candidate = os.getenv(env_name, "").strip()
                if candidate:
                    provider_to_use = fallback_prov
                    key_to_use = candidate
                    break
            else:
                err_payload = json.dumps({
                    "type": "error",
                    "content": (
                        f"No API key provided for '{provider}'. "
                        "Enter your free Gemini, Groq, or Mistral API key in the UI or set it in .env."
                    ),
                })
                yield f"data: {err_payload}\n\n"
                yield f"data: {json.dumps({'type': 'done', 'content': 'Done'})}\n\n"
                return
        else:
            provider_to_use = provider
            key_to_use = api_key

        async for sse_chunk in run_agent_stream(
            user_query=req.query,
            api_key=key_to_use,
            provider=provider_to_use,
            history=req.history or [],
        ):
            # Intercept globe_command events and broadcast over WebSocket
            if sse_chunk.startswith("data: "):
                try:
                    parsed = json.loads(sse_chunk[6:].strip())
                    if parsed.get("type") == "globe_command":
                        await globe_manager.broadcast(parsed["content"])
                except Exception:
                    pass
            yield sse_chunk

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ---------------------------------------------------------------------------
# WebSocket Endpoint for 3D Globe
# ---------------------------------------------------------------------------

@app.websocket("/ws/globe")
async def globe_websocket(websocket: WebSocket) -> None:
    await globe_manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text(json.dumps({"action": "pong"}))
    except WebSocketDisconnect:
        globe_manager.disconnect(websocket)
    except Exception:
        globe_manager.disconnect(websocket)
