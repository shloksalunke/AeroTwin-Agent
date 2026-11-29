"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import {
  Activity,
  CloudLightning,
  Gauge,
  Layers,
  Plane,
  Sparkles,
  Table2,
  X,
} from "lucide-react";
import {
  formatUtcHHMM,
  type ChartConfig,
  type Flight,
  type HealthStatus,
  type WeatherHazard,
} from "@/types/aerotwin";

interface AnalyticsDashboardProps {
  flights: Flight[];
  hazards: WeatherHazard[];
  health: HealthStatus | null;
  chartConfig: ChartConfig | null;
  lastSync: string | null;
  dataAsOf?: string | null;
  onClearChart?: () => void;
}

type Tab = "matrix" | "hazards" | "fleet";

const FT_PER_M = 3.28084;
const KTS_PER_MS = 1.94384;
const FPM_PER_MS = 196.85;

// Warm luxury aviation palette (copper, gold, emerald, amber, rose)
const PALETTE = ["#E07A47", "#D4AF63", "#10B981", "#F59E0B", "#E55B5B", "#9A7432"];

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: "var(--bg-surface)",
  border: "1px solid var(--border-strong)",
  borderRadius: 12,
  fontSize: 12,
  color: "var(--text-primary)",
  fontFamily: "var(--font-mono), monospace",
  boxShadow: "0 16px 36px -18px var(--shadow-color)",
};

const AXIS_TICK = { fill: "var(--text-muted)", fontSize: 11 };

const ALT_BANDS = [
  { label: "GND", min: -1, max: 1 },
  { label: "0-10k", min: 1, max: 10_000 },
  { label: "10-20k", min: 10_000, max: 20_000 },
  { label: "20-30k", min: 20_000, max: 30_000 },
  { label: "30-40k", min: 30_000, max: 40_000 },
  { label: "40k+", min: 40_000, max: Infinity },
];

function toFt(m: number | null | undefined): number | null {
  return typeof m === "number" && Number.isFinite(m)
    ? Math.round(m * FT_PER_M)
    : null;
}

function toKts(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v)
    ? Math.round(v * KTS_PER_MS)
    : null;
}

function pretty(raw?: string): string {
  if (!raw) return "Generated Visualization";
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  tone = "copper",
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  sub?: string;
  tone?: "copper" | "gold" | "emerald" | "rose";
}) {
  const toneClass = {
    copper: "text-copper bg-copper-soft border-copper/25",
    gold: "text-gold bg-gold-soft border-gold/25",
    emerald: "text-emerald-500 bg-emerald-500/10 border-emerald-500/25",
    rose: "text-rose-500 bg-rose-500/10 border-rose-500/25",
  }[tone];

  return (
    <div className="flex flex-col justify-between rounded-lg border border-border-subtle bg-elevated/45 px-2.5 py-1.5 transition hover:border-border-strong">
      <div className="flex items-center justify-between gap-1.5">
        <span className="eyebrow text-[9.5px] text-ink-muted">{label}</span>
        <span
          className={`flex h-5 w-5 items-center justify-center rounded-md border ${toneClass}`}
        >
          <Icon className="h-3 w-3" strokeWidth={1.8} />
        </span>
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-1.5">
        <p className="font-serif text-lg font-semibold leading-none tracking-tight text-ink-primary">
          {value}
        </p>
        {sub && (
          <span className="truncate font-mono text-[10px] text-ink-muted">
            {sub}
          </span>
        )}
      </div>
    </div>
  );
}

