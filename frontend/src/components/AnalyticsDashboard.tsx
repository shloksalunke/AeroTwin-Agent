"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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
  BarChart3,
  Clock,
  CloudLightning,
  Cpu,
  Plane,
  Table as TableIcon,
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

const DEFAULT_PALETTE = [
  "#22d3ee",
  "#f59e0b",
  "#10b981",
  "#6366f1",
  "#ef4444",
  "#ec4899",
];

function formatTitle(raw?: string): string {
  if (!raw) return "AI Telemetry Visualization";
  return raw
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function AnalyticsDashboard({
  flights,
  hazards,
  health,
  chartConfig,
  lastSync,
  onClearChart,
}: AnalyticsDashboardProps) {
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");

  const airborneCount = useMemo(
    () => flights.filter((f) => !f.on_ground).length,
    [flights]
  );

  const severeStormCount = useMemo(
    () => hazards.filter((h) => h.severity?.toUpperCase() === "SEV").length,
    [hazards]
  );

  // Default fallback chart data computed from live flights when no viz_tool chart is active
  const defaultCountryData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of flights) {
      const country = f.origin_country || "Unknown";
      counts.set(country, (counts.get(country) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, active_flights]) => ({ name, active_flights }))
      .sort((a, b) => b.active_flights - a.active_flights)
      .slice(0, 8);
  }, [flights]);

  const activeChart: ChartConfig = useMemo(() => {
    if (chartConfig && chartConfig.data && chartConfig.data.length > 0) {
      return chartConfig;
    }
    return {
      chartType: "bar",
      title: "Live Traffic by Origin Country",
      data:
        defaultCountryData.length > 0
          ? defaultCountryData
          : [{ name: "No Telemetry", active_flights: 0 }],
      chartConfig: {
        type: "bar",
        keys: ["active_flights"],
        colors: { active_flights: "#22d3ee" },
        xAxisKey: "name",
        metric: "live_traffic_by_country",
      },
    };
  }, [chartConfig, defaultCountryData]);

  // Normalize chart keys & colors across both viz_tool and generic shapes
  const resolvedType =
    activeChart.chartConfig?.type || activeChart.chartType || "bar";
  const resolvedXKey =
    activeChart.chartConfig?.xAxisKey || activeChart.xKey || "name";
  const resolvedKeys = useMemo(() => {
    if (activeChart.chartConfig?.keys && activeChart.chartConfig.keys.length > 0) {
      return activeChart.chartConfig.keys;
    }
    if (activeChart.yKey) return [activeChart.yKey];
    const sample = activeChart.data[0];
    if (!sample) return ["value"];
    return Object.keys(sample).filter(
      (k) => k !== resolvedXKey && typeof sample[k] === "number"
    );
  }, [activeChart, resolvedXKey]);

  const getColorForKey = (key: string, idx: number): string => {
    if (
      activeChart.chartConfig?.colors &&
      activeChart.chartConfig.colors[key]
    ) {
      return activeChart.chartConfig.colors[key];
    }
    if (activeChart.colors) {
      if (Array.isArray(activeChart.colors)) {
        return activeChart.colors[idx % activeChart.colors.length];
      }
      if (activeChart.colors[key]) {
        return activeChart.colors[key];
      }
    }
    return DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
  };

  const chartTitle =
    activeChart.title ||
    formatTitle(activeChart.chartConfig?.metric || "Airspace Analytics");

  const isBackendOnline = health?.status === "ok" || health?.status === "healthy";
  const isSimulation = health?.simulation_mode ?? true;

  return (
    <div className="flex h-full flex-col gap-3 rounded-xl border border-slate-800/90 bg-slate-950/90 p-3.5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
            <span>Active Flights</span>
            <Plane className="h-3.5 w-3.5 text-cyan-400" />
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-lg font-bold text-slate-100">
              {flights.length}
            </span>
            <span className="font-mono text-[10px] text-emerald-400">
              {airborneCount} airborne
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
            <span>Active SIGMETs</span>
            <CloudLightning className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-lg font-bold text-slate-100">
              {hazards.length}
            </span>
            <span
              className={`font-mono text-[10px] ${
                severeStormCount > 0 ? "text-red-400" : "text-slate-400"
              }`}
            >
              {severeStormCount} SEV
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
            <span>Feed Mode</span>
            <Cpu className="h-3.5 w-3.5 text-indigo-400" />
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                !isBackendOnline
                  ? "bg-red-500"
                  : isSimulation
                    ? "bg-amber-400"
                    : "bg-emerald-400"
              }`}
            />
            <span className="font-mono text-xs font-semibold text-slate-200">
              {!isBackendOnline
                ? "OFFLINE"
                : isSimulation
                  ? "SIMULATION"
                  : "LIVE OPENSKY"}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
            <span>Last ETL Sync</span>
            <Clock className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="mt-1 truncate font-mono text-xs font-medium text-slate-200">
            {lastSync || health?.last_etl_sync || "Pending..."}
          </div>
        </div>
      </div>

      {/* Main Chart / Telemetry Table Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-cyan-400" />
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            {viewMode === "chart" ? chartTitle : "Live Aircraft Telemetry"}
          </h3>
          {chartConfig && viewMode === "chart" && (
            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 border border-cyan-500/30">
              AI VIZ_TOOL ({resolvedType.toUpperCase()})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {chartConfig && onClearChart && viewMode === "chart" && (
            <button
              type="button"
              onClick={onClearChart}
              className="rounded border border-slate-700 px-2 py-1 font-mono text-[10px] text-slate-400 hover:border-slate-500 hover:text-slate-200"
            >
              Reset Chart
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode("chart")}
            className={`flex items-center gap-1 rounded px-2 py-1 font-mono text-[10px] transition ${
              viewMode === "chart"
                ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                : "text-slate-400 hover:text-slate-200 border border-transparent"
            }`}
          >
            <BarChart3 className="h-3 w-3" />
            Chart
          </button>
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`flex items-center gap-1 rounded px-2 py-1 font-mono text-[10px] transition ${
              viewMode === "table"
                ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                : "text-slate-400 hover:text-slate-200 border border-transparent"
            }`}
          >
            <TableIcon className="h-3 w-3" />
            Telemetry
          </button>
        </div>
      </div>

      {/* Chart or Table Body */}
      <div className="min-h-[190px] flex-1">
        {viewMode === "chart" ? (
          <ResponsiveContainer width="100%" height="100%">
            {resolvedType === "line" ? (
              <LineChart
                data={activeChart.data}
                margin={{ top: 8, right: 16, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey={resolvedXKey}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  stroke="#334155"
                />
                <YAxis
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  stroke="#334155"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#020617",
                    borderColor: "#334155",
                    fontSize: "11px",
                    fontFamily: "monospace",
                    color: "#f1f5f9",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "10px", fontFamily: "monospace" }} />
                {resolvedKeys.map((key, idx) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke={getColorForKey(key, idx)}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                ))}
              </LineChart>
            ) : resolvedType === "area" ? (
              <AreaChart
                data={activeChart.data}
                margin={{ top: 8, right: 16, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey={resolvedXKey}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  stroke="#334155"
                />
                <YAxis
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  stroke="#334155"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#020617",
                    borderColor: "#334155",
                    fontSize: "11px",
                    fontFamily: "monospace",
                    color: "#f1f5f9",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "10px", fontFamily: "monospace" }} />
                {resolvedKeys.map((key, idx) => {
                  const color = getColorForKey(key, idx);
                  return (
                    <Area
                      key={key}
                      type="monotone"
                      dataKey={key}
                      stroke={color}
                      fill={color}
                      fillOpacity={0.22}
                      strokeWidth={2}
                    />
                  );
                })}
              </AreaChart>
            ) : resolvedType === "scatter" ? (
              <ScatterChart
                margin={{ top: 8, right: 16, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  type="number"
                  dataKey="x"
                  name="Index"
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  stroke="#334155"
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name="Value"
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  stroke="#334155"
                />
                <ZAxis range={[60, 180]} />
                <Tooltip
                  cursor={{ strokeDasharray: "3 3" }}
                  contentStyle={{
                    backgroundColor: "#020617",
                    borderColor: "#334155",
                    fontSize: "11px",
                    fontFamily: "monospace",
                    color: "#f1f5f9",
                  }}
                />
                <Scatter
                  name={chartTitle}
                  data={activeChart.data}
                  fill={getColorForKey("default", 0)}
                />
              </ScatterChart>
            ) : (
              <BarChart
                data={activeChart.data}
                margin={{ top: 8, right: 16, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey={resolvedXKey}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  stroke="#334155"
                />
                <YAxis
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  stroke="#334155"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#020617",
                    borderColor: "#334155",
                    fontSize: "11px",
                    fontFamily: "monospace",
                    color: "#f1f5f9",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "10px", fontFamily: "monospace" }} />
                {resolvedKeys.map((key, idx) => (
                  <Bar
                    key={key}
                    dataKey={key}
                    fill={getColorForKey(key, idx)}
                    radius={[4, 4, 0, 0]}
                  />
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        ) : (
          <div className="h-full max-h-[210px] overflow-auto rounded-lg border border-slate-800/80">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="sticky top-0 bg-slate-900 text-[10px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2">Callsign</th>
                  <th className="px-3 py-2">ICAO24</th>
                  <th className="px-3 py-2">Origin</th>
                  <th className="px-3 py-2">Alt (ft)</th>
                  <th className="px-3 py-2">Speed (kts)</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {flights.slice(0, 40).map((f) => (
                  <tr
                    key={f.icao24}
                    className="hover:bg-slate-900/60 transition-colors"
                  >
                    <td className="px-3 py-1.5 font-semibold text-cyan-300">
                      {(f.callsign || "N/A").trim()}
                    </td>
                    <td className="px-3 py-1.5 text-slate-400">{f.icao24}</td>
                    <td className="px-3 py-1.5 text-slate-300">
                      {f.origin_country || "Unknown"}
                    </td>
                    <td className="px-3 py-1.5 text-emerald-300">
                      {f.baro_altitude != null
                        ? Math.round(f.baro_altitude * 3.28084).toLocaleString()
                        : "—"}
                    </td>
                    <td className="px-3 py-1.5 text-amber-300">
                      {f.velocity != null
                        ? Math.round(f.velocity * 1.94384)
                        : "—"}
                    </td>
                    <td className="px-3 py-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] ${
                          f.on_ground
                            ? "bg-slate-800 text-slate-400"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {f.on_ground ? "GND" : "AIR"}
                      </span>
                    </td>
                  </tr>
                ))}
                {flights.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-6 text-center text-slate-500"
                    >
                      No live flight telemetry available. Trigger ETL or check
                      backend connection.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
