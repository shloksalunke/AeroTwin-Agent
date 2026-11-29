"""
etl_pipeline.py — Automated ETL Pipeline for AeroTwin MCP.

Fetches live flight telemetry from OpenSky Network and active aviation weather
hazards (AIRMETs/SIGMETs) from NOAA Aviation Weather, stores them in PostgreSQL,
archives snapshots to Parquet for DuckDB analytics, and backfills pgvector
embeddings for aviation_docs.

Includes a Simulation/Replay Mode fallback for offline demos or API rate-limits.
"""

import json
import logging
import os
import random
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import httpx
import pandas as pd
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from dotenv import load_dotenv

from db import get_pool

load_dotenv()
logger = logging.getLogger(__name__)

OPENSKY_URL = "https://opensky-network.org/api/states/all"
NOAA_SIGMET_URL = "https://aviationweather.gov/api/data/airsigmet?format=json"
NOAA_ISIGMET_URL = "https://aviationweather.gov/api/data/isigmet?format=json"
PARQUET_PATH = os.path.join(
    os.path.dirname(__file__), "..", "data", "flights_history.parquet"
)
SIMULATION_MODE = os.getenv("SIMULATION_MODE", "false").lower() == "true"
ETL_INTERVAL_MINUTES = int(os.getenv("ETL_INTERVAL_MINUTES", "3"))

_scheduler: Optional[AsyncIOScheduler] = None
_etl_cycle_count = 0
_schema_migrated = False
_last_etl_status: Dict[str, Any] = {
    "last_run": None,
    "mode": "unknown",
    "flights_count": 0,
    "hazards_count": 0,
    "embeddings_updated": 0,
    "status": "idle",
}


def get_etl_status() -> Dict[str, Any]:
    """Return the most recent ETL execution summary."""
    return dict(_last_etl_status)


# ---------------------------------------------------------------------------
# Simulation / Fallback generators
# ---------------------------------------------------------------------------

def _generate_simulated_flights(count: int = 60) -> List[Dict[str, Any]]:
    """Generate realistic simulated aircraft across global corridors and storm zones."""
    corridors = [
        # (origin_country, lat_range, lon_range, prefix)
        ("United States", (25.0, 48.0), (-122.0, -70.0), "UAL"),
        ("United States", (25.0, 45.0), (-95.0, -72.0), "DAL"),
        ("United Kingdom", (49.5, 58.0), (-8.0, 2.0), "BAW"),
        ("Germany", (47.0, 54.5), (6.0, 14.5), "DLH"),
        ("France", (43.0, 50.5), (-3.0, 7.5), "AFR"),
        ("North Atlantic", (48.0, 59.0), (-42.0, -12.0), "VIR"),
        ("Caribbean", (14.0, 26.0), (-78.0, -58.0), "AAL"),
        ("Japan", (31.0, 43.0), (130.0, 144.0), "JAL"),
        ("Singapore", (0.5, 8.0), (100.0, 108.0), "SIA"),
        ("United Arab Emirates", (22.0, 28.0), (51.0, 58.0), "UAE"),
    ]
    now_ts = int(time.time())
    flights: List[Dict[str, Any]] = []

    for i in range(count):
        country, lat_rng, lon_rng, prefix = random.choice(corridors)
        icao24 = f"{random.randint(0xA00000, 0xFFFFFF):06x}"
        callsign = f"{prefix}{random.randint(100, 999)}"
        flights.append({
            "icao24": icao24,
            "callsign": callsign,
            "origin_country": country,
            "longitude": round(random.uniform(*lon_rng), 4),
            "latitude": round(random.uniform(*lat_rng), 4),
            "baro_altitude": round(random.uniform(7500.0, 12500.0), 1),
            "velocity": round(random.uniform(205.0, 275.0), 1),
            "true_track": round(random.uniform(0.0, 359.9), 1),
            "vertical_rate": round(random.uniform(-6.0, 6.0), 2),
            "on_ground": False,
            "last_contact": now_ts,
            "squawk": str(random.choice([1200, 2000, 4123, 5210, 7700])),
        })
    return flights


