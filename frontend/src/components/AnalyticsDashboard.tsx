"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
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
  ArrowUpRight,
  CloudLightning,
  Gauge,
  Plane,
  Sparkles,
  Table2,
} from "lucide-react";
import type {
  ChartConfig,
  Flight,
  HealthStatus,
  WeatherHazard,
} from "@/types/aerotwin";

interface AnalyticsDashboardProps {
  flights: Flight[];
  hazards: WeatherHazard[];
  health: HealthStatus | null;
  chartConfig: ChartConfig | null;
  lastSync: string | null;
  onClearChart?: () => void;
}

type Tab = "overview" | "profile" | "fleet";

const FT_PER_M = 3.28084;
const KTS_PER_MS = 1.94384;

const PALETTE = ["#22d3ee", "#7dd3fc", "#8b7cf6", "#f5b84a", "#34d399", "#f87171"];

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: "#070b14",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 10,
  fontSize: 11,
  color: "#e8eef9",
  fontFamily: "var(--font-jetbrains-mono), monospace",
  boxShadow: "0 20px 40px -24px rgba(0,0,0,0.9)",
};

const AXIS_TICK = { fill: "#7f93ae", fontSize: 10 };

const ALT_BANDS = [
  { label: "Ground", min: -1, max: 1 },
  { label: "0–10k", min: 1, max: 10_000 },
  { label: "10–20k", min: 10_000, max: 20_000 },
  { label: "20–30k", min: 20_000, max: 30_000 },
  { label: "30–40k", min: 30_000, max: 40_000 },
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
  if (!raw) return "Generated chart";
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function Stat({
  icon: Icon,
  label,
  value,
  hint,
  tone = "jet",
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  hint?: string;
  tone?: "jet" | "ember" | "agent" | "emerald";
}) {
  const toneClass = {
    jet: "text-jet",
    ember: "text-ember",
    agent: "text-agent",
    emerald: "text-emerald-400",
  }[tone];

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[8.5px] uppercase tracking-[0.18em] text-slate-500">
          {label}
        </p>
        <Icon className={`h-3.5 w-3.5 ${toneClass}`} strokeWidth={1.8} />
      </div>
      <p className="mt-1.5 font-display text-[19px] font-semibold leading-none tracking-tight text-white">
        {value}
      </p>
      {hint && (
        <p className="mt-1 font-mono text-[9px] text-slate-500">{hint}</p>
      )}
    </div>
  );
}

