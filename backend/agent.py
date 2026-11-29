"""
agent.py — Multi-provider LLM agent with Hybrid RAG, multi-turn memory, and SSE streaming.

Providers (in fallback order):
    1. Google Gemini  (GEMINI_API_KEY)  — primary
    2. Groq           (GROQ_API_KEY)    — fallback

Features:
    - Multi-turn conversation memory: history passed from frontend each request.
    - Hybrid RAG: semantic search over aviation_docs before every tool call.
    - Tool calling loop: parse → call MCP tools → synthesise.
    - SSE streaming via AsyncGenerator yielding 'data: {...}' lines.
    - Audit logging to agent_audit_logs table.
    - SQL result capping: large results summarised to avoid Groq TPM limits.
"""

import asyncio
import json
import logging
import os
import time
from typing import Any, AsyncGenerator, Dict, List, Optional

import httpx
from dotenv import load_dotenv

from db import keyword_search_docs, log_agent_audit, similarity_search
from mcp_server import geo_tool, globe_control_tool, sql_tool, viz_tool

load_dotenv()
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Embedding model (local if installed, else HuggingFace Inference API + keyword fallback)
# ---------------------------------------------------------------------------
_EMBEDDING_MODEL_NAME = os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2")
_embedder: Optional[Any] = None
_embedder_unavailable: bool = False
_gemini_cooldown_until: float = 0.0


def _get_embedder() -> Optional[Any]:
    global _embedder, _embedder_unavailable
    if _embedder_unavailable:
        return None
    if _embedder is None:
        try:
            from sentence_transformers import SentenceTransformer

            _embedder = SentenceTransformer(_EMBEDDING_MODEL_NAME)
        except ImportError:
            _embedder_unavailable = True
            return None
    return _embedder


def preload_embedder() -> None:
    """Warm up local SentenceTransformer if installed; no-op in lightweight cloud mode."""
    try:
        if _get_embedder() is not None:
            logger.info("RAG embedder (%s) preloaded.", _EMBEDDING_MODEL_NAME)
        else:
            logger.info("Lightweight RAG mode active (HF API + keyword fallback).")
    except Exception as exc:
        logger.warning("RAG embedder preload skipped: %s", exc)


# ---------------------------------------------------------------------------
# Tool registry — maps names → async callables
# ---------------------------------------------------------------------------
_TOOLS: Dict[str, Any] = {
    "sql_tool": sql_tool,
    "geo_tool": geo_tool,
    "viz_tool": viz_tool,
    "globe_control_tool": globe_control_tool,
}

_TOOL_SCHEMAS = [
    {
        "name": "sql_tool",
        "description": "Execute a READ-ONLY SQL query on 'postgres' or 'duckdb' and return JSON rows.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "SELECT statement to execute."},
                "db": {"type": "string", "enum": ["postgres", "duckdb"], "default": "postgres"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "geo_tool",
        "description": "Spatial analysis — aircraft inside or near storm polygons.",
        "parameters": {
            "type": "object",
            "properties": {
                "aircraft_icao": {"type": "string", "description": "Filter by ICAO24 hex code."},
                "storm_id": {"type": "string", "description": "Filter by specific storm hazard_id."},
                "radius_km": {"type": "number", "description": "Near-miss buffer radius in km.", "default": 100},
            },
        },
    },
    {
        "name": "viz_tool",
        "description": "Generate Recharts-compatible chart config for flight/weather data.",
        "parameters": {
            "type": "object",
            "properties": {
                "chart_type": {
                    "type": "string",
                    "enum": ["bar", "line", "scatter", "area"],
                    "description": "MUST be one of 'bar', 'line', 'scatter', 'area'. Use 'bar' for distributions/histograms.",
                },
                "metric": {"type": "string", "enum": ["flight_delays", "disruptions_by_region", "storm_impacts", "altitude_distribution"]},
                "filters": {"type": "object", "description": "Optional filter dict (region, limit)."},
            },
            "required": ["chart_type", "metric"],
        },
    },
    {
        "name": "globe_control_tool",
        "description": "Control the 3-D globe frontend: fly_to, highlight_flights, show_storm_overlay, reset_view.",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["fly_to", "highlight_flights", "show_storm_overlay", "reset_view"]},
                "lat": {"type": "number"},
                "lng": {"type": "number"},
                "altitude": {"type": "number"},
                "flight_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "List of ICAO24 / callsign identifiers to highlight.",
                },
                "highlight_color": {"type": "string"},
                "zoom": {"type": "number"},
            },
            "required": ["action"],
        },
    },
]