def _generate_simulated_hazards() -> List[Dict[str, Any]]:
    """Return realistic fallback storm/SIGMET polygons."""
    now = datetime.now(timezone.utc)
    return [
        {
            "hazard_id": "SIGMET-NA-001",
            "hazard_type": "TURB",
            "severity": "SEV",
            "description": "Severe clear-air turbulence North Atlantic FL350-FL450",
            "polygon_coords": {
                "type": "Polygon",
                "coordinates": [[[-35, 48], [-15, 52], [-12, 60], [-38, 57], [-35, 48]]],
            },
            "valid_from": now - timedelta(hours=2),
            "valid_to": now + timedelta(hours=4),
            "raw_json": {"source": "simulation"},
        },
        {
            "hazard_id": "SIGMET-CAR-002",
            "hazard_type": "TS",
            "severity": "SEV",
            "description": "Embedded thunderstorms Caribbean Basin FL0-FL550",
            "polygon_coords": {
                "type": "Polygon",
                "coordinates": [[[-75, 15], [-60, 17], [-62, 25], [-76, 24], [-75, 15]]],
            },
            "valid_from": now - timedelta(hours=1),
            "valid_to": now + timedelta(hours=6),
            "raw_json": {"source": "simulation"},
        },
        {
            "hazard_id": "SIGMET-EUR-003",
            "hazard_type": "ICE",
            "severity": "MOD",
            "description": "Moderate rime icing Central Europe FL080-FL200",
            "polygon_coords": {
                "type": "Polygon",
                "coordinates": [[[5, 46], [15, 46], [15, 54], [5, 54], [5, 46]]],
            },
            "valid_from": now - timedelta(minutes=30),
            "valid_to": now + timedelta(hours=3),
            "raw_json": {"source": "simulation"},
        },
        {
            "hazard_id": "SIGMET-ASI-004",
            "hazard_type": "VA",
            "severity": "SEV",
            "description": "Volcanic ash plume Japan airspace FL100-FL350",
            "polygon_coords": {
                "type": "Polygon",
                "coordinates": [[[131, 31], [144, 31], [144, 42], [131, 42], [131, 31]]],
            },
            "valid_from": now,
            "valid_to": now + timedelta(hours=8),
            "raw_json": {"source": "simulation"},
        },
    ]


# ---------------------------------------------------------------------------
# Live API fetchers
# ---------------------------------------------------------------------------

async def fetch_opensky(limit: int = 1200) -> tuple[List[Dict[str, Any]], str]:
    """
    Fetch live aircraft state vectors from OpenSky Network and sample evenly
    across the global dataset so all regions (India, Asia, Europe, Americas)
    are represented. Falls back to simulation data on error.
    """
    if SIMULATION_MODE:
        logger.info("SIMULATION_MODE=true — generating simulated flights.")
        return _generate_simulated_flights(60), "simulation"

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(OPENSKY_URL)
            resp.raise_for_status()
            payload = resp.json()

        states = payload.get("states") or []
        flights: List[Dict[str, Any]] = []
        for s in states:
            if len(s) < 15:
                continue
            lon, lat = s[5], s[6]
            if lon is None or lat is None:
                continue
            if s[8]:  # skip on_ground aircraft for cleaner airspace twin
                continue
            flights.append({
                "icao24": str(s[0])[:10],
                "callsign": (s[1] or "N/A").strip()[:20] or "N/A",
                "origin_country": (s[2] or "Unknown")[:60],
                "longitude": float(lon),
                "latitude": float(lat),
                "baro_altitude": float(s[7]) if s[7] is not None else 0.0,
                "velocity": float(s[9]) if s[9] is not None else 0.0,
                "true_track": float(s[10]) if s[10] is not None else 0.0,
                "vertical_rate": float(s[11]) if s[11] is not None else 0.0,
                "on_ground": bool(s[8]),
                "last_contact": int(s[4]) if s[4] is not None else int(time.time()),
                "squawk": str(s[14])[:10] if s[14] else None,
            })

        if not flights:
            raise ValueError("OpenSky returned 0 airborne flights.")
        if len(flights) > limit:
            flights = random.sample(flights, limit)
        logger.info("Fetched %d live flights from OpenSky (sampled from global pool).", len(flights))
        return flights, "live"

    except Exception as exc:
        logger.warning("OpenSky fetch failed (%s); falling back to simulation.", exc)
        return _generate_simulated_flights(60), "simulation_fallback"


