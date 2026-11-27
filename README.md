# AeroTwin Agent — Autonomous Airspace & Flight Disruption Digital Twin

**Live App:** https://aerotwin-agent.vercel.app/

An end-to-end **Agentic AI + Model Context Protocol (MCP)** aviation operations command center. Streams live global flight telemetry (OpenSky Network) and active weather hazards (NOAA SIGMETs/AIRMETs) into a **CesiumJS 2D/3D airspace twin**, paired with a **FastAPI + FastMCP** multi-turn AI copilot backed by **Neon PostgreSQL (`pgvector`)** and **DuckDB (Parquet)**.

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Frontend** | Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS, Lucide Icons |
| **2D/3D Map & Twin** | CesiumJS (`SceneMode.SCENE2D` default + 3D Globe morph), Esri World Imagery, 1s Dead Reckoning |
| **Data Visualization** | Recharts (`bar`, `line`, `scatter`, `area`) |
| **Backend API** | Python 3.11+, FastAPI, Uvicorn, Pydantic, APScheduler |
| **MCP & Agent** | FastMCP (`mcp_server.py`), Google `google-genai` SDK, Groq `AsyncGroq` |
| **Primary / Fallback LLMs** | Gemini (`gemini-3.5-flash` → `gemini-3.8-flash` → `gemini-3.5-flash-lite`) → Groq (`openai/gpt-oss-120b` → `qwen/qwen3.8-27b` → `openai/gpt-oss-20b`) |
| **RAG & Embeddings** | `sentence-transformers` (`all-MiniLM-L6-v2`, 384-dim) + PostgreSQL `pgvector` (HNSW) |
| **Databases** | Neon Cloud PostgreSQL 15+ (`pgvector`) + Embedded DuckDB over Parquet |
| **Live Data Feeds** | OpenSky Network REST API (`/api/states/all`) + NOAA Aviation Weather (`airsigmet` + `isigmet`) |

---

## Architecture Overview

![AeroTwin MCP System Architecture](./AeroTwin_MCP_Architecture.png)

### End-to-End Request & Telemetry Flow

1. **Telemetry Ingestion (`etl_pipeline.py`):** Every **3 minutes**, `APScheduler` fetches up to **1,200 globally sampled airborne flights** from OpenSky Network and active global **SIGMET/AIRMET polygons** from NOAA, writing them to Neon PostgreSQL (`live_flights`, `weather_hazards`). Every **5th cycle (15 minutes)**, snapshots are archived to `data/flights_history.parquet` for DuckDB analytics.
2. **Client-Side Real-Time Movement (`CesiumGlobe.tsx`):** The frontend polls `/api/flights` and `/api/weather` every **30 seconds** and runs a **1-second Dead Reckoning loop** using each aircraft's `velocity` (m/s) and `true_track` (degrees) to animate smooth movement between API polls.
3. **Hybrid RAG (`agent.py` + `db.py`):** User prompts are embedded via `all-MiniLM-L6-v2` (preloaded at startup) and matched against `aviation_docs` in `pgvector` to inject ICAO/FAA diversion, turbulence, and volcanic ash SOPs.
4. **Agentic MCP Loop (`agent.py` + `mcp_server.py`):** The LLM invokes MCP tools (`sql_tool`, `geo_tool`, `viz_tool`, `globe_control_tool`)—executing multi-tool turns concurrently via `asyncio.gather`—and streams `thinking`, `tool_call`, `tool_result`, `globe_command`, `viz_command`, and `answer` events over **SSE** (`POST /api/chat`) and **WebSocket** (`WS /ws/globe`).

---

## Project Structure

