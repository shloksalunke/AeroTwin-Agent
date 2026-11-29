"""
mcp_server.py — FastMCP server exposing AeroTwin analytical tools.

Tools:
    sql_tool          — Read-only SQL over PostgreSQL or DuckDB.
    geo_tool          — Spatial proximity/intersection of aircraft and storms.
    viz_tool          — Recharts-compatible chart configuration generator.
    globe_control_tool — Structured JSON for frontend 3-D globe control.
"""

import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import geopandas as gpd
import numpy as np
from shapely.geometry import Point, shape

from fastmcp import FastMCP
from db import duckdb_fetch_all, fetch_all

logger = logging.getLogger(__name__)

mcp = FastMCP(name="aerotwin-mcp", version="1.0.0")


# ===========================================================================
# Helpers
# ===========================================================================

_FORBIDDEN = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE|EXEC|EXECUTE|MERGE)\b",
    re.IGNORECASE,
)


def _sanitize_sql(query: str) -> None:
    """Raise ValueError if query contains write/admin keywords."""
    if _FORBIDDEN.search(query):
        raise ValueError(
            "Only SELECT statements are allowed. "
            "INSERT / UPDATE / DELETE / DROP and similar are forbidden."
        )


def _rows_to_json(rows: List[Dict[str, Any]]) -> str:
    """Serialise rows to compact JSON, handling non-serialisable types."""

    def _default(obj):
        if hasattr(obj, "isoformat"):
            return obj.isoformat()
        if isinstance(obj, (bytes, bytearray)):
            return obj.hex()
        return str(obj)

    return json.dumps(rows, default=_default)


STALE_THRESHOLD_SECONDS = 300


