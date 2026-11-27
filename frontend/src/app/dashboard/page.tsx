"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Plane,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
} from "lucide-react";
import AnalyticsDashboard from "@/components/AnalyticsDashboard";
import ChatPanel from "@/components/ChatPanel";
import BrandMark, { Wordmark } from "@/components/BrandMark";
import HelpDialog from "@/components/HelpDialog";
import { isBackendHealthy } from "@/types/aerotwin";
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
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 rounded-2xl border border-white/[0.07] bg-ink-900/70">
      <div className="relative flex h-12 w-12 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full border border-jet/40" />
        <Plane className="h-5 w-5 text-jet" />
      </div>
      <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-slate-500">
        initialising airspace
      </p>
    </div>
  ),
});

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const FT_PER_M = 3.28084;
const KTS_PER_MS = 1.94384;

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
  const [showKey, setShowKey] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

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
      setSyncMessage("Telemetry refreshed");
      await fetchTelemetry();
    } catch {
      setSyncMessage("Sync failed");
      setBackendOffline(true);
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncMessage(null), 4000);
    }
  };

  const online = !backendOffline && isBackendHealthy(health);

  return (
    <div className="flex min-h-screen w-full flex-col bg-ink-950 lg:h-screen lg:overflow-hidden">
      {/* Header */}
      <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] bg-ink-950/90 px-3 backdrop-blur-xl sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/" className="group flex items-center gap-2.5">
            <BrandMark className="h-8 w-8" />
            <Wordmark />
          </Link>
          <span className="hidden h-4 w-px bg-white/10 sm:block" />
          <span className="hidden font-mono text-[9.5px] uppercase tracking-[0.22em] text-slate-500 sm:block">
            Command Center
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Connection status */}
          <span
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
              online
                ? "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-300"
                : "border-red-400/25 bg-red-400/[0.08] text-red-300"
            }`}
          >
            {online ? (
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
            ) : (
              <WifiOff className="h-3 w-3" />
            )}
            <span className="hidden sm:inline">{online ? "Connected" : "Offline"}</span>
          </span>

          {syncMessage && (
            <span className="hidden font-mono text-[10px] text-ember md:inline">
              {syncMessage}
            </span>
          )}

          <button
            type="button"
            onClick={handleTriggerEtl}
            disabled={isSyncing}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-300 transition hover:border-jet/40 hover:text-jet disabled:opacity-50"
            title="Pull a fresh telemetry cycle"
          >
            <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`} />
            <span className="hidden md:inline">{isSyncing ? "Syncing" : "Sync"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowKeyModal(true)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] transition ${
              apiKey
                ? "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-300"
                : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-jet/40 hover:text-jet"
            }`}
            title="Configure model provider and API key"
          >
            <KeyRound className="h-3 w-3" />
            <span className="hidden md:inline">
              {apiKey ? `${provider}` : "API"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 text-slate-400 transition hover:border-jet/40 hover:text-jet"
            title="How to use"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>

          <Link
            href="/"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 text-slate-400 transition hover:border-white/25 hover:text-white"
            title="Back to landing page"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      {/* Offline banner */}
      {backendOffline && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-red-400/20 bg-red-950/25 px-4 py-1.5">
          <p className="flex items-center gap-2 font-mono text-[10.5px] text-red-200">
            <WifiOff className="h-3 w-3 text-red-400" />
            No telemetry from
            <code className="text-red-300">{API_BASE}</code>
            — start the FastAPI backend to stream flights and SIGMETs.
          </p>
          <button
            type="button"
            onClick={fetchTelemetry}
            className="rounded border border-red-400/30 px-2 py-0.5 font-mono text-[10px] text-red-200 transition hover:bg-red-900/30"
          >
            Retry
          </button>
        </div>
      )}

      {/* Body */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:grid-cols-12">
        <section className="flex min-h-0 flex-col gap-3 lg:col-span-8">
          <div className="relative min-h-[380px] lg:min-h-0 lg:flex-[1.35]">
            <CesiumGlobe
              flights={flights}
              hazards={hazards}
              globeCommand={globeCommand}
              onSelectFlight={setSelectedFlight}
            />

            {/* Selected aircraft inspector */}
            {selectedFlight && (
              <div className="absolute bottom-3 right-3 z-20 w-[248px] animate-slide-in rounded-xl border border-ember/25 bg-ink-950/90 p-3 shadow-panel backdrop-blur-md">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-ember/80">
                      <Plane className="h-3 w-3" /> selected
                    </p>
                    <p className="mt-1 truncate font-display text-[15px] font-semibold text-white">
                      {(selectedFlight.callsign || selectedFlight.icao24).trim()}
                    </p>
                    <p className="truncate font-mono text-[10px] text-slate-500">
                      {selectedFlight.origin_country || "Unknown region"} ·{" "}
                      {selectedFlight.icao24}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedFlight(null)}
                    className="text-slate-500 transition hover:text-white"
                    title="Close"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.07] pt-2.5">
                  <div>
                    <p className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-slate-600">
                      alt
                    </p>
                    <p className="font-mono text-[11px] text-slate-200">
                      {selectedFlight.baro_altitude != null
                        ? `${Math.round(selectedFlight.baro_altitude * FT_PER_M).toLocaleString()}`
                        : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-slate-600">
                      kts
                    </p>
                    <p className="font-mono text-[11px] text-slate-200">
                      {selectedFlight.velocity != null
                        ? Math.round(selectedFlight.velocity * KTS_PER_MS)
                        : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-slate-600">
                      hdg
                    </p>
                    <p className="font-mono text-[11px] text-slate-200">
                      {selectedFlight.true_track != null
                        ? `${Math.round(selectedFlight.true_track)}°`
                        : "—"}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="min-h-[340px] lg:min-h-0 lg:flex-1">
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

        <aside className="min-h-[560px] lg:col-span-4 lg:min-h-0">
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

      {/* API settings modal */}
      {showKeyModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink-950/80 p-4 backdrop-blur-md">
          <button
            type="button"
            aria-label="Close settings"
            onClick={() => setShowKeyModal(false)}
            className="absolute inset-0 cursor-default"
          />
          <div className="relative z-10 w-full max-w-md animate-slide-in rounded-2xl border border-white/10 bg-ink-900 p-5 shadow-panel">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow text-jet/70">Session</p>
                <h3 className="mt-1 font-display text-lg font-semibold tracking-tight text-white">
                  Model access
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="rounded-lg border border-white/10 p-1.5 text-slate-400 transition hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5">
              <p className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-slate-500">
                Primary provider
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "gemini" as LLMProvider, label: "Gemini", note: "primary" },
                    { id: "groq" as LLMProvider, label: "Groq", note: "fallback" },
                  ]
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleProviderChange(option.id)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition ${
                      provider === option.id
                        ? "border-jet/50 bg-jet/[0.08]"
                        : "border-white/10 bg-white/[0.02] hover:border-white/20"
                    }`}
                  >
                    <span className="flex items-center justify-between">
                      <span className="text-[12.5px] font-medium text-white">
                        {option.label}
                      </span>
                      {provider === option.id && (
                        <Check className="h-3.5 w-3.5 text-jet" />
                      )}
                    </span>
                    <span className="mt-0.5 block font-mono text-[9px] uppercase tracking-[0.16em] text-slate-500">
                      {option.note}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <p className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-slate-500">
                {provider === "gemini" ? "Gemini" : "Groq"} API key
              </p>
              <div className="relative mt-2">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => handleApiKeyChange(e.target.value)}
                  placeholder="Paste key — session only"
                  className="w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2.5 pr-10 font-mono text-[11.5px] text-slate-100 placeholder:text-slate-600 focus:border-jet/50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 transition hover:text-slate-200"
                  title={showKey ? "Hide key" : "Show key"}
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <p className="mt-2 flex items-start gap-1.5 font-mono text-[9.5px] leading-relaxed text-slate-600">
                <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0" />
                Stored in this browser session only. Never written to disk or bundled.
              </p>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 border-t border-white/[0.07] pt-3">
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[10px] text-ice/80 transition hover:text-ice"
              >
                Gemini key <ArrowUpRight className="h-3 w-3" />
              </a>
              <span className="text-slate-700">·</span>
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[10px] text-ice/80 transition hover:text-ice"
              >
                Groq key <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {apiKey && (
                <button
                  type="button"
                  onClick={() => handleApiKeyChange("")}
                  className="rounded-lg border border-white/10 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-300 transition hover:border-white/20 hover:text-white"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="btn-primary !py-2 !text-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