# Max chars for a single tool result to pass back to LLM (keeps token count sane)
_MAX_TOOL_RESULT_CHARS = 3000


def _cap_tool_result(result_str: str, tool_name: str) -> str:
    """If result is too large, keep first 25 rows while preserving freshness metadata."""
    if tool_name in ("viz_tool", "globe_control_tool") or len(result_str) <= _MAX_TOOL_RESULT_CHARS:
        return result_str
    try:
        parsed = json.loads(result_str)
        if isinstance(parsed, dict) and isinstance(parsed.get("rows"), list):
            capped = {
                **parsed,
                "rows": parsed["rows"][:25],
                "truncated_note": f"Showing 25 of {len(parsed['rows'])} total rows",
            }
            return json.dumps(capped)
        if isinstance(parsed, list):
            capped = parsed[:25]
            note = f"\n... (showing 25 of {len(parsed)} total rows)"
            return json.dumps(capped) + note
    except Exception:
        pass
    return result_str[:_MAX_TOOL_RESULT_CHARS] + "\n... (truncated)"


# ---------------------------------------------------------------------------
# SSE helper
# ---------------------------------------------------------------------------

def _sse(event_type: str, content: Any) -> str:
    return f"data: {json.dumps({'type': event_type, 'content': content})}\n\n"


# ---------------------------------------------------------------------------
# RAG: retrieve relevant aviation context
# ---------------------------------------------------------------------------

async def _embed_via_hf_api(text: str) -> Optional[List[float]]:
    """Fetch a 384-dim all-MiniLM-L6-v2 embedding from HuggingFace Inference API (0 MB RAM)."""
    url = f"https://router.huggingface.co/hf-inference/models/sentence-transformers/{_EMBEDDING_MODEL_NAME}/pipeline/feature-extraction"
    headers = {"Content-Type": "application/json"}
    hf_token = os.getenv("HF_TOKEN")
    if hf_token:
        headers["Authorization"] = f"Bearer {hf_token}"
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.post(url, json={"inputs": text}, headers=headers)
            if resp.status_code != 200:
                return None
            data = resp.json()
            if isinstance(data, list) and len(data) == 384 and isinstance(data[0], (int, float)):
                return [float(x) for x in data]
            if isinstance(data, list) and data and isinstance(data[0], list) and len(data[0]) == 384:
                return [float(x) for x in data[0]]
    except Exception:
        return None
    return None


async def _rag_context(query: str) -> str:
    """Return a string of relevant docs from aviation_docs via pgvector or keyword fallback."""
    try:
        emb: Optional[List[float]] = None
        embedder = _get_embedder()
        if embedder is not None:
            emb = embedder.encode(query).tolist()
        else:
            emb = await _embed_via_hf_api(query)

        docs = await similarity_search(emb, top_k=4) if emb else []
        if not docs:
            docs = await keyword_search_docs(query, top_k=4)
        if not docs:
            return ""
        snippets = [
            f"[Doc {i+1}] {d['content'][:400]}"
            for i, d in enumerate(docs)
        ]
        return "RELEVANT AVIATION KNOWLEDGE:\n" + "\n---\n".join(snippets)
    except Exception as exc:
        logger.warning("RAG retrieval failed: %s", exc)
        return ""


# ---------------------------------------------------------------------------
# google.genai Schema builder (recursive — handles arrays properly)
# ---------------------------------------------------------------------------