```text
aerotwin-mcp/
├── AeroTwin_MCP_Architecture.png   # System architecture diagram
├── backend/
│   ├── main.py                     # FastAPI app, REST endpoints, SSE chat, WebSocket manager
│   ├── agent.py                    # Multi-turn LLM agent (Gemini -> Groq), 429 cooldown, RAG, SSE
│   ├── mcp_server.py               # FastMCP server exposing sql, geo, viz, and globe_control tools
│   ├── db.py                       # Asyncpg PostgreSQL pool (pgvector) + DuckDB Parquet query engine
│   ├── etl_pipeline.py             # APScheduler ETL (OpenSky + NOAA + 15-min Parquet archival)
│   └── requirements.txt            # Python dependencies
├── database/
│   ├── schema.sql                  # PostgreSQL + pgvector schema, HNSW index, 12 RAG seed docs
│   └── seed_parquet.py             # Generates initial historical Parquet files for DuckDB
├── data/                           # Parquet archives (flights_history.parquet, weather_history.parquet)
├── frontend/
│   ├── public/
│   │   ├── airplane.svg            # Top-down aircraft billboard icon
│   │   └── cesium/                 # CesiumJS static Workers, Assets, Widgets, ThirdParty
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx            # Split-screen Command Center, 30s polling, API Settings modal
│   │   │   ├── layout.tsx          # Root layout & metadata
│   │   │   └── globals.css         # Dark aerospace theme & telemetry grid styles
│   │   ├── components/
│   │   │   ├── CesiumGlobe.tsx     # 2D/3D Cesium map, Dead Reckoning, red radar waves, WS sync
│   │   │   ├── ChatPanel.tsx       # Multi-turn AI copilot, Markdown/table renderer, Pause & Edit
│   │   │   └── AnalyticsDashboard.tsx # Live KPI cards + dynamic Recharts visualizations
│   │   └── types/
│   │       └── aerotwin.ts         # Shared TypeScript interfaces
│   ├── next.config.mjs             # Defines CESIUM_BASE_URL="/cesium"
│   └── package.json
├── .env.example                    # Environment variable template
└── README.md
```

---

## Frontend Architecture

- **SSR-Safe Map Loading:** `CesiumGlobe.tsx` is loaded via `next/dynamic` with `ssr: false` in `src/app/page.tsx` so Next.js never touches `window` or WebGL during server rendering. Static Cesium workers and assets are served from `frontend/public/cesium/` via `CESIUM_BASE_URL="/cesium"`.
- **Default 2D Map + 3D Toggle:** Initializes in `Cesium.SceneMode.SCENE2D` for full-world situational awareness without horizon occlusion, with a one-click `3D GLOBE` / `2D MAP` morph toggle and `+`/`-` zoom controls.
- **Target Highlighting:** When `globe_control_tool(action="highlight_flights")` fires, the map auto-zooms to the target bounding box, renders bright red aircraft markers + callsign badges, and emits **10-second expanding red radar waves** (`wavesSource`).
- **Chat UX:** Supports multi-turn history (last 10 turns), **Pause/Stop** (`AbortController`), inline **Edit & Resend**, runtime provider/API key override (`sessionStorage`), and custom Markdown table/code rendering.

---

## Prerequisites