function ChartFrame({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[160px] min-w-0 flex-col rounded-xl border border-white/[0.06] bg-white/[0.015] p-3">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <p className="truncate text-[11.5px] font-medium text-slate-200">{title}</p>
        {meta && (
          <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-slate-600">
            {meta}
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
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
        <LineChart data={config.data} margin={{ top: 8, right: 14, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#16233a" vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} stroke="#1b2a40" />
          <YAxis tick={AXIS_TICK} stroke="#1b2a40" />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ stroke: "#2b3f5c" }} />
          {keys.map((key, i) => (
            <Line
              key={key}
              type="monotone"
              dataKey={key}
              stroke={colorFor(key, i)}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          ))}
        </LineChart>
      ) : type === "area" ? (
        <AreaChart data={config.data} margin={{ top: 8, right: 14, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="aiArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#22d3ee" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#16233a" vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} stroke="#1b2a40" />
          <YAxis tick={AXIS_TICK} stroke="#1b2a40" />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ stroke: "#2b3f5c" }} />
          {keys.map((key, i) => (
            <Area
              key={key}
              type="monotone"
              dataKey={key}
              stroke={colorFor(key, i)}
              fill="url(#aiArea)"
              strokeWidth={2}
            />
          ))}
        </AreaChart>
      ) : type === "scatter" ? (
        <ScatterChart margin={{ top: 8, right: 14, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#16233a" />
          <XAxis type="number" dataKey="x" tick={AXIS_TICK} stroke="#1b2a40" />
          <YAxis type="number" dataKey="y" tick={AXIS_TICK} stroke="#1b2a40" />
          <ZAxis range={[50, 160]} />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ strokeDasharray: "3 3" }} />
          <Scatter data={config.data} fill="#22d3ee" fillOpacity={0.65} />
        </ScatterChart>
      ) : (
        <BarChart data={config.data} margin={{ top: 8, right: 14, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#16233a" vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} stroke="#1b2a40" interval={0} />
          <YAxis tick={AXIS_TICK} stroke="#1b2a40" />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
          {keys.map((key, i) => (
            <Bar key={key} dataKey={key} fill={colorFor(key, i)} radius={[4, 4, 0, 0]} />
          ))}
        </BarChart>
      )}
    </ResponsiveContainer>
  );
}

export default function AnalyticsDashboard({
  flights,
  hazards,
  health,
  chartConfig,
  lastSync,
  onClearChart,
}: AnalyticsDashboardProps) {
  const [tab, setTab] = useState<Tab>("overview");

  const airborne = useMemo(
    () => flights.filter((f) => !f.on_ground),
    [flights]
  );

  const avgAltitude = useMemo(() => {
    const alts = airborne
      .map((f) => toFt(f.baro_altitude))
      .filter((v): v is number => v != null && v > 0);
    if (!alts.length) return null;
    return Math.round(alts.reduce((a, b) => a + b, 0) / alts.length);
  }, [airborne]);

  const severeCount = useMemo(
    () => hazards.filter((h) => h.severity?.toUpperCase() === "SEV").length,
    [hazards]
  );

  const regionData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of flights) {
      const key = f.origin_country || "Unknown";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
    const top = sorted.slice(0, 6);
    const rest = sorted.slice(6).reduce((sum, row) => sum + row.count, 0);
    return rest > 0 ? [...top, { name: "Other", count: rest }] : top;
  }, [flights]);

  const altitudeData = useMemo(
    () =>
      ALT_BANDS.map((band) => ({
        band: band.label,
        aircraft: airborne.filter((f) => {
          const alt = toFt(f.baro_altitude) ?? 0;
          return alt >= band.min && alt < band.max;
        }).length,
      })),
    [airborne]
  );

  const scatterData = useMemo(
    () =>
      airborne
        .map((f) => ({
          speed: toKts(f.velocity),
          alt: toFt(f.baro_altitude),
          callsign: (f.callsign || f.icao24).trim(),
        }))
        .filter(
          (d): d is { speed: number; alt: number; callsign: string } =>
            d.speed != null && d.alt != null && d.alt > 0
        )
        .slice(0, 500),
    [airborne]
  );

  const severityRows = useMemo(() => {
    const bucket = (code: string) =>
      hazards.filter((h) => h.severity?.toUpperCase() === code).length;
    return [
      { label: "Severe", count: bucket("SEV"), color: "#f87171" },
      { label: "Moderate", count: bucket("MOD"), color: "#f5b84a" },
      { label: "Light", count: bucket("LGT"), color: "#22d3ee" },
    ];
  }, [hazards]);

  const maxSeverity = Math.max(1, ...severityRows.map((r) => r.count));
  const etlLastRun = health?.etl?.last_run
    ? new Date(health.etl.last_run).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const tabs: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "profile", label: "Profile", icon: Gauge },
    { id: "fleet", label: "Fleet", icon: Table2 },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col rounded-2xl border border-white/[0.07] bg-ink-900/60 p-3.5 backdrop-blur-sm">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-jet" strokeWidth={1.8} />
          <h2 className="font-display text-[13px] font-semibold tracking-tight text-white">
            Airspace analytics
          </h2>
          <span className="hidden font-mono text-[9px] uppercase tracking-[0.16em] text-slate-600 sm:inline">
            {lastSync ? `sync ${lastSync}` : etlLastRun ? `etl ${etlLastRun}` : "standby"}
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-white/[0.02] p-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] transition ${
                tab === t.id
                  ? "bg-jet/15 text-jet"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <t.icon className="h-3 w-3" />
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Overview */}
      {tab === "overview" && (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 pt-3">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Stat
              icon={Plane}
              label="Aircraft"
              value={flights.length.toLocaleString()}
              hint={`${airborne.length} airborne`}
            />
            <Stat
              icon={Gauge}
              label="Avg altitude"
              value={avgAltitude != null ? `${avgAltitude.toLocaleString()} ft` : "—"}
              hint="airborne mean"
              tone="emerald"
            />
            <Stat
              icon={CloudLightning}
              label="SIGMETs"
              value={String(hazards.length)}
              hint={`${severeCount} severe`}
              tone="ember"
            />
            <Stat
              icon={ArrowUpRight}
              label="Top region"
              value={regionData[0]?.name ?? "—"}
              hint={regionData[0] ? `${regionData[0].count} aircraft` : "no contacts"}
              tone="agent"
            />
          </div>

          <div className="grid min-h-0 flex-1 gap-2.5 lg:grid-cols-[1.4fr_1fr]">
            {chartConfig ? (
              <ChartFrame
                title={chartConfig.title || pretty(chartConfig.chartConfig?.metric)}
                meta="agent chart"
              >
                <div className="relative h-full min-h-[130px]">
                  <AiChart config={chartConfig} />
                  {onClearChart && (
                    <button
                      type="button"
                      onClick={onClearChart}
                      className="absolute -top-0.5 right-0 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-slate-500 transition hover:border-white/25 hover:text-slate-200"
                    >
                      reset
                    </button>
                  )}
                </div>
              </ChartFrame>
            ) : (
              <ChartFrame title="Traffic by region" meta={`${flights.length} contacts`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={regionData}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 0, bottom: 0 }}
                    barCategoryGap={8}
                  >
                    <defs>
                      <linearGradient id="regionFill" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.3} />
                        <stop offset="100%" stopColor="#7dd3fc" stopOpacity={0.95} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid horizontal={false} stroke="#16233a" />
                    <XAxis type="number" hide />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={82}
                      tick={{ fill: "#8fa3bf", fontSize: 9.5 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      cursor={{ fill: "rgba(255,255,255,0.03)" }}
                    />
                    <Bar dataKey="count" fill="url(#regionFill)" radius={[0, 4, 4, 0]} barSize={9} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartFrame>
            )}

            <ChartFrame title="Hazard severity" meta={`${hazards.length} active`}>
              <div className="flex h-full flex-col justify-center gap-3 px-0.5">
                {severityRows.map((row) => (
                  <div key={row.label}>
                    <div className="flex items-baseline justify-between">
                      <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-slate-500">
                        {row.label}
                      </span>
                      <span className="font-mono text-[11px] text-slate-200">
                        {row.count}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(4, (row.count / maxSeverity) * 100)}%`,
                          backgroundColor: row.color,
                          opacity: row.count === 0 ? 0.25 : 1,
                        }}
                      />
                    </div>
                  </div>
                ))}
                {hazards.length === 0 && (
                  <p className="text-center font-mono text-[9.5px] uppercase tracking-[0.14em] text-slate-600">
                    no active sigmets
                  </p>
                )}
              </div>
            </ChartFrame>
          </div>
        </div>
      )}

      {/* Profile */}
      {tab === "profile" && (
        <div className="grid min-h-0 flex-1 gap-2.5 pt-3 lg:grid-cols-2">
          <ChartFrame title="Altitude vs ground speed" meta={`${scatterData.length} aircraft`}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#16233a" />
                <XAxis
                  type="number"
                  dataKey="speed"
                  name="Speed"
                  unit=" kt"
                  domain={[0, 620]}
                  tick={AXIS_TICK}
                  stroke="#1b2a40"
                />
                <YAxis
                  type="number"
                  dataKey="alt"
                  name="Altitude"
                  unit=" ft"
                  tick={AXIS_TICK}
                  stroke="#1b2a40"
                />
                <ZAxis range={[26, 90]} />
                <Tooltip
                  cursor={{ strokeDasharray: "3 3", stroke: "#2b3f5c" }}
                  contentStyle={TOOLTIP_STYLE}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const point = payload[0].payload as {
                      callsign: string;
                      speed: number;
                      alt: number;
                    };
                    return (
                      <div style={TOOLTIP_STYLE} className="px-2.5 py-2">
                        <p className="text-ice">{point.callsign}</p>
                        <p>
                          {point.alt.toLocaleString()} ft · {point.speed} kt
                        </p>
                      </div>
                    );
                  }}
                />
                <Scatter data={scatterData} fill="#22d3ee" fillOpacity={0.5} />
              </ScatterChart>
            </ResponsiveContainer>
          </ChartFrame>

          <ChartFrame title="Altitude distribution" meta="airborne">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={altitudeData}
                margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="altFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f5b84a" stopOpacity={0.4} />
                    <stop offset="100%" stopColor="#f5b84a" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#16233a" vertical={false} />
                <XAxis dataKey="band" tick={AXIS_TICK} stroke="#1b2a40" />
                <YAxis tick={AXIS_TICK} stroke="#1b2a40" />
                <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ stroke: "#2b3f5c" }} />
                <Area
                  type="monotone"
                  dataKey="aircraft"
                  stroke="#f5b84a"
                  strokeWidth={2}
                  fill="url(#altFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </ChartFrame>
        </div>
      )}

      {/* Fleet */}
      {tab === "fleet" && (
        <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-white/[0.06] pt-0.5">
          <table className="w-full min-w-[540px] border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-ink-900/95 backdrop-blur">
              <tr className="font-mono text-[8.5px] uppercase tracking-[0.16em] text-slate-500">
                <th className="px-3 py-2 font-normal">Callsign</th>
                <th className="px-3 py-2 font-normal">Region</th>
                <th className="px-3 py-2 text-right font-normal">Alt ft</th>
                <th className="px-3 py-2 text-right font-normal">Kts</th>
                <th className="px-3 py-2 text-right font-normal">Hdg</th>
                <th className="px-3 py-2 text-right font-normal">State</th>
              </tr>
            </thead>
            <tbody>
              {flights.slice(0, 60).map((f) => (
                <tr
                  key={f.icao24}
                  className="border-t border-white/[0.04] transition hover:bg-white/[0.025]"
                >
                  <td className="px-3 py-1.5 font-mono text-[10.5px] text-ice">
                    {(f.callsign || f.icao24).trim()}
                  </td>
                  <td className="max-w-[140px] truncate px-3 py-1.5 text-[11px] text-slate-400">
                    {f.origin_country || "Unknown"}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-[10.5px] text-slate-200">
                    {toFt(f.baro_altitude)?.toLocaleString() ?? "—"}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-[10.5px] text-slate-200">
                    {toKts(f.velocity) ?? "—"}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-[10.5px] text-slate-400">
                    {f.true_track != null ? `${Math.round(f.true_track)}°` : "—"}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.12em] ${
                        f.on_ground
                          ? "bg-white/[0.05] text-slate-500"
                          : "bg-emerald-400/10 text-emerald-300"
                      }`}
                    >
                      <span
                        className={`h-1 w-1 rounded-full ${
                          f.on_ground ? "bg-slate-500" : "bg-emerald-400"
                        }`}
                      />
                      {f.on_ground ? "gnd" : "air"}
                    </span>
                  </td>
                </tr>
              ))}
              {flights.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center">
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-600">
                      no telemetry — trigger a sync
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer hint */}
      {tab === "overview" && chartConfig && (
        <p className="mt-2 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-agent/70">
          <Sparkles className="h-2.5 w-2.5" /> chart generated by the agent
        </p>
      )}
    </div>
  );
}
