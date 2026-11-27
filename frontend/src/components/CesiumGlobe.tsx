"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import {
  Activity,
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
import type {
  Flight,
  GeoJsonPolygon,
  GlobeCommand,
  HighlightedFlight,
  WeatherHazard,
} from "@/types/aerotwin";

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000/ws/globe";

const CESIUM_TOKEN = process.env.NEXT_PUBLIC_CESIUM_TOKEN || "";

interface CesiumGlobeProps {
  flights: Flight[];
  hazards: WeatherHazard[];
  globeCommand: GlobeCommand | null;
  onSelectFlight?: (flight: Flight) => void;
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

export default function CesiumGlobe({
  flights,
  hazards,
  globeCommand,
  onSelectFlight,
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
  const [highlightColor, setHighlightColor] = useState<string>("#EF4444");
  const [lastCommandLabel, setLastCommandLabel] = useState<string | null>(null);
  const [dynamicHazards, setDynamicHazards] = useState<WeatherHazard[] | null>(
    null
  );
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);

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
      const normalAirColor = Cesium.Color.fromCssColorString("#22d3ee");
      const groundColor = Cesium.Color.fromCssColorString("#94a3b8");
      const hiColor = Cesium.Color.fromCssColorString(highlightColor);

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
                  text: (f.callsign || f.icao24).trim(),
                  font: "bold 11px monospace",
                  fillColor: Cesium.Color.WHITE,
                  showBackground: true,
                  backgroundColor:
                    Cesium.Color.fromCssColorString("#DC2626").withAlpha(0.9),
                  backgroundPadding: new Cesium.Cartesian2(5, 3),
                  pixelOffset: new Cesium.Cartesian2(0, -22),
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

        // Keep highlighted plane visibly larger and blinking bright red
        const entity = flightsSource.entities.getById(`flight-${icao}`);
        if (entity && entity.billboard) {
          entity.billboard.color = new Cesium.ConstantProperty(
            pulseOn ? redBright : redFlash
          );
          entity.billboard.scale = new Cesium.ConstantProperty(
            pulseOn ? 0.76 : 0.56
          );
        }

        // Draw temporary expanding red radar waves for 8 seconds
        if (wavesActive && wSource) {
          [phase1, phase2].forEach((p, ringIdx) => {
            const radiusM = 35_000 + p * 230_000; // 35 km -> 265 km
            const alpha = Math.max(0.05, 0.75 * (1 - p));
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
                material: Cesium.Color.fromCssColorString("#FF2E2E").withAlpha(
                  alpha * 0.25
                ),
                outline: true,
                outlineColor:
                  Cesium.Color.fromCssColorString("#FF2E2E").withAlpha(alpha),
                outlineWidth: 2,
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
      className="relative h-full w-full overflow-hidden rounded-xl border border-slate-800/80 bg-slate-950"
    >
      {/* Hover Tooltip */}
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-30 rounded-md border bg-slate-950/95 px-2.5 py-2 font-mono text-[11px] text-slate-200 shadow-xl"
          style={{
            left: Math.min(hoverInfo.x + 14, (containerRef.current?.clientWidth ?? 600) - 220),
            top: Math.max(hoverInfo.y - 10, 12),
            borderColor:
              hoverInfo.type === "flight"
                ? "#06b6d4"
                : hoverInfo.hazard?.severity === "SEV"
                ? "#ef4444"
                : "#f59e0b",
            maxWidth: 230,
          }}
        >
          {hoverInfo.type === "flight" && hoverInfo.flight && (
            <>
              <div className="mb-1 font-bold text-cyan-300">
                ✈ {(hoverInfo.flight.callsign || hoverInfo.flight.icao24).trim()}
              </div>
              <div>
                ICAO24: <span className="text-slate-400">{hoverInfo.flight.icao24}</span>
              </div>
              <div>Country: {hoverInfo.flight.origin_country || "Unknown"}</div>
              <div>
                Alt:{" "}
                {hoverInfo.flight.baro_altitude != null
                  ? `${Math.round(hoverInfo.flight.baro_altitude * 3.28084).toLocaleString()} ft`
                  : "N/A"}
              </div>
              <div>
                Speed:{" "}
                {hoverInfo.flight.velocity != null
                  ? `${Math.round(hoverInfo.flight.velocity * 1.94384)} kts`
                  : "N/A"}{" "}
                | Hdg:{" "}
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
                    hoverInfo.hazard.severity === "SEV" ? "#ef4444" : "#f59e0b",
                }}
              >
                ⚠ SIGMET {hoverInfo.hazard.hazard_id}
              </div>
              <div>
                Type: <strong>{hoverInfo.hazard.hazard_type}</strong> | Severity:{" "}
                <strong>{hoverInfo.hazard.severity}</strong>
              </div>
              {(hoverInfo.hazard.min_alt_ft != null ||
                hoverInfo.hazard.max_alt_ft != null) && (
                <div>
                  Alt Band: FL
                  {Math.round((hoverInfo.hazard.min_alt_ft ?? 0) / 100)}–FL
                  {Math.round((hoverInfo.hazard.max_alt_ft ?? 45000) / 100)}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Top-Left HUD: Live Telemetry Counters */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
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
      <div className="absolute right-3 top-3 z-20 flex flex-wrap items-center gap-1.5">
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
          onClick={() => setShowVectors((v) => !v)}
          className={`command-panel flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-mono transition ${
            showVectors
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
          onClick={handleToggle2D3D}
          className="command-panel flex items-center gap-1.5 rounded-lg border-cyan-500/50 px-2.5 py-1.5 text-[11px] font-mono text-cyan-300 transition hover:bg-cyan-500/10"
          title="Switch between Flat 2D Map and 3D Globe"
        >
          {is2D ? (
            <>
              <Globe className="h-3 w-3" />
              <span>3D GLOBE</span>
            </>
          ) : (
            <>
              <MapIcon className="h-3 w-3" />
              <span>2D MAP</span>
            </>
          )}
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
          onClick={handleZoomIn}
          className="command-panel flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-mono text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
          title="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={handleZoomOut}
          className="command-panel flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-mono text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
          title="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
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
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex items-center gap-3 rounded-lg border border-slate-800/80 bg-slate-950/80 px-3 py-1.5 text-[10px] font-mono text-slate-400">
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