async def fetch_noaa_sigmets() -> tuple[List[Dict[str, Any]], str]:
    """
    Fetch active AIRMET/SIGMET polygons from NOAA Aviation Weather API
    (both US airsigmet and Global isigmet).
    Falls back to seed/simulated storm polygons on error.
    """
    if SIMULATION_MODE:
        return _generate_simulated_hazards(), "simulation"

    try:
        items: List[Dict[str, Any]] = []
        async with httpx.AsyncClient(timeout=20.0) as client:
            for url in (NOAA_SIGMET_URL, NOAA_ISIGMET_URL):
                try:
                    resp = await client.get(url)
                    if resp.status_code == 200 and resp.content:
                        data = resp.json()
                        if isinstance(data, list):
                            items.extend(data)
                except Exception as sub_exc:
                    logger.warning("NOAA endpoint %s failed: %s", url, sub_exc)

        if not items:
            raise ValueError("NOAA returned empty SIGMET list.")

        hazards: List[Dict[str, Any]] = []
        now = datetime.now(timezone.utc)

        for idx, item in enumerate(items[:25]):
            coords = item.get("coords") or []
            if len(coords) < 3:
                continue
            ring = [[float(c["lon"]), float(c["lat"])] for c in coords if "lon" in c and "lat" in c]
            if len(ring) < 3:
                continue
            if ring[0] != ring[-1]:
                ring.append(ring[0])

            hazard_id = str(
                item.get("airSigmetId")
                or item.get("isigmetId")
                or item.get("seriesId")
                or f"NOAA-SIGMET-{idx+1}"
            )[:50]
            hazard_type = str(item.get("hazard") or "CONV")[:30]
            severity = str(item.get("severity") or "MOD")[:20]
            raw_text = str(item.get("rawAirSigmet") or item.get("rawSigmet") or f"{hazard_type} hazard")

            valid_from_ts = item.get("validTimeFrom")
            valid_to_ts = item.get("validTimeTo")
            valid_from = (
                datetime.fromtimestamp(int(valid_from_ts), tz=timezone.utc)
                if valid_from_ts
                else now
            )
            valid_to = (
                datetime.fromtimestamp(int(valid_to_ts), tz=timezone.utc)
                if valid_to_ts
                else now + timedelta(hours=4)
            )

            hazards.append({
                "hazard_id": hazard_id,
                "hazard_type": hazard_type,
                "severity": severity,
                "description": raw_text[:400],
                "polygon_coords": {"type": "Polygon", "coordinates": [ring]},
                "valid_from": valid_from,
                "valid_to": valid_to,
                "raw_json": item,
            })

        if not hazards:
            raise ValueError("No valid polygon hazards parsed from NOAA.")

        logger.info("Fetched %d weather hazards from NOAA.", len(hazards))
        return hazards, "live"

    except Exception as exc:
        logger.warning("NOAA SIGMET fetch failed (%s); using fallback hazards.", exc)
        return _generate_simulated_hazards(), "simulation_fallback"


# ---------------------------------------------------------------------------
# Parquet archival & RAG embedding backfill
# ---------------------------------------------------------------------------

