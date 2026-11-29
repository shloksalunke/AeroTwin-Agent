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
import { ThemeToggle } from "@/components/ThemeProvider";
import { formatUtcHHMM, isBackendHealthy } from "@/types/aerotwin";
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
    <div className="luxury-panel flex h-full w-full flex-col items-center justify-center gap-3">
      <div className="relative flex h-12 w-12 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full border border-copper/40" />
        <Plane className="h-5 w-5 text-copper" />
      </div>
      <p className="eyebrow text-[10px] text-ink-muted">
        Initializing 3D airspace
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
  const [dataAsOf, setDataAsOf] = useState<string | null>(null);
  const [lastGoodDataAt, setLastGoodDataAt] = useState<string | null>(null);

  const [provider, setProvider] = useState<LLMProvider>("gemini");
  const [apiKey, setApiKey] = useState<string>("");
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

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
        const ts: string | null =
          flightsJson.data_as_of ??
          list[0]?.fetched_at ??
          list[0]?.updated_at ??
          healthJson.data_as_of ??
          healthJson.etl?.last_run ??
          null;
        if (ts) {
          setDataAsOf(ts);
          if (list.length > 0) setLastGoodDataAt(ts);
        }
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
      setSyncMessage("Synced");
      await fetchTelemetry();
    } catch {
      setSyncMessage("Sync failed");
      setBackendOffline(true);
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncMessage(null), 4000);
    }
  };

  const etlStatus = String(health?.etl?.status ?? "");
  const ingestionFailed =
    etlStatus.startsWith("db_error") || etlStatus === "error";
  const dataUnavailable = backendOffline || ingestionFailed;
  const lastGoodUtc = formatUtcHHMM(lastGoodDataAt ?? dataAsOf);
  const online = !backendOffline && isBackendHealthy(health);

  return (
    <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-canvas text-ink-primary lg:h-screen lg:overflow-hidden">
      {/* Clean Executive Header */}
      <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface/90 px-3 backdrop-blur-xl sm:gap-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <Link href="/" className="group flex items-center gap-2.5">
            <BrandMark className="h-8 w-8" />
            <Wordmark />
          </Link>
          <span className="hidden h-4 w-px bg-border-strong sm:block" />
          <span className="hidden eyebrow text-[11px] text-ink-muted sm:block">
            Command Center
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Connection Status */}
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.1em] ${
              online
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                : "border-rose-500/30 bg-rose-500/10 text-rose-500"
            }`}
          >
            {online ? (
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {online ? "Connected" : "Offline"}
            </span>
          </span>

          {syncMessage && (
            <span className="hidden font-mono text-xs text-copper md:inline">
              {syncMessage}
            </span>
          )}

          <button
            type="button"
            onClick={handleTriggerEtl}
            disabled={isSyncing}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2.5 font-mono text-[11px] uppercase tracking-[0.1em] text-ink-secondary transition hover:border-copper/50 hover:text-copper disabled:opacity-50"
            title="Refresh live telemetry"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
            <span className="hidden md:inline">
              {isSyncing ? "Syncing" : "Sync"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowKeyModal(true)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[11px] uppercase tracking-[0.1em] transition ${
              apiKey
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                : "border-border-subtle bg-surface text-ink-secondary hover:border-copper/50 hover:text-copper"
            }`}
            title="Configure LLM API Key"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {apiKey ? provider : "API Key"}
            </span>
          </button>

          <ThemeToggle />

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink-secondary transition hover:border-copper/50 hover:text-copper"
            title="How to use"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          <Link
            href="/"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink-secondary transition hover:border-border-strong hover:text-ink-primary"
            title="Back to landing page"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </div>
      </header>

      {/* Offline / Ingestion Failure Banner */}
      {dataUnavailable && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-rose-500/25 bg-rose-500/10 px-4 py-2">
          <p className="flex items-center gap-2 font-mono text-xs text-rose-500">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span className="break-all">
              {lastGoodUtc
                ? `Data unavailable — last good data from ${lastGoodUtc}`
                : `Data unavailable — unable to reach telemetry backend at ${API_BASE}`}
            </span>
          </p>
          <button
            type="button"
            onClick={fetchTelemetry}
            className="rounded-md border border-rose-500/35 px-3 py-1 font-mono text-xs text-rose-500 transition hover:bg-rose-500/15"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Command Grid */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-2.5 sm:gap-3.5 sm:p-3.5 lg:grid-cols-12">
        <section className="flex min-h-0 flex-col gap-3 sm:gap-3.5 lg:col-span-8">
          <div className="relative h-[340px] sm:h-[420px] lg:h-auto lg:min-h-0 lg:flex-[1.1]">
            <CesiumGlobe
              flights={flights}
              hazards={hazards}
              globeCommand={globeCommand}
              onSelectFlight={setSelectedFlight}
              dataAsOf={dataAsOf}
              isDataUnavailable={dataUnavailable}
            />

            {/* Selected Aircraft Inspector */}
            {selectedFlight && (
              <div className="luxury-glass absolute bottom-3 right-3 z-20 w-[230px] animate-slide-in p-3.5 shadow-luxury sm:w-[270px]">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="eyebrow flex items-center gap-1.5 text-[10px] text-copper">
                      <Plane className="h-3 w-3" /> Selected Flight
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[8.5px] font-medium text-amber-600 dark:text-amber-400">
                        Projected position
                      </span>
                    </p>
                    <p className="mt-1 truncate font-serif text-xl font-medium text-ink-primary">
                      {(selectedFlight.callsign || selectedFlight.icao24).trim()}
                    </p>
                    <p className="truncate font-mono text-[11px] text-ink-muted">
                      {selectedFlight.origin_country || "Unknown"} ·{" "}
                      {selectedFlight.icao24}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedFlight(null)}
                    className="rounded-md p-1 text-ink-muted transition hover:bg-elevated hover:text-ink-primary"
                    title="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border-subtle pt-2.5">
                  <div>
                    <p className="eyebrow text-[9.5px] text-ink-muted">Alt</p>
                    <p className="font-mono text-xs font-semibold text-ink-primary">
                      {selectedFlight.baro_altitude != null
                        ? `${Math.round(selectedFlight.baro_altitude * FT_PER_M).toLocaleString()} ft`
                        : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="eyebrow text-[9.5px] text-ink-muted">Spd</p>
                    <p className="font-mono text-xs font-semibold text-ink-primary">
                      {selectedFlight.velocity != null
                        ? `${Math.round(selectedFlight.velocity * KTS_PER_MS)} kt`
                        : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="eyebrow text-[9.5px] text-ink-muted">Hdg</p>
                    <p className="font-mono text-xs font-semibold text-ink-primary">
                      {selectedFlight.true_track != null
                        ? `${Math.round(selectedFlight.true_track)}°`
                        : "—"}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="min-h-[380px] lg:min-h-0 lg:flex-1">
            <AnalyticsDashboard
              flights={flights}
              hazards={hazards}
              health={health}
              chartConfig={chartConfig}
              lastSync={lastSync}
              dataAsOf={dataAsOf}
              onClearChart={() => setChartConfig(null)}
            />
          </div>
        </section>

        <aside className="h-[540px] sm:h-[600px] lg:col-span-4 lg:h-auto lg:min-h-0">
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

      {/* API Settings Modal */}
      {showKeyModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md">
          <button
            type="button"
            aria-label="Close settings"
            onClick={() => setShowKeyModal(false)}
            className="absolute inset-0 cursor-default"
          />
          <div className="relative z-10 w-full max-w-md animate-slide-in rounded-2xl border border-border-strong bg-surface p-6 shadow-luxury">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow text-copper">Session Credentials</p>
                <h3 className="mt-1 font-serif text-xl font-medium tracking-tight text-ink-primary">
                  Model Access
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="rounded-lg border border-border-subtle p-1.5 text-ink-muted transition hover:text-ink-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5">
              <p className="eyebrow text-[10px] text-ink-muted">
                Primary Provider
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                {(
                  [
                    { id: "gemini" as LLMProvider, label: "Gemini", note: "Primary" },
                    { id: "groq" as LLMProvider, label: "Groq", note: "Fallback" },
                  ]
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleProviderChange(option.id)}
                    className={`rounded-xl border px-3.5 py-2.5 text-left transition ${
                      provider === option.id
                        ? "border-copper bg-copper-soft"
                        : "border-border-subtle bg-elevated/45 hover:border-border-strong"
                    }`}
                  >
                    <span className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-ink-primary">
                        {option.label}
                      </span>
                      {provider === option.id && (
                        <Check className="h-4 w-4 text-copper" />
                      )}
                    </span>
                    <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                      {option.note}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <p className="eyebrow text-[10px] text-ink-muted">
                {provider === "gemini" ? "Gemini" : "Groq"} API Key
              </p>
              <div className="relative mt-2">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => handleApiKeyChange(e.target.value)}
                  placeholder="Paste key — browser session only"
                  className="w-full rounded-xl border border-border-strong bg-elevated/60 px-3.5 py-2.5 pr-10 font-mono text-xs text-ink-primary placeholder:text-ink-muted focus:border-copper focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted transition hover:text-ink-primary"
                  title={showKey ? "Hide key" : "Show key"}
                >
                  {showKey ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="mt-2 flex items-start gap-1.5 font-mono text-[10px] leading-relaxed text-ink-muted">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                Stored in this browser session only. Never written to disk.
              </p>
            </div>

            <div className="mt-4 flex flex-wrap gap-3 border-t border-border-subtle pt-3">
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-copper transition hover:underline"
              >
                Get Gemini key <ArrowUpRight className="h-3 w-3" />
              </a>
              <span className="text-border-strong">·</span>
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-gold transition hover:underline"
              >
                Get Groq key <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {apiKey && (
                <button
                  type="button"
                  onClick={() => handleApiKeyChange("")}
                  className="rounded-lg border border-border-strong px-3.5 py-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-secondary transition hover:text-ink-primary"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="btn-primary !py-2 !px-5 !text-xs"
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
