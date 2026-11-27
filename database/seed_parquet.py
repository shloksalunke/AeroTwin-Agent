"""
seed_parquet.py — AeroTwin MCP historical data seeder.

Generates realistic historical flight delay and weather event data,
saves them as Parquet files in ../data/ for DuckDB consumption.
"""

import os
import random
import string
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

# ---------------------------------------------------------------------------
# Setup
# ---------------------------------------------------------------------------

RANDOM_SEED = 42
random.seed(RANDOM_SEED)
np.random.seed(RANDOM_SEED)

DATA_DIR = os.path.join(os.path.dirname(__file__), "..", "data")
os.makedirs(DATA_DIR, exist_ok=True)

# ---------------------------------------------------------------------------
# Reference data pools
# ---------------------------------------------------------------------------

AIRPORTS = [
    "KJFK", "KLAX", "KORD", "KBOS", "KDFW", "KATL", "KMIA", "KSFO",
    "KDEN", "KLAS", "EGLL", "EGCC", "LFPG", "EDDF", "EHAM", "LEMD",
    "LIRF", "LSZH", "EKCH", "EFHK", "RJTT", "RJAA", "RKSI", "VHHH",
    "WSSS", "YMML", "YSSY", "OMDB", "OERK", "FAOR",
]

CALLSIGN_PREFIXES = [
    "UAL", "AAL", "DAL", "SWA", "BAW", "DLH", "AFR", "KLM",
    "SIA", "QFA", "CCA", "JAL", "KAL", "UAE", "THY", "ETH",
    "EZY", "RYR", "ANA", "TAM",
]

AIRCRAFT_TYPES = [
    "B737-800", "B737-MAX8", "B777-300ER", "B787-9", "B787-10",
    "A319", "A320neo", "A321XLR", "A330-300", "A350-900", "A380-800",
    "E175", "E190", "CRJ-900", "ATR72-600",
]

DELAY_REASONS = ["weather", "atc", "mechanical", "crew"]

DELAY_REASON_WEIGHTS = [0.40, 0.25, 0.20, 0.15]   # weather most common

# Realistic route distances (nm) keyed by region pair (approximated)
ROUTE_DISTANCE_RANGES = {
    "short":   (100,  800),
    "medium":  (800,  2500),
    "long":    (2500, 6000),
    "ultra":   (6000, 9500),
}

STORM_TYPES = ["TURB", "TS", "ICE", "VA", "CB", "LLWS", "FZFG", "DS"]
STORM_SEVERITIES = ["LIGHT", "MOD", "SEV", "EXTREME"]
STORM_SEVERITY_WEIGHTS = [0.20, 0.45, 0.30, 0.05]

REGIONS = [
    "North Atlantic", "Caribbean", "Central Europe", "Western Europe",
    "Eastern Europe", "North Pacific", "South Pacific", "East Asia",
    "South Asia", "Middle East", "East Africa", "Southern Africa",
    "CONUS East", "CONUS West", "CONUS Central",
]


# ---------------------------------------------------------------------------
# Helper utilities
# ---------------------------------------------------------------------------

def random_callsign() -> str:
    prefix = random.choice(CALLSIGN_PREFIXES)
    number = random.randint(100, 999)
    return f"{prefix}{number}"


def random_flight_id(idx: int) -> str:
    return f"FLT{idx:05d}"


def pick_different(pool: list, exclude: str) -> str:
    choices = [x for x in pool if x != exclude]
    return random.choice(choices)


def random_scheduled_dep(base: datetime) -> datetime:
    # Random offset within 180 days before base
    offset_days = random.uniform(0, 180)
    offset_hours = random.uniform(0, 23)
    return base - timedelta(days=offset_days, hours=offset_hours)


def random_delay(reason: str) -> int:
    """Return delay in minutes, skewed by reason."""
    if reason == "weather":
        return int(np.random.lognormal(mean=3.5, sigma=0.9))   # ~33 min median, heavy tail
    elif reason == "atc":
        return int(np.random.lognormal(mean=2.8, sigma=0.7))   # ~16 min median
    elif reason == "mechanical":
        return int(np.random.lognormal(mean=3.8, sigma=1.1))   # ~45 min median
    else:  # crew
        return int(np.random.lognormal(mean=3.2, sigma=0.8))   # ~24 min median


def random_route_distance() -> int:
    tier = random.choices(
        ["short", "medium", "long", "ultra"],
        weights=[0.25, 0.40, 0.25, 0.10],
    )[0]
    lo, hi = ROUTE_DISTANCE_RANGES[tier]
    return int(random.uniform(lo, hi))


# ---------------------------------------------------------------------------
# 1. Flight history (500 rows)
# ---------------------------------------------------------------------------

