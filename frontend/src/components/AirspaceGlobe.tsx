"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity,
  CloudLightning,
  Compass,
  Eye,
  EyeOff,
  Plane,
  Radio,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type {
  Flight,
  GeoJsonPolygon,
  GlobeCommand,
  WeatherHazard,
} from "@/types/aerotwin";

// Dynamically import react-globe.gl with SSR disabled so Next.js never touches window/WebGL on server
const Globe = dynamic(() => import("react-globe.gl"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-slate-950 text-cyan-400 font-mono text-xs">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
        <span>INITIALIZING 3D ORBITAL TELEMETRY...</span>
      </div>
    </div>
  ),
});

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000/ws/globe";

interface AirspaceGlobeProps {
  flights: Flight[];
  hazards: WeatherHazard[];
  globeCommand: GlobeCommand | null;
  onSelectFlight?: (flight: Flight) => void;
}

interface GlobePoint {
  id: string;
  lat: number;
  lng: number;
  altitude: number;
  color: string;
  radius: number;
  flight: Flight;
  isHighlighted: boolean;
}

interface GlobeArc {
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  color: string[];
  callsign: string;
}

interface StormPolygonFeature {
  hazard_id: string;
  hazard_type: string;
  severity: string;
  min_alt_ft?: number | null;
  max_alt_ft?: number | null;
  raw_text?: string | null;
  geometry: GeoJsonPolygon;
}

function ensureCCW(ring: number[][]): number[][] {
  if (ring.length < 3) return ring;
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    area += x1 * y2 - x2 * y1;
  }
  // GeoJSON / three-globe expects counter-clockwise exterior rings (area > 0)
  return area < 0 ? [...ring].reverse() : ring;
}

function normalizePolygon(geom: GeoJsonPolygon): GeoJsonPolygon {
  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    return {
      ...geom,
      coordinates: (geom.coordinates as number[][][]).map((ring, idx) =>
        idx === 0 ? ensureCCW(ring) : ring
      ),
    };
  }
  return geom;
}

function parsePolygonGeometry(
  raw: WeatherHazard["polygon_coords"]
): GeoJsonPolygon | null {
  if (!raw) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (
      parsed &&
      typeof parsed === "object" &&
      "type" in parsed &&
      "coordinates" in parsed
    ) {
      return normalizePolygon(parsed as GeoJsonPolygon);
    }
    // Handle GeoJSON Feature wrapper
    if (
      parsed &&
      typeof parsed === "object" &&
      "geometry" in parsed &&
      parsed.geometry
    ) {
      return normalizePolygon(parsed.geometry as GeoJsonPolygon);
    }
  } catch {
    return null;
  }
  return null;
}

function kmToGlobeAltitude(km?: number, zoom?: number): number {
  if (typeof zoom === "number" && Number.isFinite(zoom)) {
    return Math.max(0.28, Math.min(2.6, 2.5 - zoom * 0.12));
  }
  if (typeof km === "number" && Number.isFinite(km)) {
    if (km <= 800) return 0.55;
    if (km <= 2500) return 0.95;
    if (km <= 6000) return 1.45;
    return 2.15;
  }
  return 1.2;
}