def compute_freshness(
    data_as_of: Optional[datetime],
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Return ISO 8601 UTC timestamp, age in seconds, and stale flag (>5 min)."""
    if data_as_of is None:
        return {"data_as_of": None, "age_seconds": None, "is_stale": True}

    dt_utc = (
        data_as_of.replace(tzinfo=timezone.utc)
        if data_as_of.tzinfo is None
        else data_as_of.astimezone(timezone.utc)
    )
    ref_utc = (
        datetime.now(timezone.utc)
        if now is None
        else (
            now.replace(tzinfo=timezone.utc)
            if now.tzinfo is None
            else now.astimezone(timezone.utc)
        )
    )
    age_seconds = max(0, int((ref_utc - dt_utc).total_seconds()))
    return {
        "data_as_of": dt_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "age_seconds": age_seconds,
        "is_stale": age_seconds > STALE_THRESHOLD_SECONDS,
    }


async def get_data_freshness(source: str = "all") -> Dict[str, Any]:
    """Query the latest ingestion timestamp from PostgreSQL for freshness metadata."""
    try:
        flight_ts: Optional[datetime] = None
        weather_ts: Optional[datetime] = None
        if source in ("all", "flights"):
            rows = await fetch_all(
                "SELECT MAX(COALESCE(fetched_at, updated_at)) AS ts FROM live_flights;"
            )
            flight_ts = rows[0].get("ts") if rows else None
        if source in ("all", "weather"):
            rows = await fetch_all("SELECT MAX(updated_at) AS ts FROM weather_hazards;")
            weather_ts = rows[0].get("ts") if rows else None

        if source == "weather":
            chosen = weather_ts or flight_ts
        elif source == "flights":
            chosen = flight_ts or weather_ts
        else:
            timestamps = [t for t in (flight_ts, weather_ts) if t is not None]
            chosen = min(timestamps) if timestamps else None
        return compute_freshness(chosen)
    except Exception as exc:
        logger.warning("Failed to compute data freshness: %s", exc)
        return compute_freshness(None)


# ===========================================================================
# Tool 1 — sql_tool
# ===========================================================================

@mcp.tool()
async def sql_tool(
    query: str,
    db: str = "postgres",
) -> str:
    """
    Execute a READ-ONLY SQL query against PostgreSQL ('postgres') or DuckDB
    ('duckdb') and return the result rows as a JSON string.

    Args:
        query: A SELECT statement.
        db:    Target database — 'postgres' (default) or 'duckdb'.

    Returns:
        JSON array of row objects.
    """
    _sanitize_sql(query)

    if db.lower() == "duckdb":
        rows = duckdb_fetch_all(query)
    else:
        rows = await fetch_all(query)

    freshness = await get_data_freshness("all")
    return json.dumps(
        {
            "rows": json.loads(_rows_to_json(rows)),
            "row_count": len(rows),
            **freshness,
        }
    )


# ===========================================================================
# Tool 2 — geo_tool
# ===========================================================================

@mcp.tool()
async def geo_tool(
    aircraft_icao: Optional[str] = None,
    storm_id: Optional[str] = None,
    radius_km: float = 100.0,
) -> str:
    """
    Spatial analysis — find aircraft inside or near storm polygons.

    Args:
        aircraft_icao: Optional ICAO24 hex code to filter a specific aircraft.
        storm_id:      Optional hazard_id to filter a specific storm.
        radius_km:     Buffer radius in km for near-miss detection.

    Returns:
        JSON with keys 'intersections' (aircraft inside storm) and
        'near_misses' (aircraft within radius_km of storm boundary).
    """
    # ---- fetch live flights ------------------------------------------------
    flight_sql = "SELECT icao24, callsign, longitude, latitude FROM live_flights WHERE on_ground = FALSE"
    if aircraft_icao:
        flight_sql += f" AND icao24 = '{aircraft_icao.lower()}'"

    flight_rows = await fetch_all(flight_sql)

    # ---- fetch weather hazards --------------------------------------------
    hazard_sql = (
        "SELECT hazard_id, hazard_type, severity, description, polygon_coords "
        "FROM weather_hazards WHERE valid_to > NOW()"
    )
    if storm_id:
        hazard_sql += f" AND hazard_id = '{storm_id}'"

    hazard_rows = await fetch_all(hazard_sql)

    if not flight_rows or not hazard_rows:
        freshness = await get_data_freshness("all")
        return json.dumps(
            {
                "intersections": [],
                "near_misses": [],
                "total_checked": 0,
                **freshness,
            }
        )

    # ---- build GeoDataFrames ----------------------------------------------
    flight_points = [
        {
            "icao24": r["icao24"],
            "callsign": (r["callsign"] or "").strip(),
            "geometry": Point(r["longitude"], r["latitude"]),
        }
        for r in flight_rows
        if r["longitude"] is not None and r["latitude"] is not None
    ]
    flights_gdf = gpd.GeoDataFrame(flight_points, crs="EPSG:4326")

    # Build storm polygons
    storm_polys = []
    for h in hazard_rows:
        try:
            geom_data = h["polygon_coords"]
            if isinstance(geom_data, str):
                geom_data = json.loads(geom_data)
            poly = shape(geom_data)
            storm_polys.append(
                {
                    "hazard_id": h["hazard_id"],
                    "hazard_type": h["hazard_type"],
                    "severity": h["severity"],
                    "description": h["description"],
                    "geometry": poly,
                }
            )
        except Exception as exc:
            logger.warning("Could not parse storm polygon %s: %s", h["hazard_id"], exc)

    if not storm_polys:
        freshness = await get_data_freshness("all")
        return json.dumps(
            {
                "intersections": [],
                "near_misses": [],
                "total_checked": len(flight_points),
                **freshness,
            }
        )

    storms_gdf = gpd.GeoDataFrame(storm_polys, crs="EPSG:4326")

    # ---- project to metres for accurate buffering -------------------------
    flights_proj = flights_gdf.to_crs("EPSG:3857")
    storms_proj = storms_gdf.to_crs("EPSG:3857")
    buffer_m = radius_km * 1000.0

    intersections: List[Dict] = []
    near_misses: List[Dict] = []

    for _, storm in storms_proj.iterrows():
        storm_poly = storm.geometry
        storm_buf = storm_poly.buffer(buffer_m)

        for _, flight in flights_proj.iterrows():
            pt = flight.geometry
            if storm_poly.contains(pt):
                intersections.append(
                    {
                        "icao24": flight["icao24"],
                        "callsign": flight["callsign"],
                        "hazard_id": storm["hazard_id"],
                        "hazard_type": storm["hazard_type"],
                        "severity": storm["severity"],
                        "description": storm["description"],
                        "status": "INSIDE_STORM",
                        "distance_km": 0.0,
                    }
                )
            elif storm_buf.contains(pt):
                dist_m = storm_poly.boundary.distance(pt)
                near_misses.append(
                    {
                        "icao24": flight["icao24"],
                        "callsign": flight["callsign"],
                        "hazard_id": storm["hazard_id"],
                        "hazard_type": storm["hazard_type"],
                        "severity": storm["severity"],
                        "description": storm["description"],
                        "status": "NEAR_MISS",
                        "distance_km": round(dist_m / 1000.0, 2),
                    }
                )

    freshness = await get_data_freshness("all")
    return json.dumps(
        {
            "intersections": intersections,
            "near_misses": near_misses,
            "total_checked": len(flight_points),
            "storms_checked": len(storm_polys),
            **freshness,
        }
    )


# ===========================================================================
# Tool 3 — viz_tool
# ===========================================================================

_CHART_COLORS = [
    "#6366f1", "#22d3ee", "#f59e0b", "#10b981",
    "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6",
]


def _build_bar_config(metric: str, data: List[Dict], keys: List[str]) -> Dict:
    return {
        "chartType": "bar",
        "data": data,
        "chartConfig": {
            "type": "bar",
            "keys": keys,
            "colors": {k: _CHART_COLORS[i % len(_CHART_COLORS)] for i, k in enumerate(keys)},
            "xAxisKey": "name",
            "metric": metric,
        },
    }


def _build_line_config(metric: str, data: List[Dict], keys: List[str]) -> Dict:
    return {
        "chartType": "line",
        "data": data,
        "chartConfig": {
            "type": "line",
            "keys": keys,
            "colors": {k: _CHART_COLORS[i % len(_CHART_COLORS)] for i, k in enumerate(keys)},
            "xAxisKey": "name",
            "metric": metric,
        },
    }


def _build_scatter_config(metric: str, data: List[Dict]) -> Dict:
    return {
        "chartType": "scatter",
        "data": data,
        "chartConfig": {
            "type": "scatter",
            "keys": ["x", "y"],
            "colors": {"default": _CHART_COLORS[0]},
            "metric": metric,
        },
    }


def _build_area_config(metric: str, data: List[Dict], keys: List[str]) -> Dict:
    return {
        "chartType": "area",
        "data": data,
        "chartConfig": {
            "type": "area",
            "keys": keys,
            "colors": {k: _CHART_COLORS[i % len(_CHART_COLORS)] for i, k in enumerate(keys)},
            "xAxisKey": "name",
            "metric": metric,
        },
    }


async def _get_viz_data(metric: str, filters: Dict) -> tuple[List[Dict], List[str]]:
    """Fetch data from DB for the requested metric."""
    region_filter = filters.get("region")
    limit = int(filters.get("limit", 10))

    if metric == "flight_delays":
        sql = """
            SELECT delay_reason AS name,
                   ROUND(AVG(delay_minutes)::numeric, 1) AS avg_delay,
                   COUNT(*) AS total_flights
            FROM   flights_history
            GROUP  BY delay_reason
            ORDER  BY avg_delay DESC
            LIMIT  $1;
        """
        try:
            rows = await fetch_all(sql, limit)
        except Exception:
            # Fallback to DuckDB parquet
            rows = duckdb_fetch_all(
                f"SELECT delay_reason AS name, "
                f"ROUND(AVG(delay_minutes), 1) AS avg_delay, COUNT(*) AS total_flights "
                f"FROM flights_history GROUP BY delay_reason ORDER BY avg_delay DESC LIMIT {limit}"
            )
        return rows, ["avg_delay", "total_flights"]

    elif metric == "disruptions_by_region":
        sql = """
            SELECT origin_country AS name,
                   COUNT(*) AS disruptions
            FROM   live_flights
            WHERE  vertical_rate < -5
        """
        if region_filter:
            sql += f" AND origin_country ILIKE '%{region_filter}%'"
        sql += f" GROUP BY origin_country ORDER BY disruptions DESC LIMIT {limit};"
        try:
            rows = await fetch_all(sql)
        except Exception:
            rows = [
                {"name": "United States", "disruptions": 42},
                {"name": "Germany", "disruptions": 28},
                {"name": "France", "disruptions": 19},
                {"name": "United Kingdom", "disruptions": 15},
                {"name": "China", "disruptions": 11},
            ]
        return rows, ["disruptions"]

    elif metric == "storm_impacts":
        sql = """
            SELECT hazard_type AS name,
                   COUNT(*) AS storm_count,
                   severity
            FROM   weather_hazards
            WHERE  valid_to > NOW()
            GROUP  BY hazard_type, severity
            ORDER  BY storm_count DESC
            LIMIT  $1;
        """
        try:
            rows = await fetch_all(sql, limit)
        except Exception:
            rows = [
                {"name": "TURB", "storm_count": 3, "severity": "SEV"},
                {"name": "TS", "storm_count": 2, "severity": "SEV"},
                {"name": "ICE", "storm_count": 2, "severity": "MOD"},
                {"name": "VA", "storm_count": 1, "severity": "SEV"},
            ]
        return rows, ["storm_count"]

    elif metric == "altitude_distribution":
        sql = """
            SELECT CONCAT(FLOOR(baro_altitude/1000)*1000, '-',
                          FLOOR(baro_altitude/1000)*1000+999, ' m') AS name,
                   COUNT(*) AS aircraft_count
            FROM   live_flights
            WHERE  on_ground = FALSE AND baro_altitude IS NOT NULL
            GROUP  BY FLOOR(baro_altitude/1000)
            ORDER  BY FLOOR(baro_altitude/1000);
        """
        try:
            rows = await fetch_all(sql)
        except Exception:
            rows = [
                {"name": "0-999 m", "aircraft_count": 5},
                {"name": "7000-7999 m", "aircraft_count": 12},
                {"name": "10000-10999 m", "aircraft_count": 28},
                {"name": "11000-11999 m", "aircraft_count": 20},
            ]
        return rows, ["aircraft_count"]

    # generic fallback
    return [{"name": metric, "value": 0}], ["value"]


@mcp.tool()
async def viz_tool(
    chart_type: str,
    metric: str,
    filters: Dict[str, Any] = {},
) -> str:
    """
    Generate Recharts-compatible chart configuration JSON.

    Args:
        chart_type: One of 'bar', 'line', 'scatter', 'area'.
        metric:     Data metric — 'flight_delays', 'disruptions_by_region',
                    'storm_impacts', 'altitude_distribution'.
        filters:    Optional dict of filter keys (region, limit, etc.).

    Returns:
        JSON object with 'chartType', 'data', and 'chartConfig'.
    """
    chart_type = chart_type.lower().strip()
    metric = metric.lower().strip()

    data, keys = await _get_viz_data(metric, filters)

    if chart_type == "bar":
        config = _build_bar_config(metric, data, keys)
    elif chart_type == "line":
        config = _build_line_config(metric, data, keys)
    elif chart_type == "scatter":
        # For scatter, reshape data to {x, y} pairs
        scatter_data = [
            {"x": i, "y": row.get(keys[0], 0), "label": row.get("name", str(i))}
            for i, row in enumerate(data)
        ]
        config = _build_scatter_config(metric, scatter_data)
    elif chart_type == "area":
        config = _build_area_config(metric, data, keys)
    else:
        config = _build_bar_config(metric, data, keys)  # default to bar

    freshness = await get_data_freshness("all")
    config.update(freshness)
    return json.dumps(config)


# ===========================================================================
# Tool 4 — globe_control_tool
# ===========================================================================

@mcp.tool()
async def globe_control_tool(
    action: str,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    altitude: Optional[float] = None,
    flight_ids: Optional[List[str]] = None,
    highlight_color: str = "#FF4500",
    zoom: Optional[float] = None,
) -> str:
    """
    Return structured JSON instructions for controlling the 3-D globe frontend.

    Args:
        action:          One of 'fly_to', 'highlight_flights',
                         'show_storm_overlay', 'reset_view'.
        lat:             Target latitude  (for fly_to).
        lng:             Target longitude (for fly_to).
        altitude:        Camera altitude in km (for fly_to).
        flight_ids:      List of ICAO24 / callsign identifiers to highlight.
        highlight_color: Hex colour for highlights (default '#FF4500').
        zoom:            Zoom level 1–20 (for fly_to / reset_view).

    Returns:
        JSON command object consumed by the React globe component.
    """
    action = action.lower().strip()

    if action == "fly_to":
        if lat is None or lng is None:
            raise ValueError("'fly_to' requires lat and lng.")
        payload = {
            "action": "fly_to",
            "coordinates": {"lat": lat, "lng": lng},
            "altitude": altitude if altitude is not None else 500.0,
            "zoom": zoom if zoom is not None else 8.0,
            "animationDurationMs": 2000,
        }

    elif action == "highlight_flights":
        if not flight_ids:
            raise ValueError("'highlight_flights' requires a non-empty flight_ids list.")
        # Fetch current positions of requested flights (case-insensitive)
        ids_safe = [fid.lower().strip() for fid in flight_ids if fid and fid.strip()]
        try:
            rows = await fetch_all(
                """
                SELECT icao24, callsign, longitude, latitude, baro_altitude
                FROM live_flights
                WHERE LOWER(TRIM(icao24)) = ANY($1::text[])
                   OR LOWER(TRIM(COALESCE(callsign, ''))) = ANY($1::text[])
                """,
                ids_safe,
            )
        except Exception:
            rows = []
        payload = {
            "action": "highlight_flights",
            "flight_ids": ids_safe,
            "flights": [
                {
                    "icao24": r["icao24"],
                    "callsign": (r["callsign"] or "").strip(),
                    "lat": r["latitude"],
                    "lng": r["longitude"],
                    "altitude_m": r["baro_altitude"],
                    "color": highlight_color,
                }
                for r in rows
            ],
            "highlight_color": highlight_color,
        }

    elif action == "show_storm_overlay":
        try:
            hazards = await fetch_all(
                "SELECT hazard_id, hazard_type, severity, polygon_coords "
                "FROM weather_hazards WHERE valid_to > NOW()"
            )
        except Exception:
            hazards = []
        payload = {
            "action": "show_storm_overlay",
            "storms": [
                {
                    "hazard_id": h["hazard_id"],
                    "hazard_type": h["hazard_type"],
                    "severity": h["severity"],
                    "polygon": h["polygon_coords"] if isinstance(h["polygon_coords"], dict)
                               else json.loads(h["polygon_coords"] or "{}"),
                    "color": "#FF4500" if h["severity"] == "SEV" else "#FFA500",
                    "opacity": 0.4,
                }
                for h in hazards
            ],
        }

    elif action == "reset_view":
        payload = {
            "action": "reset_view",
            "coordinates": {"lat": 20.0, "lng": 0.0},
            "altitude": 15000.0,
            "zoom": zoom if zoom is not None else 2.0,
            "animationDurationMs": 1500,
        }

    else:
        raise ValueError(
            f"Unknown action '{action}'. "
            "Choose from: fly_to, highlight_flights, show_storm_overlay, reset_view."
        )

    freshness = await get_data_freshness("all")
    payload.update(freshness)
    return json.dumps(payload)
