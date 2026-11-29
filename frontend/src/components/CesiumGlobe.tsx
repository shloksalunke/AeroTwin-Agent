"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import {
  Activity,
  Clock,
  CloudLightning,
  Compass,
  Eye,
  EyeOff,
  Globe,
  Map as MapIcon,
  Plane,
  Radio,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  formatAgeSeconds,
  formatUtcHHMM,
  type Flight,
  type GeoJsonPolygon,
  type GlobeCommand,
  type HighlightedFlight,
  type WeatherHazard,
} from "@/types/aerotwin";

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000/ws/globe";

const CESIUM_TOKEN = process.env.NEXT_PUBLIC_CESIUM_TOKEN || "";

interface CesiumGlobeProps {
  flights: Flight[];
  hazards: WeatherHazard[];
  globeCommand: GlobeCommand | null;
  onSelectFlight?: (flight: Flight) => void;
  dataAsOf?: string | null;
  isDataUnavailable?: boolean;
}

interface HoverInfo {
  x: number;
  y: number;
  type: "flight" | "hazard";
  flight?: Flight;
  isHighlighted?: boolean;
  hazard?: WeatherHazard;
}

interface DeadReckoningState {
  flight: Flight;
  lat: number;
  lng: number;
  alt: number;
  headingDeg: number;
  velocityMs: number;
  isHighlighted: boolean;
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
      return parsed as GeoJsonPolygon;
    }
    if (
      parsed &&
      typeof parsed === "object" &&
      "geometry" in parsed &&
      parsed.geometry
    ) {
      return parsed.geometry as GeoJsonPolygon;
    }
  } catch {
    return null;
  }
  return null;
}

function extractRings(geom: GeoJsonPolygon): number[][][] {
  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    const ring = (geom.coordinates as number[][][])[0];
    return ring && ring.length >= 3 ? [ring] : [];
  }
  if (geom.type === "MultiPolygon" && Array.isArray(geom.coordinates)) {
    return (geom.coordinates as number[][][][])
      .map((poly) => poly[0])
      .filter((ring) => ring && ring.length >= 3);
  }
  return [];
}

function kmOrZoomToMeters(km?: number, zoom?: number): number {
  if (typeof zoom === "number" && Number.isFinite(zoom)) {
    return Math.max(250_000, Math.min(16_000_000, (16 - zoom) * 1_100_000));
  }
  if (typeof km === "number" && Number.isFinite(km)) {
    return Math.max(250_000, km * 1000);
  }
  return 4_500_000;
}