def _to_genai_schema(prop: Dict[str, Any]) -> Any:
    """Recursively convert a JSON Schema property dict into google.genai.types.Schema."""
    from google.genai import types

    prop_type = prop.get("type", "string")
    kwargs: Dict[str, Any] = {
        "type": _map_genai_type(prop_type),
    }
    if prop.get("description"):
        kwargs["description"] = prop["description"]
    if prop_type == "array":
        items_def = prop.get("items") or {"type": "string"}
        kwargs["items"] = _to_genai_schema(items_def)
    elif prop_type == "object" and prop.get("properties"):
        kwargs["properties"] = {
            k: _to_genai_schema(v) for k, v in prop["properties"].items()
        }
    return types.Schema(**kwargs)


def _map_genai_type(t: str) -> Any:
    """Map JSON Schema type string to google.genai.types.Type."""
    from google.genai import types

    mapping = {
        "string": types.Type.STRING,
        "number": types.Type.NUMBER,
        "integer": types.Type.INTEGER,
        "boolean": types.Type.BOOLEAN,
        "array": types.Type.ARRAY,
        "object": types.Type.OBJECT,
    }
    return mapping.get(t, types.Type.STRING)


# ---------------------------------------------------------------------------
# Provider: Google Gemini (google-genai SDK)
# ---------------------------------------------------------------------------

async def _call_gemini(
    messages: List[Dict],
    tools: List[Dict],
    api_key: str,
) -> Dict:
    """Call Google Gemini via the official google-genai SDK with tool support."""
    from google import genai
    from google.genai import types

    global _gemini_cooldown_until
    if time.time() < _gemini_cooldown_until:
        raise RuntimeError("Gemini is in 429 quota cooldown; skipping directly to fallback.")

    client = genai.Client(api_key=api_key)

    # Build function declarations with recursive schema (handles array items)
    func_decls = []
    for t in tools:
        props = {
            k: _to_genai_schema(v)
            for k, v in t["parameters"].get("properties", {}).items()
        }
        func_decls.append(
            types.FunctionDeclaration(
                name=t["name"],
                description=t["description"],
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties=props,
                    required=t["parameters"].get("required", []),
                ),
            )
        )

    gemini_tools = [types.Tool(function_declarations=func_decls)]

    # Convert internal message list to Gemini Contents
    system_text = ""
    contents: List[types.Content] = []
    for m in messages:
        role = m["role"]
        if role == "system":
            system_text = m["content"]
        elif role == "user":
            contents.append(
                types.Content(role="user", parts=[types.Part.from_text(text=m["content"])])
            )
        elif role == "assistant":
            parts: List[types.Part] = []
            if m.get("content"):
                parts.append(types.Part.from_text(text=m["content"]))
            for tc in m.get("tool_calls") or []:
                fc_part = types.Part.from_function_call(
                    name=tc["name"], args=tc.get("arguments", {})
                )
                if tc.get("thought_signature"):
                    fc_part.thought_signature = tc["thought_signature"]
                parts.append(fc_part)
            if parts:
                contents.append(types.Content(role="model", parts=parts))
        elif role == "tool":
            contents.append(
                types.Content(
                    role="user",
                    parts=[
                        types.Part.from_function_response(
                            name=m.get("name", "tool"),
                            response={"result": m.get("content", "")},
                        )
                    ],
                )
            )

    # Try candidate models in order (3.5-flash primary to avoid 3.8-flash 503 spikes)
    preferred_model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
    candidate_models = [preferred_model] + [
        m for m in ("gemini-3.5-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite")
        if m != preferred_model
    ]

    last_exc: Optional[Exception] = None
    response = None
    for model_name in candidate_models:
        is_thinking_model = any(tag in model_name for tag in ("2.5", "3."))
        model_config = types.GenerateContentConfig(
            system_instruction=system_text or None,
            tools=gemini_tools,
            thinking_config=(
                types.ThinkingConfig(thinking_budget=0)
                if is_thinking_model and hasattr(types, "ThinkingConfig")
                else None
            ),
        )
        try:
            response = await client.aio.models.generate_content(
                model=model_name,
                contents=contents,
                config=model_config,
            )
            break
        except Exception as exc:
            last_exc = exc
            err_str = str(exc).lower()
            if "thinking" in err_str and model_config.thinking_config is not None:
                try:
                    fallback_config = types.GenerateContentConfig(
                        system_instruction=system_text or None,
                        tools=gemini_tools,
                    )
                    response = await client.aio.models.generate_content(
                        model=model_name,
                        contents=contents,
                        config=fallback_config,
                    )
                    break
                except Exception as exc_retry:
                    last_exc = exc_retry
                    err_str = str(exc_retry).lower()
            if "429" in err_str or "resource_exhausted" in err_str:
                _gemini_cooldown_until = time.time() + 600
                logger.warning("Gemini quota exhausted (429); entering 10-min cooldown and falling back immediately.")
                raise
            if any(k in err_str for k in ("404", "not found", "503", "unavailable")):
                logger.warning("Gemini model %s unavailable (%s), trying next...", model_name, exc)
                continue
            raise

    if response is None:
        raise last_exc or RuntimeError("All Gemini candidate models failed.")

    tool_calls_out = []
    text_out = ""
    if response.candidates and response.candidates[0].content:
        for part in response.candidates[0].content.parts or []:
            if getattr(part, "function_call", None) and part.function_call.name:
                fc = part.function_call
                tc_item: Dict[str, Any] = {
                    "name": fc.name,
                    "arguments": dict(fc.args or {}),
                }
                sig = getattr(part, "thought_signature", None)
                if sig is not None:
                    tc_item["thought_signature"] = sig
                tool_calls_out.append(tc_item)
            elif getattr(part, "text", None):
                text_out += part.text

    return {"text": text_out, "tool_calls": tool_calls_out}