export default function AirspaceGlobe({
  flights,
  hazards,
  globeCommand,
  onSelectFlight,
}: AirspaceGlobeProps) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const globeRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [dimensions, setDimensions] = useState({ width: 800, height: 480 });
  const [wsConnected, setWsConnected] = useState(false);
  const [showFlights, setShowFlights] = useState(true);
  const [showArcs, setShowArcs] = useState(true);
  const [showStorms, setShowStorms] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);

  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());
  const [highlightColor, setHighlightColor] = useState<string>("#FF4500");
  const [lastCommandLabel, setLastCommandLabel] = useState<string | null>(null);
  const [dynamicHazards, setDynamicHazards] = useState<WeatherHazard[] | null>(
    null
  );

  // Measure container size cleanly for WebGL canvas
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setDimensions({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Apply globe command (from either SSE chat stream or WebSocket broadcast)
  const applyGlobeCommand = useCallback((cmd: GlobeCommand) => {
    if (!cmd || !cmd.action) return;
    const globe = globeRef.current;

    switch (cmd.action) {
      case "fly_to": {
        const lat = cmd.coordinates?.lat ?? cmd.lat;
        const lng = cmd.coordinates?.lng ?? cmd.lng;
        if (typeof lat === "number" && typeof lng === "number" && globe) {
          const alt = kmToGlobeAltitude(cmd.altitude, cmd.zoom);
          globe.pointOfView(
            { lat, lng, altitude: alt },
            cmd.animationDurationMs ?? 1800
          );
          setLastCommandLabel(`FLY_TO ${lat.toFixed(1)}°, ${lng.toFixed(1)}°`);
        }
        break;
      }

      case "highlight_flights": {
        const nextSet = new Set<string>();
        if (cmd.flight_ids) {
          cmd.flight_ids.forEach((id) => nextSet.add(id.trim().toLowerCase()));
        }
        if (cmd.flights) {
          cmd.flights.forEach((f) => {
            if (f.icao24) nextSet.add(f.icao24.trim().toLowerCase());
            if (f.callsign) nextSet.add(f.callsign.trim().toLowerCase());
          });
        }
        setHighlightedIds(nextSet);
        if (cmd.highlight_color) {
          setHighlightColor(cmd.highlight_color);
        }
        if (cmd.flights && cmd.flights.length > 0 && globe) {
          const first = cmd.flights[0];
          if (typeof first.lat === "number" && typeof first.lng === "number") {
            globe.pointOfView({ lat: first.lat, lng: first.lng, altitude: 0.9 }, 1600);
          }
        }
        setLastCommandLabel(`HIGHLIGHT (${nextSet.size} targets)`);
        break;
      }

      case "show_storm_overlay": {
        const nextVisible = cmd.visible !== undefined ? cmd.visible : true;
        setShowStorms(nextVisible);
        if (cmd.storms && cmd.storms.length > 0) {
          const converted: WeatherHazard[] = cmd.storms.map((s) => ({
            hazard_id: s.hazard_id,
            hazard_type: s.hazard_type,
            severity: s.severity,
            polygon_coords: s.polygon,
          }));
          setDynamicHazards(converted);
        }
        setLastCommandLabel(
          nextVisible ? "STORM OVERLAY: ON" : "STORM OVERLAY: OFF"
        );
        break;
      }

      case "reset_view": {
        setHighlightedIds(new Set());
        setDynamicHazards(null);
        if (globe) {
          globe.pointOfView(
            {
              lat: cmd.coordinates?.lat ?? 24.0,
              lng: cmd.coordinates?.lng ?? -15.0,
              altitude: 2.15,
            },
            cmd.animationDurationMs ?? 1400
          );
        }
        setLastCommandLabel("VIEW RESET");
        break;
      }
    }
  }, []);

  // React to globeCommand prop updates from ChatPanel SSE stream
  useEffect(() => {
    if (globeCommand) {
      applyGlobeCommand(globeCommand);
    }
  }, [globeCommand, applyGlobeCommand]);

  // Connect to WebSocket ws://localhost:8000/ws/globe with graceful retry
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      try {
        ws = new WebSocket(WS_URL);
        ws.onopen = () => {
          if (!unmounted) setWsConnected(true);
        };
        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload && payload.action) {
              applyGlobeCommand(payload as GlobeCommand);
            } else if (payload && payload.type === "globe_command" && payload.content) {
              applyGlobeCommand(payload.content as GlobeCommand);
            }
          } catch {
            // ignore malformed ws frames
          }
        };
        ws.onclose = () => {
          if (!unmounted) {
            setWsConnected(false);
            reconnectTimer = setTimeout(connect, 5000);
          }
        };
        ws.onerror = () => {
          if (!unmounted) setWsConnected(false);
        };
      } catch {
        if (!unmounted) {
          setWsConnected(false);
          reconnectTimer = setTimeout(connect, 5000);
        }
      }
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [applyGlobeCommand]);

  // Configure auto-rotate on OrbitControls when toggled
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;
    try {
      const controls = globe.controls();
      if (controls) {
        controls.autoRotate = autoRotate;
        controls.autoRotateSpeed = 0.45;
      }
    } catch {
      // controls not mounted yet
    }
  }, [autoRotate]);

  // Build flight points data
  const pointsData: GlobePoint[] = useMemo(() => {
    if (!showFlights) return [];
    return flights
      .filter(
        (f) =>
          typeof f.latitude === "number" &&
          typeof f.longitude === "number" &&
          !Number.isNaN(f.latitude) &&
          !Number.isNaN(f.longitude)
      )
      .map((f) => {
        const icao = (f.icao24 || "").trim().toLowerCase();
        const call = (f.callsign || "").trim().toLowerCase();
        const isHighlighted =
          highlightedIds.has(icao) || (call !== "" && highlightedIds.has(call));

        const altMeters = f.baro_altitude ?? 9000;
        const globeAlt = isHighlighted
          ? 0.045
          : Math.max(0.008, Math.min(0.03, (altMeters / 13000) * 0.025));

        return {
          id: f.icao24,
          lat: f.latitude,
          lng: f.longitude,
          altitude: globeAlt,
          color: isHighlighted
            ? highlightColor
            : f.on_ground
              ? "#64748b"
              : "#22d3ee",
          radius: isHighlighted ? 0.55 : 0.24,
          flight: f,
          isHighlighted,
        };
      });
  }, [flights, showFlights, highlightedIds, highlightColor]);

  // Pulsing rings for highlighted aircraft
  const ringsData = useMemo(() => {
    return pointsData
      .filter((p) => p.isHighlighted)
      .map((p) => ({
        lat: p.lat,
        lng: p.lng,
        maxR: 4.5,
        propagationSpeed: 2.2,
        repeatPeriod: 900,
        color: highlightColor,
      }));
  }, [pointsData, highlightColor]);

  // Projected trajectory arcs along aircraft heading (true_track)
  const arcsData: GlobeArc[] = useMemo(() => {
    if (!showArcs || !showFlights) return [];
    return flights
      .filter(
        (f) =>
          !f.on_ground &&
          typeof f.latitude === "number" &&
          typeof f.longitude === "number" &&
          typeof f.true_track === "number"
      )
      .slice(0, 80)
      .map((f) => {
        const trackRad = ((f.true_track ?? 0) * Math.PI) / 180;
        const stepDeg = 3.2;
        const endLat = Math.max(
          -85,
          Math.min(85, f.latitude + Math.cos(trackRad) * stepDeg)
        );
        const endLng = f.longitude + Math.sin(trackRad) * stepDeg;
        const icao = (f.icao24 || "").trim().toLowerCase();
        const call = (f.callsign || "").trim().toLowerCase();
        const isHighlighted =
          highlightedIds.has(icao) || (call !== "" && highlightedIds.has(call));

        return {
          startLat: f.latitude,
          startLng: f.longitude,
          endLat,
          endLng,
          color: isHighlighted
            ? [highlightColor, "#f59e0b"]
            : ["rgba(34, 211, 238, 0.75)", "rgba(34, 211, 238, 0.08)"],
          callsign: (f.callsign || f.icao24).trim(),
        };
      });
  }, [flights, showArcs, showFlights, highlightedIds, highlightColor]);

  // Storm hazard polygons
  const activeHazards = dynamicHazards ?? hazards;
  const polygonsData: StormPolygonFeature[] = useMemo(() => {
    if (!showStorms) return [];
    const features: StormPolygonFeature[] = [];
    for (const h of activeHazards) {
      const geom = parsePolygonGeometry(h.polygon_coords);
      if (geom) {
        features.push({
          hazard_id: h.hazard_id,
          hazard_type: h.hazard_type,
          severity: h.severity,
          min_alt_ft: h.min_alt_ft,
          max_alt_ft: h.max_alt_ft,
          raw_text: h.raw_text,
          geometry: geom,
        });
      }
    }
    return features;
  }, [activeHazards, showStorms]);

  const handleResetView = () => {
    applyGlobeCommand({ action: "reset_view" });
  };

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950"
    >
      {/* 3D WebGL Globe */}
      <Globe
        ref={globeRef}
        width={dimensions.width}
        height={dimensions.height}
        backgroundColor="rgba(2, 6, 23, 1)"
        globeImageUrl="//unpkg.com/three-globe/example/img/earth-night.jpg"
        bumpImageUrl="//unpkg.com/three-globe/example/img/earth-topology.png"
        atmosphereColor="#0ea5e9"
        atmosphereAltitude={0.16}
        showGraticules={true}
        // Flight points
        pointsData={pointsData}
        pointLat="lat"
        pointLng="lng"
        pointAltitude="altitude"
        pointColor="color"
        pointRadius="radius"
        pointsMerge={false}
        pointLabel={(d: unknown) => {
          const pt = d as GlobePoint;
          const f = pt.flight;
          const callsign = (f.callsign || f.icao24).trim();
          const altFt =
            f.baro_altitude != null
              ? `${Math.round(f.baro_altitude * 3.28084).toLocaleString()} ft`
              : "N/A";
          const spdKts =
            f.velocity != null
              ? `${Math.round(f.velocity * 1.94384)} kts`
              : "N/A";
          return `
            <div style="background: rgba(2,6,23,0.92); border: 1px solid #22d3ee; padding: 8px 10px; border-radius: 6px; font-family: monospace; font-size: 11px; color: #e2e8f0; min-width: 170px;">
              <div style="color: #22d3ee; font-weight: 700; margin-bottom: 4px;">✈ ${callsign} <span style="color:#64748b">(${f.icao24})</span></div>
              <div>Country: <span style="color:#f8fafc">${f.origin_country || "Unknown"}</span></div>
              <div>Altitude: <span style="color:#10b981">${altFt}</span></div>
              <div>Speed: <span style="color:#f59e0b">${spdKts}</span></div>
              <div>Status: <span>${f.on_ground ? "ON GROUND" : "AIRBORNE"}</span></div>
            </div>
          `;
        }}
        onPointClick={(d: unknown) => {
          const pt = d as GlobePoint;
          if (onSelectFlight && pt?.flight) {
            onSelectFlight(pt.flight);
          }
          if (globeRef.current) {
            globeRef.current.pointOfView(
              { lat: pt.lat, lng: pt.lng, altitude: 0.75 },
              1200
            );
          }
        }}
        // Trajectory arcs
        arcsData={arcsData}
        arcStartLat="startLat"
        arcStartLng="startLng"
        arcEndLat="endLat"
        arcEndLng="endLng"
        arcColor="color"
        arcDashLength={0.45}
        arcDashGap={0.2}
        arcDashAnimateTime={2200}
        arcStroke={0.35}
        // Highlighted rings
        ringsData={ringsData}
        ringLat="lat"
        ringLng="lng"
        ringMaxRadius="maxR"
        ringPropagationSpeed="propagationSpeed"
        ringRepeatPeriod="repeatPeriod"
        ringColor={(d: unknown) => (d as { color: string }).color}
        // Storm hazard polygons
        polygonsData={polygonsData}
        polygonGeoJsonGeometry={(d: unknown) =>
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (d as StormPolygonFeature).geometry as any
        }
        polygonCapColor={(d: unknown) => {
          const feat = d as StormPolygonFeature;
          return feat.severity === "SEV"
            ? "rgba(239, 68, 68, 0.36)"
            : "rgba(245, 158, 11, 0.28)";
        }}
        polygonSideColor={(d: unknown) => {
          const feat = d as StormPolygonFeature;
          return feat.severity === "SEV"
            ? "rgba(239, 68, 68, 0.65)"
            : "rgba(245, 158, 11, 0.5)";
        }}
        polygonStrokeColor={(d: unknown) => {
          const feat = d as StormPolygonFeature;
          return feat.severity === "SEV" ? "#ef4444" : "#f59e0b";
        }}
        polygonAltitude={0.015}
        polygonLabel={(d: unknown) => {
          const h = d as StormPolygonFeature;
          const badgeColor = h.severity === "SEV" ? "#ef4444" : "#f59e0b";
          return `
            <div style="background: rgba(2,6,23,0.94); border: 1px solid ${badgeColor}; padding: 8px 10px; border-radius: 6px; font-family: monospace; font-size: 11px; color: #e2e8f0; max-width: 240px;">
              <div style="color: ${badgeColor}; font-weight: 700; margin-bottom: 4px;">⚠ SIGMET ${h.hazard_id}</div>
              <div>Type: <strong>${h.hazard_type}</strong> | Severity: <strong style="color:${badgeColor}">${h.severity}</strong></div>
              ${
                h.min_alt_ft != null || h.max_alt_ft != null
                  ? `<div>Alt Band: FL${Math.round((h.min_alt_ft ?? 0) / 100)}–FL${Math.round((h.max_alt_ft ?? 45000) / 100)}</div>`
                  : ""
              }
            </div>
          `;
        }}
      />

      {/* Top-Left HUD: Live Telemetry Counters */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2">
        <div className="command-panel pointer-events-auto flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-mono">
          <Plane className="h-3.5 w-3.5 text-cyan-400" />
          <span className="text-slate-400">FLIGHTS</span>
          <span className="font-semibold text-cyan-300">{flights.length}</span>
        </div>

        <div className="command-panel pointer-events-auto flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-mono">
          <CloudLightning className="h-3.5 w-3.5 text-amber-400" />
          <span className="text-slate-400">SIGMETS</span>
          <span className="font-semibold text-amber-300">
            {activeHazards.length}
          </span>
        </div>

        <div className="command-panel pointer-events-auto flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-mono">
          <Radio
            className={`h-3 w-3 ${
              wsConnected ? "text-emerald-400 animate-pulse" : "text-slate-500"
            }`}
          />
          <span className={wsConnected ? "text-emerald-300" : "text-slate-400"}>
            {wsConnected ? "WS LIVE" : "WS STANDBY"}
          </span>
        </div>

        {lastCommandLabel && (
          <div className="command-panel flex items-center gap-1.5 rounded-lg border-cyan-500/40 px-2.5 py-1.5 text-[11px] font-mono text-cyan-300">
            <Sparkles className="h-3 w-3 text-cyan-400" />
            <span>{lastCommandLabel}</span>
          </div>
        )}
      </div>

      {/* Top-Right HUD: Layer Toggles */}
      <div className="absolute right-3 top-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setShowFlights((v) => !v)}
          className={`command-panel flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-mono transition ${
            showFlights
              ? "border-cyan-500/50 text-cyan-300"
              : "text-slate-500 hover:text-slate-300"
          }`}
          title="Toggle live aircraft markers"
        >
          {showFlights ? (
            <Eye className="h-3 w-3" />
          ) : (
            <EyeOff className="h-3 w-3" />
          )}
          <span>AIRCRAFT</span>
        </button>

        <button
          type="button"
          onClick={() => setShowArcs((v) => !v)}
          className={`command-panel flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-mono transition ${
            showArcs
              ? "border-cyan-500/50 text-cyan-300"
              : "text-slate-500 hover:text-slate-300"
          }`}
          title="Toggle heading trajectory vectors"
        >
          <Activity className="h-3 w-3" />
          <span>VECTORS</span>
        </button>

        <button
          type="button"
          onClick={() => setShowStorms((v) => !v)}
          className={`command-panel flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-mono transition ${
            showStorms
              ? "border-amber-500/50 text-amber-300"
              : "text-slate-500 hover:text-slate-300"
          }`}
          title="Toggle storm hazard polygons"
        >
          <CloudLightning className="h-3 w-3" />
          <span>STORMS</span>
        </button>

        <button
          type="button"
          onClick={() => setAutoRotate((v) => !v)}
          className={`command-panel flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-mono transition ${
            autoRotate
              ? "border-emerald-500/50 text-emerald-300"
              : "text-slate-400 hover:text-slate-200"
          }`}
          title="Toggle orbital auto-rotation"
        >
          <Compass className="h-3 w-3" />
          <span>ORBIT</span>
        </button>

        <button
          type="button"
          onClick={handleResetView}
          className="command-panel flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
          title="Reset camera & clear highlights"
        >
          <RotateCcw className="h-3 w-3" />
          <span>RESET</span>
        </button>
      </div>

      {/* Bottom-Left Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 rounded-lg bg-slate-950/80 px-3 py-1.5 text-[10px] font-mono text-slate-400 border border-slate-800/80">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-cyan-400" />
          Airborne
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-orange-500" />
          Highlighted
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-red-500/80" />
          SEV SIGMET
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-amber-500/80" />
          MOD SIGMET
        </span>
      </div>
    </div>
  );
}