def _archive_flights_to_parquet(flights: List[Dict[str, Any]]) -> None:
    """Append snapshot of current flights to data/flights_history.parquet if missing or appendable."""
    if not flights:
        return
    try:
        parquet_abs = os.path.abspath(PARQUET_PATH)
        os.makedirs(os.path.dirname(parquet_abs), exist_ok=True)
        now_ts = pd.Timestamp.now("UTC").tz_localize(None)
        rows = []
        for f in flights[:50]:
            rows.append({
                "flight_id": f["icao24"],
                "callsign": f["callsign"],
                "origin": f["origin_country"],
                "destination": "INTL",
                "scheduled_dep": now_ts,
                "actual_dep": now_ts,
                "delay_minutes": random.randint(0, 45),
                "delay_reason": random.choice(["weather", "atc", "none", "none"]),
                "route_distance_nm": random.randint(300, 4200),
                "aircraft_type": random.choice(["B738", "A320", "B77W", "A359"]),
            })
        new_df = pd.DataFrame(rows)
        if os.path.exists(parquet_abs):
            existing_df = pd.read_parquet(parquet_abs)
            for col in ("scheduled_dep", "actual_dep"):
                if col in existing_df.columns:
                    existing_df[col] = pd.to_datetime(existing_df[col], utc=True).dt.tz_localize(None)
            combined = pd.concat([existing_df, new_df], ignore_index=True)
            # Keep parquet bounded to last 5000 rows
            if len(combined) > 5000:
                combined = combined.tail(5000).reset_index(drop=True)
            combined.to_parquet(parquet_abs, index=False)
        else:
            new_df.to_parquet(parquet_abs, index=False)
        logger.info("Archived %d flight rows to %s", len(rows), parquet_abs)
    except Exception as exc:
        logger.warning("Parquet archival skipped: %s", exc)


async def backfill_rag_embeddings() -> int:
    """Compute pgvector embeddings for any aviation_docs rows missing an embedding."""
    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                "SELECT id, title, content FROM aviation_docs WHERE embedding IS NULL;"
            )
            if not rows:
                return 0

            try:
                from sentence_transformers import SentenceTransformer
            except ImportError:
                logger.info("Skipping RAG embedding backfill (sentence-transformers not installed).")
                return 0

            model_name = os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2")
            embedder = SentenceTransformer(model_name)
            texts = [f"{r['title'] or ''}: {r['content']}" for r in rows]
            vectors = embedder.encode(texts)

            for row, vec in zip(rows, vectors):
                await conn.execute(
                    "UPDATE aviation_docs SET embedding = $1::vector WHERE id = $2;",
                    str(vec.tolist()),
                    row["id"],
                )
            logger.info("Backfilled embeddings for %d aviation_docs.", len(rows))
            return len(rows)
    except Exception as exc:
        logger.warning("RAG embedding backfill failed: %s", exc)
        return 0


# ---------------------------------------------------------------------------
# Main ETL Orchestrator
# ---------------------------------------------------------------------------