def build_flight_history(n: int = 500) -> pd.DataFrame:
    base_dt = datetime.now(tz=timezone.utc)

    rows = []
    for i in range(n):
        flight_id = random_flight_id(i + 1)
        callsign = random_callsign()
        origin = random.choice(AIRPORTS)
        destination = pick_different(AIRPORTS, origin)
        scheduled_dep = random_scheduled_dep(base_dt)
        delay_reason = random.choices(DELAY_REASONS, weights=DELAY_REASON_WEIGHTS)[0]
        delay_minutes = random_delay(delay_reason)
        actual_dep = scheduled_dep + timedelta(minutes=delay_minutes)
        route_distance_nm = random_route_distance()
        aircraft_type = random.choice(AIRCRAFT_TYPES)

        rows.append({
            "flight_id": flight_id,
            "callsign": callsign,
            "origin": origin,
            "destination": destination,
            "scheduled_dep": scheduled_dep,
            "actual_dep": actual_dep,
            "delay_minutes": delay_minutes,
            "delay_reason": delay_reason,
            "route_distance_nm": route_distance_nm,
            "aircraft_type": aircraft_type,
        })

    df = pd.DataFrame(rows)

    # Enforce dtypes
    df["scheduled_dep"] = pd.to_datetime(df["scheduled_dep"], utc=True)
    df["actual_dep"] = pd.to_datetime(df["actual_dep"], utc=True)
    df["delay_minutes"] = df["delay_minutes"].astype("int32")
    df["route_distance_nm"] = df["route_distance_nm"].astype("int32")

    return df


# ---------------------------------------------------------------------------
# 2. Weather history (200 rows)
# ---------------------------------------------------------------------------

def random_bbox() -> dict:
    """Return a rough bounding box as min/max lat/lon."""
    center_lat = random.uniform(-60, 70)
    center_lon = random.uniform(-170, 170)
    half_w = random.uniform(1, 15)
    half_h = random.uniform(1, 10)
    return {
        "min_lat": round(center_lat - half_h, 2),
        "max_lat": round(center_lat + half_h, 2),
        "min_lon": round(center_lon - half_w, 2),
        "max_lon": round(center_lon + half_w, 2),
    }


def build_weather_history(n: int = 200) -> pd.DataFrame:
    base_dt = datetime.now(tz=timezone.utc)

    rows = []
    for i in range(n):
        event_id = f"WX-{i+1:04d}"
        storm_type = random.choice(STORM_TYPES)
        severity = random.choices(STORM_SEVERITIES, weights=STORM_SEVERITY_WEIGHTS)[0]
        region = random.choice(REGIONS)

        # Valid window: 1–12 hours
        start_offset_days = random.uniform(0, 180)
        valid_from = base_dt - timedelta(days=start_offset_days)
        duration_hours = random.uniform(1, 12)
        valid_to = valid_from + timedelta(hours=duration_hours)

        fl_base = random.choice([50, 80, 100, 150, 200, 250, 290, 350, 410])
        fl_top = fl_base + random.choice([50, 100, 150, 200, 250])

        bbox = random_bbox()
        affected_flights_est = int(np.random.lognormal(mean=2.5, sigma=1.0))

        rows.append({
            "event_id": event_id,
            "storm_type": storm_type,
            "severity": severity,
            "region": region,
            "valid_from": valid_from,
            "valid_to": valid_to,
            "fl_base": fl_base,
            "fl_top": fl_top,
            "min_lat": bbox["min_lat"],
            "max_lat": bbox["max_lat"],
            "min_lon": bbox["min_lon"],
            "max_lon": bbox["max_lon"],
            "affected_flights_est": affected_flights_est,
            "source": random.choice(["ICAO EUR/NAT", "NOAA", "FAA SIGMET", "JCAB", "BOM Australia", "UK Met Office"]),
        })

    df = pd.DataFrame(rows)
    df["valid_from"] = pd.to_datetime(df["valid_from"], utc=True)
    df["valid_to"] = pd.to_datetime(df["valid_to"], utc=True)
    df["fl_base"] = df["fl_base"].astype("int32")
    df["fl_top"] = df["fl_top"].astype("int32")
    df["affected_flights_est"] = df["affected_flights_est"].astype("int32")

    return df


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    print("AeroTwin MCP — Parquet seeder starting...")

    # --- Flight history ---
    print("  Generating 500 historical flight delay records...")
    df_flights = build_flight_history(500)
    flights_path = os.path.join(DATA_DIR, "flights_history.parquet")
    df_flights.to_parquet(flights_path, engine="pyarrow", index=False)
    print(f"  ✓ Saved {len(df_flights)} rows → {flights_path}")

    # --- Weather history ---
    print("  Generating 200 historical weather/storm event records...")
    df_weather = build_weather_history(200)
    weather_path = os.path.join(DATA_DIR, "weather_history.parquet")
    df_weather.to_parquet(weather_path, engine="pyarrow", index=False)
    print(f"  ✓ Saved {len(df_weather)} rows → {weather_path}")

    # --- Quick sanity print ---
    print("\n--- Flight history sample ---")
    print(df_flights.head(3).to_string(index=False))

    print("\n--- Weather history sample ---")
    print(df_weather.head(3).to_string(index=False))

    print("\nSeeding complete. Parquet files ready for DuckDB.")


if __name__ == "__main__":
    main()