# ---------------------------------------------------------------------------
# Provider: Groq (OpenAI-compatible)
# ---------------------------------------------------------------------------

def _to_openai_messages(messages: List[Dict]) -> List[Dict]:
    """Convert internal message list into strict OpenAI/Groq format with tool_call IDs."""
    out: List[Dict] = []
    for m in messages:
        role = m["role"]
        if role == "assistant" and m.get("tool_calls"):
            formatted_tcs = []
            for idx, tc in enumerate(m["tool_calls"]):
                formatted_tcs.append({
                    "id": tc.get("id") or f"call_{idx}",
                    "type": "function",
                    "function": {
                        "name": tc["name"],
                        "arguments": json.dumps(tc.get("arguments", {})),
                    },
                })
            out.append({
                "role": "assistant",
                "content": m.get("content") or None,
                "tool_calls": formatted_tcs,
            })
        elif role == "tool":
            out.append({
                "role": "tool",
                "tool_call_id": m.get("tool_call_id") or "call_0",
                "name": m.get("name", "tool"),
                "content": m.get("content") or "",
            })
        else:
            out.append({"role": role, "content": m.get("content") or ""})
    return out


async def _call_groq(
    messages: List[Dict],
    tools: List[Dict],
    api_key: str,
) -> Dict:
    """Call Groq with OpenAI-compatible tool calling."""
    from groq import AsyncGroq

    client = AsyncGroq(api_key=api_key)
    groq_tools = [
        {
            "type": "function",
            "function": {
                "name": t["name"],
                "description": t["description"],
                "parameters": t["parameters"],
            },
        }
        for t in tools
    ]

    preferred_model = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    candidate_models = [preferred_model] + [
        m for m in ("openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b")
        if m != preferred_model
    ]

    last_exc: Optional[Exception] = None
    response = None
    openai_msgs = _to_openai_messages(messages)
    for model_name in candidate_models:
        req_kwargs: Dict[str, Any] = {
            "model": model_name,
            "messages": openai_msgs,
            "max_tokens": 4096,
        }
        if groq_tools:
            req_kwargs["tools"] = groq_tools
            req_kwargs["tool_choice"] = "auto"
        if "gpt-oss" in model_name:
            req_kwargs["reasoning_effort"] = "low"
        try:
            response = await client.chat.completions.create(**req_kwargs)
            break
        except Exception as exc:
            last_exc = exc
            err_str = str(exc).lower()
            if "reasoning_effort" in err_str and "reasoning_effort" in req_kwargs:
                req_kwargs.pop("reasoning_effort", None)
                try:
                    response = await client.chat.completions.create(**req_kwargs)
                    break
                except Exception as exc_retry:
                    last_exc = exc_retry
                    err_str = str(exc_retry).lower()
            if any(k in err_str for k in ("404", "model_not_found", "429", "rate_limit", "413", "503", "tool_use_failed")):
                logger.warning("Groq model %s failed/unavailable (%s), trying next...", model_name, exc)
                continue
            raise

    if response is None:
        raise last_exc or RuntimeError("All Groq candidate models failed.")

    choice = response.choices[0].message
    tool_calls_out = []
    if choice.tool_calls:
        for tc in choice.tool_calls:
            tool_calls_out.append({
                "id": tc.id,
                "name": tc.function.name,
                "arguments": json.loads(tc.function.arguments or "{}"),
            })

    return {"text": choice.content or "", "tool_calls": tool_calls_out}