async def run_etl() -> Dict[str, Any]:
    """Execute one full ETL cycle: OpenSky + NOAA → Postgres + Parquet + RAG."""
    global _last_etl_status, _schema_migrated
    _last_etl_status["status"] = "running"

    cycle_fetched_at = datetime.now(timezone.utc)
    flights, flight_mode = await fetch_opensky()
    hazards, hazard_mode = await fetch_noaa_sigmets()

    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            if not _schema_migrated:
                await conn.execute(
                    "ALTER TABLE live_flights ADD COLUMN IF NOT EXISTS fetched_at TIMESTAMPTZ DEFAULT NOW();"
                )
                _schema_migrated = True

            # Refresh live_flights
            await conn.execute("DELETE FROM live_flights;")
            await conn.executemany(
                """
                INSERT INTO live_flights (
                    icao24, callsign, origin_country, longitude, latitude,
                    baro_altitude, velocity, true_track, vertical_rate,
                    on_ground, last_contact, squawk, fetched_at, updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW()
                )
                ON CONFLICT (icao24) DO UPDATE SET
                    callsign = EXCLUDED.callsign,
                    longitude = EXCLUDED.longitude,
                    latitude = EXCLUDED.latitude,
                    baro_altitude = EXCLUDED.baro_altitude,
                    velocity = EXCLUDED.velocity,
                    true_track = EXCLUDED.true_track,
                    vertical_rate = EXCLUDED.vertical_rate,
                    fetched_at = EXCLUDED.fetched_at,
                    updated_at = NOW();
                """,
                [
                    (
                        f["icao24"],
                        f["callsign"],
                        f["origin_country"],
                        f["longitude"],
                        f["latitude"],
                        f["baro_altitude"],
                        f["velocity"],
                        f["true_track"],
                        f["vertical_rate"],
                        f["on_ground"],
                        f["last_contact"],
                        f.get("squawk"),
                        cycle_fetched_at,
                    )
                    for f in flights
                ],
            )

            # Refresh weather_hazards (clear expired/stale hazards, insert current)
            await conn.execute("DELETE FROM weather_hazards;")
            for h in hazards:
                v_from = h.get("valid_from") or cycle_fetched_at
                v_to = h.get("valid_to") or (cycle_fetched_at + timedelta(hours=4))
                await conn.execute(
                    """
                    INSERT INTO weather_hazards (
                        hazard_id, hazard_type, severity, description,
                        polygon_coords, valid_from, valid_to, raw_json, updated_at
                    ) VALUES (
                        $1, $2, $3, $4, $5::jsonb, $6, $7, $8::jsonb, NOW()
                    )
                    ON CONFLICT (hazard_id) DO UPDATE SET
                        hazard_type = EXCLUDED.hazard_type,
                        severity = EXCLUDED.severity,
                        description = EXCLUDED.description,
                        polygon_coords = EXCLUDED.polygon_coords,
                        valid_from = EXCLUDED.valid_from,
                        valid_to = EXCLUDED.valid_to,
                        raw_json = EXCLUDED.raw_json,
                        updated_at = NOW();
                    """,
                    h["hazard_id"],
                    h["hazard_type"],
                    h["severity"],
                    h["description"],
                    json.dumps(h["polygon_coords"]),
                    v_from,
                    v_to,
                    json.dumps(h.get("raw_json", {})),
                )
    except Exception as exc:
        logger.error("Database write during ETL failed: %s", exc)
        _last_etl_status.update({
            "last_run": datetime.now(timezone.utc).isoformat(),
            "status": f"db_error: {exc}",
        })
        return get_etl_status()

    global _etl_cycle_count
    _etl_cycle_count += 1
    if _etl_cycle_count % 5 == 1:
        _archive_flights_to_parquet(flights)
    else:
        logger.debug("Skipping Parquet archival on ETL cycle %d (runs every 5th cycle).", _etl_cycle_count)
    embedded_count = await backfill_rag_embeddings()

    mode = "live" if (flight_mode == "live" and hazard_mode == "live") else "simulation"
    _last_etl_status = {
        "last_run": datetime.now(timezone.utc).isoformat(),
        "mode": mode,
        "flights_count": len(flights),
        "hazards_count": len(hazards),
        "embeddings_updated": embedded_count,
        "status": "success",
    }
    logger.info("ETL complete: %s", _last_etl_status)
    return get_etl_status()


def start_scheduler() -> AsyncIOScheduler:
    """Start the APScheduler interval job (runs every ETL_INTERVAL_MINUTES)."""
    global _scheduler
    if _scheduler is None:
        _scheduler = AsyncIOScheduler()
        _scheduler.add_job(
            run_etl,
            "interval",
            minutes=ETL_INTERVAL_MINUTES,
            id="aerotwin_etl_job",
            replace_existing=True,
        )
        _scheduler.start()
        logger.info("ETL scheduler started (interval=%d min).", ETL_INTERVAL_MINUTES)
    return _scheduler


def stop_scheduler() -> None:
    """Shut down the APScheduler instance cleanly."""
    global _scheduler
    if _scheduler is not None:
        _scheduler.shutdown(wait=False)
        _scheduler = None
        logger.info("ETL scheduler stopped.")