function HudButton({
  active = false,
  tone = "jet",
  onClick,
  title,
  children,
}: {
  active?: boolean;
  tone?: "jet" | "ember" | "emerald" | "neutral";
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const tones = {
    jet: "bg-copper-soft text-copper",
    ember: "bg-gold-soft text-gold",
    emerald: "bg-emerald-500/15 text-emerald-500",
    neutral: "bg-elevated text-ink-primary",
  };

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
        active
          ? tones[tone]
          : "text-ink-muted hover:bg-elevated hover:text-ink-primary"
      }`}
    >
      {children}
    </button>
  );
}

export default function CesiumGlobe({
  flights,
  hazards,
  globeCommand,
  onSelectFlight,
  dataAsOf,
  isDataUnavailable = false,
}: CesiumGlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Cesium.Viewer | null>(null);
  const flightsSourceRef = useRef<Cesium.CustomDataSource | null>(null);
  const vectorsSourceRef = useRef<Cesium.CustomDataSource | null>(null);
  const stormsSourceRef = useRef<Cesium.CustomDataSource | null>(null);
  const wavesSourceRef = useRef<Cesium.CustomDataSource | null>(null);
  const waveActiveUntilRef = useRef<number>(0);

  const flightLookupRef = useRef<Map<string, Flight>>(new Map());
  const drStateRef = useRef<Map<string, DeadReckoningState>>(new Map());
  const hazardLookupRef = useRef<Map<string, WeatherHazard>>(new Map());
  const onSelectFlightRef = useRef(onSelectFlight);
  onSelectFlightRef.current = onSelectFlight;
  const flightsRef = useRef<Flight[]>(flights);
  flightsRef.current = flights;
  const cmdFlightsRef = useRef<HighlightedFlight[]>([]);

  const [wsConnected, setWsConnected] = useState(false);
  const [showFlights, setShowFlights] = useState(true);
  const [showVectors, setShowVectors] = useState(true);
  const [showStorms, setShowStorms] = useState(true);
  const [is2D, setIs2D] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const autoRotateRef = useRef(false);
  autoRotateRef.current = autoRotate;

  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());
  const [highlightColor, setHighlightColor] = useState<string>("#F5B84A");
  const [lastCommandLabel, setLastCommandLabel] = useState<string | null>(null);
  const [dynamicHazards, setDynamicHazards] = useState<WeatherHazard[] | null>(
    null
  );
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const effectiveDataAsOf = dataAsOf ?? globeCommand?.data_as_of ?? null;
  const parsedAsOfMs = effectiveDataAsOf ? Date.parse(effectiveDataAsOf) : NaN;
  const ageSec = Number.isNaN(parsedAsOfMs)
    ? null
    : Math.max(0, Math.floor((nowMs - parsedAsOfMs) / 1000));
  const isAging = ageSec !== null && ageSec > 180;
  const isAgingRef = useRef<boolean>(false);
  isAgingRef.current = isAging;
  const utcTimeLabel = formatUtcHHMM(effectiveDataAsOf);

  const activeHazards = useMemo(
    () => dynamicHazards ?? hazards,
    [dynamicHazards, hazards]
  );

  // Initialize Cesium Viewer once on mount
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    (window as unknown as { CESIUM_BASE_URL: string }).CESIUM_BASE_URL =
      "/cesium";
    if (CESIUM_TOKEN) {
      Cesium.Ion.defaultAccessToken = CESIUM_TOKEN;
    }

    const darkBaseLayer = new Cesium.ImageryLayer(
      new Cesium.UrlTemplateImageryProvider({
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        maximumLevel: 18,
      })
    );
    darkBaseLayer.brightness = 0.55;
    darkBaseLayer.contrast = 1.15;
    darkBaseLayer.saturation = 0.75;

    const viewer = new Cesium.Viewer(el, {
      sceneMode: Cesium.SceneMode.SCENE2D,
      baseLayer: darkBaseLayer,
      terrainProvider: new Cesium.EllipsoidTerrainProvider(),
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      creditContainer: document.createElement("div"),
      shouldAnimate: true,
    });

    viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#020617");
    viewer.scene.globe.show = true;
    viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#0b1730");
    viewer.scene.globe.enableLighting = false;
    viewer.scene.globe.depthTestAgainstTerrain = true;
    viewer.scene.screenSpaceCameraController.enableZoom = true;
    viewer.scene.screenSpaceCameraController.enableRotate = true;
    viewer.scene.screenSpaceCameraController.enableTilt = true;
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 30_000;
    viewer.scene.screenSpaceCameraController.maximumZoomDistance = 35_000_000;
    if (viewer.scene.skyAtmosphere) {
      viewer.scene.skyAtmosphere.brightnessShift = -0.2;
    }

    // Initial view showing the global airspace corridor
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(10.0, 20.0, 22_000_000),
    });

    const flightsSource = new Cesium.CustomDataSource("flights");
    const vectorsSource = new Cesium.CustomDataSource("vectors");
    const stormsSource = new Cesium.CustomDataSource("storms");
    const wavesSource = new Cesium.CustomDataSource("waves");

    viewer.dataSources.add(stormsSource);
    viewer.dataSources.add(wavesSource);
    viewer.dataSources.add(vectorsSource);
    viewer.dataSources.add(flightsSource);

    viewerRef.current = viewer;
    flightsSourceRef.current = flightsSource;
    vectorsSourceRef.current = vectorsSource;
    stormsSourceRef.current = stormsSource;
    wavesSourceRef.current = wavesSource;

    // Gentle auto-orbit tick (3D mode only)
    const removeTick = viewer.clock.onTick.addEventListener(() => {
      if (
        autoRotateRef.current &&
        viewer.scene.mode === Cesium.SceneMode.SCENE3D
      ) {
        viewer.scene.camera.rotate(Cesium.Cartesian3.UNIT_Z, -0.0008);
      }
    });

    // Mouse hover & click handler
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

    handler.setInputAction(
      (movement: Cesium.ScreenSpaceEventHandler.MotionEvent) => {
        const picked = viewer.scene.pick(movement.endPosition);
        if (Cesium.defined(picked) && picked.id instanceof Cesium.Entity) {
          const entityId = picked.id.id;
          if (entityId.startsWith("flight-")) {
            const icao = entityId.slice("flight-".length);
            const flight = flightLookupRef.current.get(icao);
            if (flight) {
              setHoverInfo({
                x: movement.endPosition.x,
                y: movement.endPosition.y,
                type: "flight",
                flight,
              });
              viewer.scene.canvas.style.cursor = "pointer";
              return;
            }
          } else if (entityId.startsWith("hazard-")) {
            const hazardKey = entityId.slice("hazard-".length);
            const hazard = hazardLookupRef.current.get(hazardKey);
            if (hazard) {
              setHoverInfo({
                x: movement.endPosition.x,
                y: movement.endPosition.y,
                type: "hazard",
                hazard,
              });
              viewer.scene.canvas.style.cursor = "pointer";
              return;
            }
          }
        }
        viewer.scene.canvas.style.cursor = "default";
        setHoverInfo(null);
      },
      Cesium.ScreenSpaceEventType.MOUSE_MOVE
    );

    handler.setInputAction(
      (click: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
        const picked = viewer.scene.pick(click.position);
        if (Cesium.defined(picked) && picked.id instanceof Cesium.Entity) {
          const entityId = picked.id.id;
          if (entityId.startsWith("flight-")) {
            const icao = entityId.slice("flight-".length);
            const flight = flightLookupRef.current.get(icao);
            if (flight && onSelectFlightRef.current) {
              onSelectFlightRef.current(flight);
            }
          }
        }
      },
      Cesium.ScreenSpaceEventType.LEFT_CLICK
    );

    return () => {
      removeTick();
      handler.destroy();
      viewer.destroy();
      viewerRef.current = null;
      flightsSourceRef.current = null;
      vectorsSourceRef.current = null;
      stormsSourceRef.current = null;
      wavesSourceRef.current = null;
    };
  }, []);

  // Apply globe command (from SSE chat stream or WebSocket broadcast)
  const applyGlobeCommand = useCallback((cmd: GlobeCommand) => {
    if (!cmd || !cmd.action) return;
    const viewer = viewerRef.current;

    switch (cmd.action) {
      case "fly_to": {
        const lat = cmd.coordinates?.lat ?? cmd.lat;
        const lng = cmd.coordinates?.lng ?? cmd.lng;
        if (typeof lat === "number" && typeof lng === "number" && viewer) {
          const altMeters = kmOrZoomToMeters(cmd.altitude, cmd.zoom);
          viewer.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(lng, lat, altMeters),
            duration: (cmd.animationDurationMs ?? 1800) / 1000,
          });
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
        cmdFlightsRef.current = cmd.flights ?? [];
        setHighlightedIds(nextSet);
        setHighlightColor("#FF2E2E");
        waveActiveUntilRef.current = Date.now() + 10000;

        // Gather coordinates from cmd.flights or fallback to live flightsRef
        const targetCoords: Array<{ lat: number; lng: number }> = [];
        if (cmd.flights && cmd.flights.length > 0) {
          cmd.flights.forEach((f) => {
            if (typeof f.lat === "number" && typeof f.lng === "number") {
              targetCoords.push({ lat: f.lat, lng: f.lng });
            }
          });
        }
        if (targetCoords.length === 0 && nextSet.size > 0) {
          flightsRef.current.forEach((f) => {
            const icaoKey = f.icao24.trim().toLowerCase();
            const csKey = (f.callsign || "").trim().toLowerCase();
            if (nextSet.has(icaoKey) || (csKey && nextSet.has(csKey))) {
              targetCoords.push({ lat: f.latitude, lng: f.longitude });
            }
          });
        }

        if (targetCoords.length > 0 && viewer) {
          if (targetCoords.length === 1) {
            viewer.camera.flyTo({
              destination: Cesium.Cartesian3.fromDegrees(
                targetCoords[0].lng,
                targetCoords[0].lat,
                1_400_000
              ),
              duration: 1.5,
            });
          } else {
            let minLat = 90,
              maxLat = -90,
              minLng = 180,
              maxLng = -180;
            for (const c of targetCoords) {
              if (c.lat < minLat) minLat = c.lat;
              if (c.lat > maxLat) maxLat = c.lat;
              if (c.lng < minLng) minLng = c.lng;
              if (c.lng > maxLng) maxLng = c.lng;
            }
            const centerLat = (minLat + maxLat) / 2;
            const centerLng = (minLng + maxLng) / 2;
            const spanDeg = Math.max(maxLat - minLat, maxLng - minLng, 6);
            const heightMeters = Math.min(
              18_000_000,
              Math.max(1_800_000, spanDeg * 165_000)
            );
            viewer.camera.flyTo({
              destination: Cesium.Cartesian3.fromDegrees(
                centerLng,
                centerLat,
                heightMeters
              ),
              duration: 1.6,
            });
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

      case "clear_highlights": {
        cmdFlightsRef.current = [];
        setHighlightedIds(new Set());
        waveActiveUntilRef.current = 0;
        wavesSourceRef.current?.entities.removeAll();
        setLastCommandLabel("HIGHLIGHTS CLEARED");
        break;
      }

      case "reset_view": {
        cmdFlightsRef.current = [];
        setHighlightedIds(new Set());
        setDynamicHazards(null);
        waveActiveUntilRef.current = 0;
        wavesSourceRef.current?.entities.removeAll();
        if (viewer) {
          viewer.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(
              cmd.coordinates?.lng ?? 10.0,
              cmd.coordinates?.lat ?? 20.0,
              22_000_000
            ),
            duration: (cmd.animationDurationMs ?? 1400) / 1000,
          });
        }
        setLastCommandLabel("VIEW RESET");
        break;
      }
    }
  }, []);

  // React to globeCommand prop from ChatPanel
  useEffect(() => {
    if (globeCommand) {
      applyGlobeCommand(globeCommand);
    }
  }, [globeCommand, applyGlobeCommand]);

  // Connect WebSocket for real-time globe_control_tool broadcasts
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const connect = () => {
      if (cancelled) return;
      try {
        ws = new WebSocket(WS_URL);
        ws.onopen = () => setWsConnected(true);
        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as GlobeCommand;
            applyGlobeCommand(payload);
          } catch {
            // ignore non-JSON messages
          }
        };
        ws.onclose = () => {
          setWsConnected(false);
          if (!cancelled) {
            reconnectTimer = setTimeout(connect, 5000);
          }
        };
        ws.onerror = () => setWsConnected(false);
      } catch {
        setWsConnected(false);
      }
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [applyGlobeCommand]);

  // Sync flights & heading vectors to Cesium entities
  useEffect(() => {
    const flightsSource = flightsSourceRef.current;
    const vectorsSource = vectorsSourceRef.current;
    if (!flightsSource || !vectorsSource) return;

    flightsSource.entities.suspendEvents();
    vectorsSource.entities.suspendEvents();
    flightsSource.entities.removeAll();
    vectorsSource.entities.removeAll();
    flightLookupRef.current.clear();
    drStateRef.current.clear();

    if (showFlights) {
      const normalAirColor = Cesium.Color.fromCssColorString("#D4AF63");
      const groundColor = Cesium.Color.fromCssColorString("#8B8277");
      const hiColor = Cesium.Color.fromCssColorString(highlightColor || "#E07A47");

      // Merge any highlighted flights from backend command that aren't in current 30s poll snapshot
      const seenIcaos = new Set(flights.map((fl) => fl.icao24.trim().toLowerCase()));
      const mergedFlights: Flight[] = [...flights];
      for (const hf of cmdFlightsRef.current) {
        const key = (hf.icao24 || "").trim().toLowerCase();
        if (
          key &&
          !seenIcaos.has(key) &&
          typeof hf.lat === "number" &&
          typeof hf.lng === "number"
        ) {
          seenIcaos.add(key);
          mergedFlights.push({
            icao24: hf.icao24,
            callsign: hf.callsign || hf.icao24,
            origin_country: "Tracked",
            longitude: hf.lng,
            latitude: hf.lat,
            baro_altitude: hf.altitude_m ?? 9500,
            velocity: 220,
            true_track: 0,
            vertical_rate: 0,
            on_ground: false,
          });
        }
      }

      for (const f of mergedFlights) {
        if (
          typeof f.latitude !== "number" ||
          typeof f.longitude !== "number" ||
          !Number.isFinite(f.latitude) ||
          !Number.isFinite(f.longitude)
        ) {
          continue;
        }

        const icaoKey = f.icao24.trim().toLowerCase();
        const callsignKey = (f.callsign || "").trim().toLowerCase();
        const isHighlighted =
          highlightedIds.has(icaoKey) ||
          (callsignKey !== "" && highlightedIds.has(callsignKey));

        flightLookupRef.current.set(f.icao24, f);

        const altMeters = Math.max(
          f.on_ground ? 100 : 1200,
          f.baro_altitude ?? (f.on_ground ? 100 : 9500)
        );
        const headingDeg = f.true_track ?? 0;
        const velocityMs =
          typeof f.velocity === "number" && Number.isFinite(f.velocity)
            ? f.velocity
            : 0;

        drStateRef.current.set(f.icao24, {
          flight: f,
          lat: f.latitude,
          lng: f.longitude,
          alt: altMeters,
          headingDeg,
          velocityMs,
          isHighlighted,
        });

        flightsSource.entities.add({
          id: `flight-${f.icao24}`,
          position: new Cesium.ConstantPositionProperty(
            Cesium.Cartesian3.fromDegrees(f.longitude, f.latitude, altMeters)
          ),
          billboard: {
            image: "/airplane.svg",
            scale: isHighlighted ? 0.85 : 0.30,
            color: isHighlighted
              ? hiColor
              : f.on_ground
              ? groundColor
              : normalAirColor,
            rotation: -Cesium.Math.toRadians(headingDeg),
            alignedAxis: Cesium.Cartesian3.UNIT_Z,
            disableDepthTestDistance: 0,
          },
          ...(isHighlighted
            ? {
                point: {
                  pixelSize: 12,
                  color: hiColor.withAlpha(0.85),
                  outlineColor: Cesium.Color.WHITE,
                  outlineWidth: 2,
                },
                label: {
                  text: utcTimeLabel
                    ? `${(f.callsign || f.icao24).trim()} · Based on data from ${utcTimeLabel}`
                    : (f.callsign || f.icao24).trim(),
                  font: "600 11px 'JetBrains Mono', monospace",
                  fillColor: Cesium.Color.fromCssColorString("#F4EFE6"),
                  showBackground: true,
                  backgroundColor:
                    Cesium.Color.fromCssColorString("#141210").withAlpha(0.88),
                  backgroundPadding: new Cesium.Cartesian2(7, 4),
                  pixelOffset: new Cesium.Cartesian2(0, -24),
                  style: Cesium.LabelStyle.FILL,
                  outlineWidth: 0,
                },
              }
            : {}),
        });

        // Heading vector polyline for airborne flights
        if (showVectors && !f.on_ground && f.true_track != null) {
          const rad = (f.true_track * Math.PI) / 180;
          const stepDeg = isHighlighted ? 2.2 : 1.1;
          const endLat = Math.max(
            -85,
            Math.min(85, f.latitude + Math.cos(rad) * stepDeg)
          );
          const endLng = f.longitude + Math.sin(rad) * stepDeg;

          vectorsSource.entities.add({
            id: `vec-${f.icao24}`,
            polyline: {
              positions: Cesium.Cartesian3.fromDegreesArrayHeights([
                f.longitude,
                f.latitude,
                altMeters,
                endLng,
                endLat,
                altMeters,
              ]),
              width: isHighlighted ? 2.0 : 1.0,
              material: (isHighlighted ? hiColor : normalAirColor).withAlpha(
                isHighlighted ? 0.85 : 0.35
              ),
            },
          });
        }
      }
    }

    flightsSource.entities.resumeEvents();
    vectorsSource.entities.resumeEvents();
  }, [flights, showFlights, showVectors, highlightedIds, highlightColor]);

  // 1-second client-side Dead Reckoning interpolation loop between 30s API polls
  useEffect(() => {
    if (!showFlights) return;

    let lastTickMs = Date.now();
    const timer = setInterval(() => {
      const flightsSource = flightsSourceRef.current;
      const vectorsSource = vectorsSourceRef.current;
      if (!flightsSource) return;

      const nowMs = Date.now();
      const dt = Math.min(2.0, Math.max(0.2, (nowMs - lastTickMs) / 1000));
      lastTickMs = nowMs;

      flightsSource.entities.suspendEvents();
      if (vectorsSource) vectorsSource.entities.suspendEvents();

      drStateRef.current.forEach((state, icao) => {
        if (state.flight.on_ground || state.velocityMs <= 0) return;

        const headingRad = (state.headingDeg * Math.PI) / 180;
        const latRad = (state.lat * Math.PI) / 180;
        const cosLat = Math.max(0.01, Math.cos(latRad));

        const newLat = Math.max(
          -85,
          Math.min(
            85,
            state.lat + (state.velocityMs * Math.cos(headingRad) * dt) / 111320
          )
        );
        let newLng =
          state.lng +
          (state.velocityMs * Math.sin(headingRad) * dt) / (111320 * cosLat);
        if (newLng > 180) newLng -= 360;
        if (newLng < -180) newLng += 360;

        state.lat = newLat;
        state.lng = newLng;

        const entity = flightsSource.entities.getById(`flight-${icao}`);
        if (entity) {
          entity.position = new Cesium.ConstantPositionProperty(
            Cesium.Cartesian3.fromDegrees(newLng, newLat, state.alt)
          );
          if (entity.billboard) {
            entity.billboard.rotation = new Cesium.ConstantProperty(
              -Cesium.Math.toRadians(state.headingDeg)
            );
          }
        }

        if (showVectors && vectorsSource) {
          const vecEntity = vectorsSource.entities.getById(`vec-${icao}`);
          if (vecEntity && vecEntity.polyline) {
            const stepDeg = state.isHighlighted ? 2.2 : 1.1;
            const endLat = Math.max(
              -85,
              Math.min(85, newLat + Math.cos(headingRad) * stepDeg)
            );
            const endLng = newLng + Math.sin(headingRad) * stepDeg;
            vecEntity.polyline.positions = new Cesium.ConstantProperty(
              Cesium.Cartesian3.fromDegreesArrayHeights([
                newLng,
                newLat,
                state.alt,
                endLng,
                endLat,
                state.alt,
              ])
            );
          }
        }
      });

      flightsSource.entities.resumeEvents();
      if (vectorsSource) vectorsSource.entities.resumeEvents();
    }, 1000);

    return () => clearInterval(timer);
  }, [showFlights, showVectors]);

  // Blinking red highlight + temporary 8-second expanding red radar waves
  useEffect(() => {
    const wavesSource = wavesSourceRef.current;
    if (!showFlights || highlightedIds.size === 0) {
      wavesSource?.entities.removeAll();
      return;
    }

    let step = 0;
    const redBright = Cesium.Color.fromCssColorString("#FF2E2E");
    const redFlash = Cesium.Color.fromCssColorString("#FCA5A5");

    const animTimer = setInterval(() => {
      const flightsSource = flightsSourceRef.current;
      const wSource = wavesSourceRef.current;
      if (!flightsSource) return;

      step++;
      const pulseOn = step % 4 < 2;
      const wavesActive = Date.now() < waveActiveUntilRef.current;

      flightsSource.entities.suspendEvents();
      if (wSource) {
        wSource.entities.suspendEvents();
        wSource.entities.removeAll();
      }

      const phase1 = (step % 15) / 15; // 0 -> 1 over ~1.5s
      const phase2 = ((step + 7) % 15) / 15;

      drStateRef.current.forEach((state, icao) => {
        if (!state.isHighlighted) return;

        const aging = isAgingRef.current;
        const ringColorCss = aging ? "#F59E0B" : "#FF2E2E";

        // Keep highlighted plane visibly larger and blinking bright red (softer if >3m old)
        const entity = flightsSource.entities.getById(`flight-${icao}`);
        if (entity && entity.billboard) {
          entity.billboard.color = new Cesium.ConstantProperty(
            pulseOn ? redBright : redFlash
          );
          entity.billboard.scale = new Cesium.ConstantProperty(
            aging ? (pulseOn ? 0.68 : 0.54) : pulseOn ? 0.76 : 0.56
          );
        }

        // Draw temporary expanding radar waves (softer pulse when data >3 min old)
        if (wavesActive && wSource) {
          [phase1, phase2].forEach((p, ringIdx) => {
            const radiusM = 35_000 + p * 230_000; // 35 km -> 265 km
            const baseAlpha = aging ? 0.45 : 0.75;
            const alpha = Math.max(0.04, baseAlpha * (1 - p));
            wSource.entities.add({
              id: `wave-${icao}-${ringIdx}`,
              position: Cesium.Cartesian3.fromDegrees(
                state.lng,
                state.lat,
                Math.max(1500, state.alt - 200)
              ),
              ellipse: {
                semiMajorAxis: radiusM,
                semiMinorAxis: radiusM,
                height: Math.max(1500, state.alt - 200),
                material: Cesium.Color.fromCssColorString(ringColorCss).withAlpha(
                  aging ? alpha * 0.14 : alpha * 0.25
                ),
                outline: true,
                outlineColor:
                  Cesium.Color.fromCssColorString(ringColorCss).withAlpha(alpha),
                outlineWidth: aging ? 1 : 2,
              },
            });
          });
        }
      });

      flightsSource.entities.resumeEvents();
      if (wSource) wSource.entities.resumeEvents();
    }, 100);

    return () => {
      clearInterval(animTimer);
      wavesSourceRef.current?.entities.removeAll();
    };
  }, [showFlights, highlightedIds, highlightColor]);

  // Sync storm hazard polygons to Cesium entities
  useEffect(() => {
    const stormsSource = stormsSourceRef.current;
    if (!stormsSource) return;

    stormsSource.entities.suspendEvents();
    stormsSource.entities.removeAll();
    hazardLookupRef.current.clear();

    if (showStorms) {
      activeHazards.forEach((h, hIdx) => {
        const geom = parsePolygonGeometry(h.polygon_coords);
        if (!geom) return;

        const rings = extractRings(geom);
        const isSev = h.severity === "SEV";
        const fillColor = isSev
          ? Cesium.Color.fromCssColorString("#ef4444").withAlpha(0.32)
          : Cesium.Color.fromCssColorString("#f59e0b").withAlpha(0.24);
        const outlineColor = isSev
          ? Cesium.Color.fromCssColorString("#ef4444")
          : Cesium.Color.fromCssColorString("#f59e0b");

        rings.forEach((ring, rIdx) => {
          const flatLonLat: number[] = [];
          for (const pt of ring) {
            if (
              Array.isArray(pt) &&
              pt.length >= 2 &&
              Number.isFinite(pt[0]) &&
              Number.isFinite(pt[1])
            ) {
              flatLonLat.push(pt[0], pt[1]);
            }
          }
          if (flatLonLat.length < 6) return;

          const key = `${h.hazard_id}-${hIdx}-${rIdx}`;
          hazardLookupRef.current.set(key, h);

          stormsSource.entities.add({
            id: `hazard-${key}`,
            polygon: {
              hierarchy: new Cesium.PolygonHierarchy(
                Cesium.Cartesian3.fromDegreesArray(flatLonLat)
              ),
              height: 2500,
              material: fillColor,
              outline: true,
              outlineColor,
              outlineWidth: 2,
            },
          });
        });
      });
    }

    stormsSource.entities.resumeEvents();
  }, [activeHazards, showStorms]);

  const handleResetView = () => {
    applyGlobeCommand({ action: "reset_view" });
  };

  const handleZoomIn = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const h = Math.max(50_000, viewer.camera.positionCartographic.height);
    viewer.camera.zoomIn(h * 0.45);
  };

  const handleZoomOut = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const h = Math.max(50_000, viewer.camera.positionCartographic.height);
    viewer.camera.zoomOut(h * 0.65);
  };

  const handleToggle2D3D = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (is2D) {
      viewer.scene.morphTo3D(0.8);
      setIs2D(false);
    } else {
      viewer.scene.morphTo2D(0.8);
      setIs2D(true);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden rounded-2xl border border-border-subtle bg-[#09090b]"
    >
      {/* Hover Tooltip */}
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-30 rounded-xl border bg-surface/95 px-3 py-2 font-mono text-[11px] text-ink-primary shadow-luxury backdrop-blur-md"
          style={{
            left: Math.min(hoverInfo.x + 14, (containerRef.current?.clientWidth ?? 600) - 220),
            top: Math.max(hoverInfo.y - 10, 12),
            borderColor:
              hoverInfo.type === "flight"
                ? "var(--accent)"
                : hoverInfo.hazard?.severity === "SEV"
                ? "#E55B5B"
                : "#D4AF63",
            maxWidth: 230,
          }}
        >
          {hoverInfo.type === "flight" && hoverInfo.flight && (
            <>
              <div className="mb-1 font-bold text-copper">
                {(hoverInfo.flight.callsign || hoverInfo.flight.icao24).trim()}
              </div>
              <div className="text-ink-muted">
                ICAO24: <span className="text-ink-secondary">{hoverInfo.flight.icao24}</span>
              </div>
              <div className="text-ink-secondary">
                {hoverInfo.flight.origin_country || "Unknown"}
              </div>
              <div>
                Alt:{" "}
                {hoverInfo.flight.baro_altitude != null
                  ? `${Math.round(hoverInfo.flight.baro_altitude * 3.28084).toLocaleString()} ft`
                  : "N/A"}
              </div>
              <div>
                Spd:{" "}
                {hoverInfo.flight.velocity != null
                  ? `${Math.round(hoverInfo.flight.velocity * 1.94384)} kt`
                  : "N/A"}{" "}
                · Hdg:{" "}
                {hoverInfo.flight.true_track != null
                  ? `${Math.round(hoverInfo.flight.true_track)}°`
                  : "N/A"}
              </div>
            </>
          )}

          {hoverInfo.type === "hazard" && hoverInfo.hazard && (
            <>
              <div
                className="mb-1 font-bold"
                style={{
                  color:
                    hoverInfo.hazard.severity === "SEV" ? "#E55B5B" : "#D4AF63",
                }}
              >
                SIGMET {hoverInfo.hazard.hazard_id}
              </div>
              <div>
                Type: <strong>{hoverInfo.hazard.hazard_type}</strong> ·{" "}
                <strong>{hoverInfo.hazard.severity}</strong>
              </div>
              {(hoverInfo.hazard.min_alt_ft != null ||
                hoverInfo.hazard.max_alt_ft != null) && (
                <div>
                  FL{Math.round((hoverInfo.hazard.min_alt_ft ?? 0) / 100)}–FL
                  {Math.round((hoverInfo.hazard.max_alt_ft ?? 45000) / 100)}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Clean Airspace HUD */}
      <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex flex-wrap items-start justify-between gap-2 sm:inset-x-3 sm:top-3">
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-border-strong bg-surface/90 px-3 py-1.5 shadow-card backdrop-blur-md sm:gap-3">
          <span className="flex items-center gap-1.5">
            <Plane className="h-3.5 w-3.5 text-gold" strokeWidth={1.8} />
            <span className="font-mono text-xs font-semibold text-ink-primary">
              {flights.length}
            </span>
            <span className="hidden font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted sm:inline">
              aircraft
            </span>
          </span>
          <span className="h-3.5 w-px bg-border-subtle" />
          <span className="flex items-center gap-1.5">
            <CloudLightning className="h-3.5 w-3.5 text-copper" strokeWidth={1.8} />
            <span className="font-mono text-xs font-semibold text-ink-primary">
              {activeHazards.length}
            </span>
            <span className="hidden font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted sm:inline">
              sigmet
            </span>
          </span>
          <span className="h-3.5 w-px bg-border-subtle" />
          <span
            className={`flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] ${
              wsConnected ? "text-emerald-500" : "text-ink-muted"
            }`}
          >
            <Radio className={`h-3 w-3 ${wsConnected ? "animate-pulse" : ""}`} />
            {wsConnected ? "live" : "standby"}
          </span>
          <span className="h-3.5 w-px bg-border-subtle" />
          <span
            title={
              utcTimeLabel
                ? `Data fetched at ${utcTimeLabel}`
                : "Waiting for telemetry timestamp"
            }
            className={`flex items-center gap-1.5 font-mono text-[10px] tracking-[0.06em] ${
              isDataUnavailable || ageSec === null || ageSec > 300
                ? "text-rose-500"
                : ageSec > 180
                ? "text-amber-500"
                : "text-emerald-500"
            }`}
          >
            <Clock className="h-3 w-3" />
            {isDataUnavailable
              ? utcTimeLabel
                ? `Stale (${utcTimeLabel})`
                : "Unavailable"
              : ageSec !== null
              ? `Updated ${formatAgeSeconds(ageSec)}`
              : "Awaiting sync"}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-border-strong bg-surface/85 p-1 shadow-card backdrop-blur-md">
          <HudButton
            active={showFlights}
            onClick={() => setShowFlights((v) => !v)}
            title="Aircraft layer"
          >
            {showFlights ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
          </HudButton>
          <HudButton
            active={showVectors}
            onClick={() => setShowVectors((v) => !v)}
            title="Heading vectors"
          >
            <Activity className="h-3.5 w-3.5" />
          </HudButton>
          <HudButton
            active={showStorms}
            tone="ember"
            onClick={() => setShowStorms((v) => !v)}
            title="SIGMET polygons"
          >
            <CloudLightning className="h-3.5 w-3.5" />
          </HudButton>

          <span className="mx-0.5 h-4 w-px bg-border-subtle" />

          <HudButton
            active={is2D}
            tone="neutral"
            onClick={handleToggle2D3D}
            title="Toggle 2D / 3D"
          >
            {is2D ? (
              <Globe className="h-3.5 w-3.5" />
            ) : (
              <MapIcon className="h-3.5 w-3.5" />
            )}
          </HudButton>
          <HudButton
            active={autoRotate}
            tone="emerald"
            onClick={() => setAutoRotate((v) => !v)}
            title="Orbital auto-rotate"
          >
            <Compass className="h-3.5 w-3.5" />
          </HudButton>
          <HudButton onClick={handleZoomIn} title="Zoom in">
            <ZoomIn className="h-3.5 w-3.5" />
          </HudButton>
          <HudButton onClick={handleZoomOut} title="Zoom out">
            <ZoomOut className="h-3.5 w-3.5" />
          </HudButton>
          <HudButton onClick={handleResetView} title="Reset view">
            <RotateCcw className="h-3.5 w-3.5" />
          </HudButton>
        </div>
      </div>

      {/* Last agent command */}
      {lastCommandLabel && (
        <div className="pointer-events-none absolute left-1/2 top-[56px] z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-copper/35 bg-surface/90 px-3 py-1 shadow-card backdrop-blur-md">
          <Sparkles className="h-3 w-3 text-copper" />
          <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-primary">
            {lastCommandLabel}
          </span>
        </div>
      )}

      {/* Minimal Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex items-center gap-3 rounded-lg border border-border-strong bg-surface/85 px-2.5 py-1 shadow-card backdrop-blur-md">
        <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-secondary">
          <span className="h-1.5 w-1.5 rounded-full bg-gold" /> airborne
        </span>
        <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-secondary">
          <span className="h-1.5 w-1.5 rounded-full bg-copper" /> selected
        </span>
        <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-secondary">
          <span className="h-1.5 w-1.5 rounded-sm bg-rose-500" /> severe
        </span>
      </div>
    </div>
  );
}