- **Python** 3.11+
- **Node.js** 18+ and `npm`
- **PostgreSQL** 15+ with `pgvector` extension (recommended: [Neon](https://neon.tech) free cloud PostgreSQL)

---

## Quick Start

### 1. Database Setup

```bash
# Local PostgreSQL (skip if using Neon cloud PostgreSQL)
psql -U postgres -c "CREATE DATABASE aerotwin;"

# Apply schema, HNSW vector index, and 12 aviation SOP seed documents
psql "$DATABASE_URL" -f database/schema.sql
```

> [!NOTE]
> `database/schema.sql` enables the `vector` extension, creates `live_flights`, `weather_hazards`, `aviation_docs`, and `agent_audit_logs`, and seeds aviation knowledge docs. Live flights and hazards are populated dynamically by the ETL pipeline.

### 2. Environment Configuration

```bash
cp .env.example .env
```

Update `.env` (and `frontend/.env.local` for frontend public variables):

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | ✅ | PostgreSQL / Neon connection string (include `?sslmode=require` for Neon) |
| `GEMINI_API_KEY` | ✅* | Primary LLM key from [aistudio.google.com](https://aistudio.google.com) |
| `GROQ_API_KEY` | Optional* | Fallback LLM key from [console.groq.com](https://console.groq.com) |
| `NEXT_PUBLIC_CESIUM_TOKEN` | Optional | Cesium Ion token (place in `frontend/.env.local` for Next.js) |
| `ETL_INTERVAL_MINUTES` | Optional | ETL sync interval in minutes (default: `3`) |
| `SIMULATION_MODE` | Optional | Set `true` to generate simulated flights/hazards offline |
| `EMBEDDING_MODEL` | Optional | SentenceTransformer model (default: `all-MiniLM-L6-v2`) |

*\*Note: Even if `GEMINI_API_KEY` / `GROQ_API_KEY` are omitted from `.env`, operators can enter a session-only API key directly in the UI via **API Settings**.*

### 3. Backend Setup

```bash
cd backend

# Create and activate virtual environment
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS / Linux:
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# (Optional) Seed historical Parquet files for DuckDB analytics
python ../database/seed_parquet.py

# Start FastAPI server
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

Backend runs at **http://localhost:8000** (Swagger UI at **http://localhost:8000/docs**).

### 4. Frontend Setup

```bash
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

Frontend runs at **http://localhost:3000**.

---

## MCP Tools Reference (`backend/mcp_server.py`)

| Tool | Purpose | Data Source |
|------|---------|-------------|
| `sql_tool` | Executes read-only `SELECT` queries (`postgres` or `duckdb`) | Neon PostgreSQL / Parquet |
| `geo_tool` | Spatial proximity & storm-intercept analysis (`radius_km` buffer) | `live_flights` × `weather_hazards` |
| `viz_tool` | Generates Recharts JSON configs (`flight_delays`, `disruptions_by_region`, `storm_impacts`, `altitude_distribution`) | DuckDB / PostgreSQL |
| `globe_control_tool` | Emits `fly_to`, `highlight_flights`, `show_storm_overlay`, `reset_view` commands | Live map via SSE / WebSocket |

---

## API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Service, DB pool, WebSocket count, and ETL status |
| `GET` | `/api/flights` | Live airborne flights (`limit=1200` default) |
| `GET` | `/api/weather` | Active NOAA SIGMET / AIRMET polygons |
| `POST` | `/api/chat` | SSE streaming AI agent (`{query, api_key, provider, history}`) |
| `POST` | `/api/etl/trigger` | Manually trigger OpenSky + NOAA ETL cycle |
| `WS` | `/ws/globe` | WebSocket for real-time map control broadcasts |

---

## Scripts & Verification

```bash
# Backend syntax & compile check
cd backend
python -m py_compile main.py agent.py mcp_server.py db.py etl_pipeline.py

# Frontend TypeScript check & production build
cd frontend
npm run typecheck
npm run build
npm start
```

---

## Deployment Notes (Production)

- **Backend (Render / Railway / VPS):**
  - Run `uvicorn main:app --host 0.0.0.0 --port 8000`
  - Set `DATABASE_URL` (Neon cloud), `FRONTEND_URL` (your deployed frontend origin for CORS), `GEMINI_API_KEY`, and `GROQ_API_KEY`.
- **Frontend (Vercel / Static Host):**
  - Set `NEXT_PUBLIC_API_URL=https://your-backend-domain` and `NEXT_PUBLIC_WS_URL=wss://your-backend-domain/ws/globe` before `npm run build` (`NEXT_PUBLIC_*` variables are baked in at build time).
  - Never run `npm run dev` in production; use `npm run build && npm start`.

---

## Troubleshooting

- **Gemini `429 RESOURCE_EXHAUSTED`:** Free-tier daily quota exceeded. The backend automatically enters a 10-minute cooldown and routes directly to **Groq** (`openai/gpt-oss-120b` → `qwen/qwen3.8-27b` → `openai/gpt-oss-20b`), or you can select `GROQ` in the chat UI.
- **OpenSky `429` or offline demo:** Set `SIMULATION_MODE=true` in `.env` to bypass external OpenSky/NOAA calls.
- **Map tiles not loading:** Verify `frontend/public/cesium/` contains `Assets`, `ThirdParty`, `Widgets`, and `Workers`, and hard-refresh (`Ctrl+Shift+R`).
- **`WS STANDBY` in map HUD:** Ensure the FastAPI backend is running on port `8000` before refreshing the frontend.

---

## License

MIT © AeroTwin MCP Contributors