function AiChart({ config }: { config: ChartConfig }) {
  const type = config.chartConfig?.type || config.chartType || "bar";
  const xKey = config.chartConfig?.xAxisKey || config.xKey || "name";

  const keys = useMemo(() => {
    if (config.chartConfig?.keys?.length) return config.chartConfig.keys;
    if (config.yKey) return [config.yKey];
    const sample = config.data[0];
    if (!sample) return ["value"];
    return Object.keys(sample).filter(
      (k) => k !== xKey && typeof sample[k] === "number"
    );
  }, [config, xKey]);

  const colorFor = (key: string, i: number): string => {
    const mapped = config.chartConfig?.colors?.[key];
    if (mapped) return mapped;
    if (Array.isArray(config.colors)) return config.colors[i % config.colors.length];
    if (config.colors && !Array.isArray(config.colors) && config.colors[key])
      return config.colors[key];
    return PALETTE[i % PALETTE.length];
  };

  return (
    <ResponsiveContainer width="100%" height="100%">
      {type === "line" ? (
        <LineChart data={config.data} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} stroke="var(--border-subtle)" />
          <YAxis tick={AXIS_TICK} stroke="var(--border-subtle)" />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          {keys.map((k, i) => (
            <Line
              key={k}
              type="monotone"
              dataKey={k}
              stroke={colorFor(k, i)}
              strokeWidth={2.2}
              dot={{ r: 3, fill: colorFor(k, i) }}
            />
          ))}
        </LineChart>
      ) : type === "area" ? (
        <AreaChart data={config.data} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} stroke="var(--border-subtle)" />
          <YAxis tick={AXIS_TICK} stroke="var(--border-subtle)" />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          {keys.map((k, i) => (
            <Area
              key={k}
              type="monotone"
              dataKey={k}
              stroke={colorFor(k, i)}
              fill={colorFor(k, i)}
              fillOpacity={0.18}
              strokeWidth={2}
            />
          ))}
        </AreaChart>
      ) : type === "scatter" ? (
        <ScatterChart margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
          <XAxis dataKey={xKey} name={xKey} tick={AXIS_TICK} stroke="var(--border-subtle)" />
          <YAxis
            dataKey={keys[0]}
            name={keys[0]}
            tick={AXIS_TICK}
            stroke="var(--border-subtle)"
          />
          <ZAxis range={[45, 160]} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Scatter data={config.data} fill={colorFor(keys[0], 0)} />
        </ScatterChart>
      ) : (
        <BarChart data={config.data} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} stroke="var(--border-subtle)" />
          <YAxis tick={AXIS_TICK} stroke="var(--border-subtle)" />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          {keys.map((k, i) => (
            <Bar
              key={k}
              dataKey={k}
              fill={colorFor(k, i)}
              radius={[6, 6, 0, 0]}
              maxBarSize={42}
            />
          ))}
        </BarChart>
      )}
    </ResponsiveContainer>
  );
}