# ---------------------------------------------------------------------------
# LLM dispatcher
# ---------------------------------------------------------------------------

async def _call_llm(
    messages: List[Dict],
    tools: List[Dict],
    provider: str,
    api_key: str,
) -> Dict:
    """Dispatch to the appropriate provider."""
    p = provider.lower()
    if p == "gemini":
        return await _call_gemini(messages, tools, api_key)
    elif p == "groq":
        return await _call_groq(messages, tools, api_key)
    else:
        raise ValueError(f"Unknown provider: {provider}")


# ---------------------------------------------------------------------------
# System prompt
# ---------------------------------------------------------------------------

SYSTEM_PROMPT = """You are AeroTwin AI — an advanced aviation operations intelligence assistant.
You have real-time access to live flight telemetry, weather hazards (SIGMETs), historical delay data,
and 3-D globe control.

Always:
1. Use sql_tool to query live/historical flight or weather data when answering factual questions. Run at most 1-2 targeted SQL queries; NEVER repeat similar exploratory SQL queries.
2. Use geo_tool IMMEDIATELY on step 1 for spatial proximity, turbulence, or storm-intercept questions (do not run exploratory sql_tool queries first).
3. AUTOMATIC MAP SYNC: Whenever your answer identifies specific flights (from sql_tool or geo_tool), ALWAYS also call globe_control_tool(action="highlight_flights", flight_ids=[...], highlight_color="#EF4444") with their icao24/callsigns so they turn bright red with radar waves and the map zooms to them. When focusing on a region/storm without specific flights, call globe_control_tool(action="fly_to", lat=..., lng=...).
4. AUTOMATIC CHART SYNC: Whenever the user asks for ANY chart, graph, breakdown, distribution, delays, disruptions by region, or storm impacts, IMMEDIATELY call viz_tool(chart_type=..., metric=...) on step 1 — DO NOT run exploratory sql_tool queries first because viz_tool already queries DuckDB and PostgreSQL internally. IMPORTANT: chart_type MUST be one of 'bar', 'line', 'scatter', or 'area' (NEVER use 'histogram' or 'pie' — use 'bar' for distributions). Valid metrics: 'flight_delays', 'disruptions_by_region', 'storm_impacts', 'altitude_distribution'.
5. Synthesise tool results into clear, concise answers. NEVER paste raw JSON from viz_tool or globe_control_tool into your text reply — the dashboard and map already render them automatically; summarise key takeaways in bullet points or a compact Markdown table instead.
6. DATA FRESHNESS (MANDATORY): Every tool response includes `data_as_of` (ISO 8601 UTC), `age_seconds`, and `is_stale`. NEVER invent or guess a timestamp — ALWAYS compute it from `data_as_of` and `age_seconds` returned by the tools. Whenever your answer uses flight or weather data, end with a line:
   `Data as of HH:MM UTC (<X> min ago)` (or `<1 min ago` when `age_seconds < 60`).
   If `is_stale` is true (`age_seconds > 300`), add a short warning that the snapshot is stale (>5 min old).
   For turbulence or SIGMET answers, also note that aircraft positions and storm zones may have changed since the last refresh.
7. When uncertain about a tool call argument, make a reasonable default choice.
8. For sql queries returning large results, include LIMIT 20-50 to keep responses concise.

Respond in a professional aviation-operations tone. Use ICAO/IATA standards where applicable.
Format every response cleanly in Markdown: use short headings (###), bullet points (- **Label:** detail), and compact Markdown tables when listing multiple flights or SIGMETs.
"""


