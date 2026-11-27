"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Radar,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
} from "lucide-react";
import AnalyticsDashboard from "@/components/AnalyticsDashboard";
import ChatPanel from "@/components/ChatPanel";
import type {
  ChartConfig,
  Flight,
  GlobeCommand,
  HealthStatus,
  LLMProvider,
  WeatherHazard,
} from "@/types/aerotwin";

const CesiumGlobe = dynamic(() => import("@/components/CesiumGlobe"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center rounded-xl border border-slate-800/80 bg-slate-950 font-mono text-xs text-cyan-400">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
        <span>INITIALIZING CESIUM 3D AIRSPACE...</span>
      </div>
    </div>
  ),
});

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function CommandCenterPage() {
  const [flights, setFlights] = useState<Flight[]>([]);
  const [hazards, setHazards] = useState<WeatherHazard[]>([]);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [backendOffline, setBackendOffline] = useState(false);

  const [globeCommand, setGlobeCommand] = useState<GlobeCommand | null>(null);
  const [chartConfig, setChartConfig] = useState<ChartConfig | null>(null);
  const [selectedFlight, setSelectedFlight] = useState<Flight | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);

  const [provider, setProvider] = useState<LLMProvider>("gemini");
  const [apiKey, setApiKey] = useState<string>("");
  const [showKeyModal, setShowKeyModal] = useState(false);

  // Hydrate runtime provider & session API key from sessionStorage only
  useEffect(() => {
    try {
      const savedProvider = sessionStorage.getItem("aerotwin_provider");
      if (savedProvider === "gemini" || savedProvider === "groq") {
        setProvider(savedProvider);
      }
      const savedKey = sessionStorage.getItem("aerotwin_api_key");
      if (savedKey) {
        setApiKey(savedKey);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleProviderChange = (p: LLMProvider) => {
    setProvider(p);
    try {
      sessionStorage.setItem("aerotwin_provider", p);
    } catch {
      // ignore
    }
  };

  const handleApiKeyChange = (k: string) => {
    setApiKey(k);
    try {
      if (k) {
        sessionStorage.setItem("aerotwin_api_key", k);
      } else {
        sessionStorage.removeItem("aerotwin_api_key");
      }
    } catch {
      // ignore
    }
  };

  const fetchTelemetry = useCallback(async () => {
    try {
      const [healthRes, flightsRes, weatherRes] = await Promise.all([
        fetch(`${API_BASE}/api/health`, { cache: "no-store" }),
        fetch(`${API_BASE}/api/flights`, { cache: "no-store" }),
        fetch(`${API_BASE}/api/weather`, { cache: "no-store" }),
      ]);

      if (!healthRes.ok) {
        throw new Error("Health check failed");
      }

      const healthJson = (await healthRes.json()) as HealthStatus;
      setHealth(healthJson);
      setBackendOffline(false);

      if (flightsRes.ok) {
        const flightsJson = await flightsRes.json();
        const list = Array.isArray(flightsJson)
          ? flightsJson
          : flightsJson.flights ?? [];
        setFlights(list);
      }

      if (weatherRes.ok) {
        const weatherJson = await weatherRes.json();
        const list = Array.isArray(weatherJson)
          ? weatherJson
          : weatherJson.hazards ?? weatherJson.weather ?? [];
        setHazards(list);
      }

      setLastSync(
        new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
    } catch {
      setBackendOffline(true);
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 30000);
    return () => clearInterval(interval);
  }, [fetchTelemetry]);

  const handleTriggerEtl = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch(`${API_BASE}/api/etl/trigger`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setSyncMessage("ETL synced");
      await fetchTelemetry();
    } catch {
      setSyncMessage("ETL failed");
      setBackendOffline(true);
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncMessage(null), 4000);
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 bg-telemetry-grid text-slate-100">
      {/* Top Command Header */}
      <header className="flex shrink-0 items-center justify-between border-b border-slate-800/90 bg-slate-950/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 shadow-[0_0_15px_rgba(34,211,238,0.18)]">
            <Radar className="h-4.5 w-4.5 text-cyan-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-mono text-sm font-bold tracking-wider text-slate-100">
                AEROTWIN <span className="text-cyan-400">AGENT</span>
              </h1>
              <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-400">
                v1.0 Digital Twin
              </span>
            </div>
            <p className="hidden font-mono text-[10px] text-slate-400 sm:block">
              Real-Time Airspace Telemetry • NOAA SIGMETs • Spatial AI Agent
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Backend Health Badge */}
          <div
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
              backendOffline
                ? "border-red-500/40 bg-red-950/40 text-red-300"
                : "border-emerald-500/40 bg-emerald-950/30 text-emerald-300"
            }`}
          >
            {backendOffline ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-red-400" />
                <span>BACKEND OFFLINE</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>API ONLINE</span>
              </>
            )}
          </div>

          {/* Sync ETL Now Button */}
          <button
            type="button"
            onClick={handleTriggerEtl}
            disabled={isSyncing}
            className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono text-[11px] font-medium text-cyan-300 transition hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`}
            />
            <span>{isSyncing ? "SYNCING..." : "Sync ETL Now"}</span>
          </button>

          {syncMessage && (
            <span className="hidden font-mono text-[10px] text-amber-300 md:inline">
              {syncMessage}
            </span>
          )}

          {/* Runtime API Key Modal Trigger */}
          <button
            type="button"
            onClick={() => setShowKeyModal(true)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition ${
              apiKey
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
            }`}
            title="Configure runtime LLM provider & API key"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {apiKey ? `${provider.toUpperCase()} KEY SET` : "API Settings"}
            </span>
          </button>
        </div>
      </header>

      {/* Graceful Backend Offline Banner */}
      {backendOffline && (
        <div className="flex shrink-0 items-center justify-between border-b border-red-500/30 bg-red-950/30 px-4 py-1.5 font-mono text-[11px] text-red-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 text-red-400" />
            <span>
              Cannot connect to AeroTwin FastAPI backend at{" "}
              <code className="text-red-300">{API_BASE}</code>. Start the
              backend server to stream live flights, SIGMETs, and AI responses.
            </span>
          </div>
          <button
            type="button"
            onClick={fetchTelemetry}
            className="rounded border border-red-500/40 px-2 py-0.5 text-[10px] text-red-200 hover:bg-red-900/40"
          >
            Retry
          </button>
        </div>
      )}

      {/* Split-Screen Command Center Body */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:grid-cols-12">
        {/* Left/Main Column: 3D Globe (top) + Analytics Dashboard (bottom) */}
        <section className="flex min-h-0 flex-col gap-3 lg:col-span-8">
          <div className="relative min-h-[300px] flex-[3]">
            <CesiumGlobe
              flights={flights}
              hazards={hazards}
              globeCommand={globeCommand}
              onSelectFlight={setSelectedFlight}
            />

            {/* Selected Aircraft Quick Inspector */}
            {selectedFlight && (
              <div className="command-panel absolute bottom-3 right-3 flex items-center gap-3 rounded-lg border-cyan-500/40 px-3 py-2 font-mono text-[11px]">
                <div>
                  <div className="font-bold text-cyan-300">
                    ✈ {(selectedFlight.callsign || selectedFlight.icao24).trim()}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {selectedFlight.origin_country || "Unknown"} •{" "}
                    {selectedFlight.baro_altitude != null
                      ? `${Math.round(selectedFlight.baro_altitude * 3.28084).toLocaleString()} ft`
                      : "N/A"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedFlight(null)}
                  className="text-slate-400 hover:text-slate-200"
                  title="Close"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="min-h-[260px] flex-[2]">
            <AnalyticsDashboard
              flights={flights}
              hazards={hazards}
              health={health}
              chartConfig={chartConfig}
              lastSync={lastSync}
              onClearChart={() => setChartConfig(null)}
            />
          </div>
        </section>

        {/* Right Column: AI Chat Panel */}
        <aside className="min-h-[380px] lg:col-span-4 lg:min-h-0">
          <ChatPanel
            provider={provider}
            onProviderChange={handleProviderChange}
            apiKey={apiKey}
            onApiKeyChange={handleApiKeyChange}
            onGlobeCommand={setGlobeCommand}
            onChartConfig={setChartConfig}
          />
        </aside>
      </main>

      {/* Runtime API Key & Provider Modal */}
      {showKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-cyan-400" />
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-100">
                  Runtime LLM Provider & Key
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block font-mono text-[11px] uppercase text-slate-400">
                  Primary Provider
                </label>
                <select
                  value={provider}
                  onChange={(e) =>
                    handleProviderChange(e.target.value as LLMProvider)
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="gemini">Google Gemini (Primary)</option>
                  <option value="groq">Groq (Fallback)</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block font-mono text-[11px] uppercase text-slate-400">
                  Runtime API Key
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => handleApiKeyChange(e.target.value)}
                  placeholder="Optional if configured in backend .env..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                />
                <p className="mt-1.5 font-mono text-[10px] text-slate-500">
                  Stored only in browser memory &amp; sessionStorage. Never
                  persisted to disk or source code.
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {apiKey && (
                <button
                  type="button"
                  onClick={() => handleApiKeyChange("")}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 font-mono text-xs text-slate-300 hover:bg-slate-800"
                >
                  Clear Key
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="rounded-lg bg-cyan-500 px-4 py-1.5 font-mono text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