export default function AnalyticsDashboard({
  flights,
  hazards,
  chartConfig,
  lastSync,
  dataAsOf,
  onClearChart,
}: AnalyticsDashboardProps) {
  const [tab, setTab] = useState<Tab>("matrix");

  const stats = useMemo(() => {
    const airborne = flights.filter((f) => !f.on_ground);
    const alts = airborne
      .map((f) => toFt(f.baro_altitude))
      .filter((v): v is number => v !== null && v > 0);
    const speeds = airborne
      .map((f) => toKts(f.velocity))
      .filter((v): v is number => v !== null && v > 0);

    const avgAltFt = alts.length
      ? Math.round(alts.reduce((a, b) => a + b, 0) / alts.length)
      : 0;
    const avgSpdKts = speeds.length
      ? Math.round(speeds.reduce((a, b) => a + b, 0) / speeds.length)
      : 0;
    const severeCount = hazards.filter(
      (h) => (h.severity || "").toUpperCase() === "SEV"
    ).length;

    return {
      total: flights.length,
      airborne: airborne.length,
      ground: flights.length - airborne.length,
      avgAltFt,
      avgSpdKts,
      hazardCount: hazards.length,
      severeCount,
    };
  }, [flights, hazards]);

  const altitudeData = useMemo(() => {
    return ALT_BANDS.map((band) => {
      const count = flights.filter((f) => {
        if (band.label === "GND") return f.on_ground;
        if (f.on_ground) return false;
        const ft = toFt(f.baro_altitude) ?? 0;
        return ft >= band.min && ft < band.max;
      }).length;
      return { band: band.label, flights: count };
    });
  }, [flights]);

  const topCorridors = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of flights) {
      const c = (f.origin_country || "Unknown").trim();
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const max = sorted[0]?.[1] || 1;
    return sorted.map(([country, count]) => ({
      country,
      count,
      pct: Math.round((count / max) * 100),
    }));
  }, [flights]);

  const hazardBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of hazards) {
      const key = `${h.hazard_type || "WX"} (${(h.severity || "MOD").toUpperCase()})`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [hazards]);

  const sortedFleet = useMemo(() => {
    return [...flights]
      .sort((a, b) => (b.baro_altitude ?? 0) - (a.baro_altitude ?? 0))
      .slice(0, 40);
  }, [flights]);

  return (
    <div className="luxury-panel flex h-full flex-col overflow-hidden">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-copper" strokeWidth={1.8} />
          <span className="font-serif text-[17px] font-medium text-ink-primary">
            Telemetry Matrix
          </span>
          {lastSync && (
            <span className="hidden font-mono text-[11px] text-ink-muted sm:inline">
              · {lastSync}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-border-subtle bg-elevated/60 p-0.5">
          {!chartConfig &&
            (
              [
                { id: "matrix" as Tab, label: "Matrix", icon: Activity },
                { id: "hazards" as Tab, label: "Hazards", icon: CloudLightning },
                { id: "fleet" as Tab, label: "Fleet", icon: Table2 },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.1em] transition ${
                  tab === item.id
                    ? "bg-surface text-copper shadow-sm"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <item.icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            ))}

          {chartConfig && (
            <div className="flex items-center gap-2 px-2 py-0.5">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-copper">
                <Sparkles className="h-3 w-3" />
                {pretty(chartConfig.title || chartConfig.chartConfig?.metric)}
              </span>
              {onClearChart && (
                <button
                  type="button"
                  onClick={onClearChart}
                  className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-2 py-0.5 font-mono text-[10px] text-ink-secondary transition hover:border-copper hover:text-copper"
                >
                  <X className="h-3 w-3" />
                  Matrix
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* KPI Matrix Strip */}
      <div className="grid grid-cols-2 gap-2 border-b border-border-subtle px-3.5 py-2 sm:grid-cols-4">
        <KpiCard
          icon={Plane}
          label="Airborne"
          value={stats.airborne.toLocaleString()}
          sub={`${stats.ground} gnd`}
          tone="copper"
        />
        <KpiCard
          icon={Activity}
          label="Mean Cruise"
          value={stats.avgAltFt ? `FL${Math.round(stats.avgAltFt / 100)}` : "—"}
          sub={stats.avgAltFt ? `${stats.avgAltFt.toLocaleString()} ft` : undefined}
          tone="gold"
        />
        <KpiCard
          icon={Gauge}
          label="Mean Speed"
          value={stats.avgSpdKts ? `${stats.avgSpdKts} kts` : "—"}
          sub="groundspeed"
          tone="emerald"
        />
        <KpiCard
          icon={CloudLightning}
          label="SIGMETs"
          value={stats.hazardCount.toString()}
          sub={stats.severeCount ? `${stats.severeCount} severe` : "nominal"}
          tone={stats.severeCount > 0 ? "rose" : "gold"}
        />
      </div>

      {/* Main Content Area */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {chartConfig ? (
          <div className="flex h-full min-h-[190px] flex-col rounded-xl border border-border-subtle bg-elevated/25 p-3">
            <div className="min-h-0 flex-1">
              <AiChart config={chartConfig} />
            </div>
            {(chartConfig.data_as_of || dataAsOf) && (
              <p className="mt-1.5 text-right font-mono text-[10px] text-ink-muted">
                as of {formatUtcHHMM(chartConfig.data_as_of ?? dataAsOf) ?? "—"}
              </p>
            )}
          </div>
        ) : tab === "matrix" ? (
          <div className="grid h-full min-h-[185px] grid-cols-1 gap-3.5 md:grid-cols-12">
            {/* Altitude Distribution */}
            <div className="flex min-h-[185px] flex-col rounded-xl border border-border-subtle bg-elevated/30 p-3.5 md:col-span-7">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[13px] font-semibold text-ink-primary">
                  Altitude Band Matrix
                </p>
                <span className="eyebrow text-[10px] text-ink-muted">
                  {dataAsOf ? `as of ${formatUtcHHMM(dataAsOf)}` : "Flight count"}
                </span>
              </div>
              <div className="min-h-0 flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={altitudeData}
                    margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border-subtle)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="band"
                      tick={AXIS_TICK}
                      stroke="var(--border-subtle)"
                    />
                    <YAxis tick={AXIS_TICK} stroke="var(--border-subtle)" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="flights" radius={[6, 6, 0, 0]} maxBarSize={36}>
                      {altitudeData.map((_, idx) => (
                        <Cell
                          key={idx}
                          fill={idx >= 4 ? "#E07A47" : idx >= 2 ? "#D4AF63" : "#9A7432"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Top Origin Corridors */}
            <div className="flex min-h-[185px] flex-col justify-between rounded-xl border border-border-subtle bg-elevated/30 p-3.5 md:col-span-5">
              <div className="mb-2.5 flex items-center justify-between">
                <p className="text-[13px] font-semibold text-ink-primary">
                  Top Airspace Corridors
                </p>
                <span className="eyebrow text-[10px] text-ink-muted">
                  By registry
                </span>
              </div>
              <div className="space-y-2.5 overflow-y-auto pr-1">
                {topCorridors.length === 0 ? (
                  <p className="py-8 text-center font-mono text-xs text-ink-muted">
                    Awaiting telemetry…
                  </p>
                ) : (
                  topCorridors.map((c) => (
                    <div key={c.country} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="truncate font-medium text-ink-secondary">
                          {c.country}
                        </span>
                        <span className="font-mono text-xs font-semibold text-ink-primary">
                          {c.count}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-border-subtle">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-copper to-gold transition-all duration-500"
                          style={{ width: `${c.pct}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : tab === "hazards" ? (
          <div className="grid h-full min-h-[185px] grid-cols-1 gap-3.5 md:grid-cols-12">
            <div className="flex min-h-[170px] flex-col rounded-xl border border-border-subtle bg-elevated/30 p-3 md:col-span-5">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold text-ink-primary">
                  Hazard Severity Split
                </p>
                {dataAsOf && (
                  <span className="font-mono text-[10px] text-ink-muted">
                    as of {formatUtcHHMM(dataAsOf)}
                  </span>
                )}
              </div>
              <div className="min-h-0 flex-1">
                {hazardBreakdown.length === 0 ? (
                  <p className="py-10 text-center font-mono text-xs text-ink-muted">
                    No active SIGMETs
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={hazardBreakdown}
                      margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border-subtle)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="name"
                        tick={AXIS_TICK}
                        stroke="var(--border-subtle)"
                      />
                      <YAxis tick={AXIS_TICK} stroke="var(--border-subtle)" />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Bar
                        dataKey="count"
                        fill="#E55B5B"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2 overflow-y-auto md:col-span-7">
              {hazards.slice(0, 12).map((h) => {
                const isSev = (h.severity || "").toUpperCase() === "SEV";
                return (
                  <div
                    key={h.hazard_id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-elevated/35 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-semibold text-ink-primary">
                        {h.hazard_id} · {h.hazard_type}
                      </p>
                      <p className="truncate font-mono text-[10.5px] text-ink-muted">
                        FL{Math.round((h.min_alt_ft ?? 0) / 100)}–FL
                        {Math.round((h.max_alt_ft ?? 45000) / 100)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        isSev
                          ? "border-rose-500/30 bg-rose-500/10 text-rose-500"
                          : "border-gold/30 bg-gold-soft text-gold"
                      }`}
                    >
                      {h.severity || "MOD"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="h-full overflow-auto rounded-xl border border-border-subtle">
            <table className="w-full text-left">
              <thead className="sticky top-0 border-b border-border-subtle bg-elevated/90 backdrop-blur">
                <tr>
                  <th className="px-3 py-2 eyebrow text-[9.5px] text-ink-muted">
                    Callsign
                  </th>
                  <th className="px-3 py-2 eyebrow text-[9.5px] text-ink-muted">
                    Origin
                  </th>
                  <th className="px-3 py-2 eyebrow text-[9.5px] text-ink-muted">
                    Altitude
                  </th>
                  <th className="px-3 py-2 eyebrow text-[9.5px] text-ink-muted">
                    Speed
                  </th>
                  <th className="px-3 py-2 eyebrow text-[9.5px] text-ink-muted">
                    V/S
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {sortedFleet.map((f) => {
                  const ft = toFt(f.baro_altitude);
                  const kts = toKts(f.velocity);
                  const fpm =
                    f.vertical_rate != null
                      ? Math.round(f.vertical_rate * FPM_PER_MS)
                      : null;
                  return (
                    <tr
                      key={f.icao24}
                      className="transition hover:bg-elevated/40"
                    >
                      <td className="px-3 py-2 font-mono font-semibold text-ink-primary">
                        {(f.callsign || f.icao24).trim()}
                      </td>
                      <td className="px-3 py-2 text-ink-secondary">
                        {f.origin_country || "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-ink-primary">
                        {f.on_ground
                          ? "GND"
                          : ft != null
                          ? `FL${Math.round(ft / 100)}`
                          : "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-ink-secondary">
                        {kts != null ? `${kts} kt` : "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-ink-muted">
                        {fpm != null ? `${fpm > 0 ? "+" : ""}${fpm}` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