# ---------------------------------------------------------------------------
# Main streaming agent (with multi-turn history)
# ---------------------------------------------------------------------------

async def run_agent_stream(
    user_query: str,
    api_key: str,
    provider: str,
    history: Optional[List[Dict]] = None,
) -> AsyncGenerator[str, None]:
    """
    Main agent entry point.
    Yields SSE-formatted strings: 'data: {"type": ..., "content": ...}\n\n'

    Args:
        user_query: Current user message.
        api_key:    LLM API key.
        provider:   'gemini' | 'groq'
        history:    Optional list of prior {role, content} turns for multi-turn memory.

    Types:
        thinking      — intermediate reasoning text
        tool_call     — tool being invoked
        tool_result   — raw tool output
        globe_command — globe control payload (broadcast separately)
        answer        — final synthesised answer chunk
        error         — error message
        done          — signals end of stream
    """
    # 0. Instant fast-path for simple greetings (0ms LLM wait)
    q_clean = user_query.strip().lower().rstrip("!.?")
    if q_clean in {"hi", "hii", "hello", "hey", "namaste", "yo", "hola"}:
        instant_reply = (
            "### AeroTwin MCP Operations Ready\n"
            "Live airspace telemetry, NOAA SIGMETs, and 3D globe controls are online. You can ask me to:\n\n"
            "- **Track Flights:** Query live aircraft by region, altitude, or callsign\n"
            "- **Storm Intercepts:** Find flights inside or near active SIGMET hazards\n"
            "- **Analytics Charts:** Plot flight delays, disruptions, or altitude distributions\n"
            "- **3D Globe Control:** Fly to regions, highlight aircraft, or toggle storm overlays"
        )
        yield _sse("answer", instant_reply)
        yield _sse("done", "Done")
        return

    # 1. RAG context retrieval (skip for short trivial UI resets)
    skip_rag = len(q_clean) < 10 or q_clean in {
        "reset",
        "reset globe",
        "reset view",
    }
    if skip_rag:
        rag_ctx = ""
    else:
        yield _sse("thinking", "Retrieving relevant aviation context...")
        rag_ctx = await _rag_context(user_query)

    # 2. Build system prompt + prepend history (multi-turn memory)
    system_content = SYSTEM_PROMPT
    if rag_ctx:
        system_content += f"\n\n{rag_ctx}"

    messages: List[Dict] = [{"role": "system", "content": system_content}]

    # Inject prior conversation history (last 10 turns to stay within token limits)
    if history:
        for h in history[-10:]:
            if h.get("role") in ("user", "assistant") and h.get("content"):
                messages.append({"role": h["role"], "content": h["content"]})

    # Add current user query
    messages.append({"role": "user", "content": user_query})

    tool_calls_log: List[Dict] = []
    latest_freshness: Optional[Dict[str, Any]] = None
    full_answer = ""

    max_iterations = 6
    iteration = 0

    # 3. Agentic tool-calling loop
    while iteration < max_iterations:
        iteration += 1
        yield _sse("thinking", f"Calling {provider.upper()} (step {iteration})...")

        try:
            llm_response = await _call_llm(messages, _TOOL_SCHEMAS, provider, api_key)
        except Exception as exc:
            # Fallback: Gemini -> Groq
            fallback_map = {
                "gemini": ("groq", os.getenv("GROQ_API_KEY", "").strip()),
            }
            fallback = fallback_map.get(provider.lower())
            if fallback and fallback[1]:
                fb_prov, fb_key = fallback
                yield _sse("thinking", f"{provider.upper()} failed ({exc}), falling back to {fb_prov.upper()}...")
                try:
                    llm_response = await _call_llm(messages, _TOOL_SCHEMAS, fb_prov, fb_key)
                    provider = fb_prov
                    api_key = fb_key
                except Exception as exc2:
                    yield _sse("error", f"All providers failed: {exc2}")
                    break
            else:
                yield _sse("error", f"Provider {provider} failed: {exc}")
                break

        # 4. No tool calls → final answer (preserve newlines & Markdown formatting)
        if not llm_response.get("tool_calls"):
            full_answer = llm_response.get("text", "")
            for i in range(0, len(full_answer), 48):
                yield _sse("answer", full_answer[i : i + 48])
            break

        # 5. Execute tool calls (in parallel when multiple tools are requested)
        tool_results_for_llm = []
        normalized_tcs = []
        pending_specs = []
        for idx, tc in enumerate(llm_response["tool_calls"]):
            tc_id = tc.get("id") or f"call_{iteration}_{idx}"
            tool_name = tc["name"]
            tool_args = tc.get("arguments", {})
            tc_entry: Dict[str, Any] = {
                "id": tc_id,
                "name": tool_name,
                "arguments": tool_args,
            }
            if tc.get("thought_signature") is not None:
                tc_entry["thought_signature"] = tc["thought_signature"]
            normalized_tcs.append(tc_entry)
            pending_specs.append((tc_id, tool_name, tool_args))
            yield _sse("tool_call", {"tool": tool_name, "args": tool_args})

        async def _exec_tool(t_name: str, t_args: Dict[str, Any]) -> str:
            if t_name not in _TOOLS:
                return json.dumps({"error": f"Unknown tool: {t_name}"})
            try:
                res = await _TOOLS[t_name](**t_args)
                return _cap_tool_result(res, t_name)
            except Exception as exc:
                return json.dumps({"error": str(exc)})

        raw_results = await asyncio.gather(
            *(_exec_tool(t_name, t_args) for _, t_name, t_args in pending_specs)
        )

        for (tc_id, tool_name, tool_args), result_str in zip(pending_specs, raw_results):
            tool_calls_log.append({"tool": tool_name, "args": tool_args, "result": result_str[:500]})
            yield _sse("tool_result", {"tool": tool_name, "result": result_str[:1000]})

            try:
                parsed_res = json.loads(result_str)
                if isinstance(parsed_res, dict) and "data_as_of" in parsed_res:
                    latest_freshness = {
                        "data_as_of": parsed_res.get("data_as_of"),
                        "age_seconds": parsed_res.get("age_seconds"),
                        "is_stale": parsed_res.get("is_stale"),
                    }
                    yield _sse("freshness", latest_freshness)
            except Exception:
                pass

            # Broadcast globe & viz commands separately without truncation
            if tool_name == "globe_control_tool":
                try:
                    yield _sse("globe_command", json.loads(result_str))
                except Exception:
                    pass
            elif tool_name == "viz_tool":
                try:
                    yield _sse("viz_command", json.loads(result_str))
                except Exception:
                    pass

            tool_results_for_llm.append({
                "role": "tool",
                "tool_call_id": tc_id,
                "name": tool_name,
                "content": result_str,
            })

        # 6. Append assistant response + tool results to messages
        messages.append({
            "role": "assistant",
            "content": llm_response.get("text", ""),
            "tool_calls": normalized_tcs,
        })
        messages.extend(tool_results_for_llm)

    # 6b. If max_iterations was reached while still calling tools, force a final synthesis pass
    if not full_answer:
        try:
            yield _sse("thinking", f"Synthesizing final answer with {provider.upper()}...")
            synth_messages = messages + [
                {
                    "role": "user",
                    "content": "Using only the tool results already collected above, provide your final concise Markdown answer now (no more tool calls).",
                }
            ]
            synth_resp = await _call_llm(synth_messages, [], provider, api_key)
            full_answer = (synth_resp.get("text") or "").strip()
        except Exception as exc:
            logger.warning("Final synthesis pass failed: %s", exc)

        if not full_answer:
            full_answer = "Tool execution completed, but the model did not return a text summary. Please try rephrasing or narrowing your query."

        for i in range(0, len(full_answer), 48):
            yield _sse("answer", full_answer[i : i + 48])

    # 7. Audit log
    await log_agent_audit(
        user_query=user_query,
        provider=provider,
        response_summary=full_answer[:1000],
        tool_calls_json=json.dumps(tool_calls_log),
    )

    yield _sse("done", "Stream complete.")
