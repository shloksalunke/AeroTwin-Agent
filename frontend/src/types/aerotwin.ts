export type LLMProvider = "gemini" | "groq";

export interface Flight {
  icao24: string;
  callsign: string | null;
  origin_country: string | null;
  longitude: number;
  latitude: number;
  baro_altitude: number | null;
  velocity: number | null;
  true_track: number | null;
  vertical_rate: number | null;
  on_ground: boolean;
  last_contact?: number | null;
  squawk?: string | null;
  updated_at?: string;
}

export interface GeoJsonPolygon {
  type: "Polygon" | "MultiPolygon";
  coordinates: number[][][] | number[][][][];
}

export interface WeatherHazard {
  hazard_id: string;
  hazard_type: string; // e.g., 'TURB', 'TS', 'ICE', 'VA'
  severity: string;    // e.g., 'SEV', 'MOD', 'LGT'
  min_alt_ft?: number | null;
  max_alt_ft?: number | null;
  valid_from?: string | null;
  valid_to?: string | null;
  polygon_coords: GeoJsonPolygon | Record<string, unknown> | string;
  raw_text?: string | null;
}

export interface HighlightedFlight {
  icao24: string;
  callsign?: string;
  lat: number;
  lng: number;
  altitude_m?: number | null;
  color?: string;
}

export interface GlobeStormOverlayItem {
  hazard_id: string;
  hazard_type: string;
  severity: string;
  polygon: GeoJsonPolygon | Record<string, unknown>;
  color?: string;
  opacity?: number;
}

export type GlobeAction =
  | "fly_to"
  | "highlight_flights"
  | "clear_highlights"
  | "show_storm_overlay"
  | "reset_view";

export interface GlobeCommand {
  action: GlobeAction;
  coordinates?: {
    lat: number;
    lng: number;
  };
  lat?: number;
  lng?: number;
  altitude?: number;
  zoom?: number;
  animationDurationMs?: number;
  flight_ids?: string[];
  flights?: HighlightedFlight[];
  highlight_color?: string;
  storms?: GlobeStormOverlayItem[];
  visible?: boolean;
  _issuedAt?: number;
}

export interface ChartConfig {
  chartType: "bar" | "line" | "scatter" | "area";
  title?: string;
  data: Array<Record<string, string | number | null>>;
  xKey?: string;
  yKey?: string;
  colors?: Record<string, string> | string[];
  chartConfig?: {
    type?: "bar" | "line" | "scatter" | "area";
    keys?: string[];
    colors?: Record<string, string>;
    xAxisKey?: string;
    metric?: string;
  };
}

export interface ToolCallEvent {
  id: string;
  tool: string;
  args?: Record<string, unknown>;
  result?: string;
  status: "running" | "completed" | "error";
  timestamp: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  thinking?: string[];
  toolCalls?: ToolCallEvent[];
  provider?: LLMProvider;
  timestamp: string;
  isStreaming?: boolean;
  error?: string;
}

export interface EtlStatus {
  last_run?: string | null;
  mode?: "live" | "simulation" | string;
  flights_count?: number;
  hazards_count?: number;
  [key: string]: unknown;
}

export interface HealthStatus {
  status: string;
  database?: string;
  etl?: EtlStatus;
  ws_clients?: number;
  /** Legacy fields kept optional for backwards compatibility. */
  simulation_mode?: boolean;
  last_etl_sync?: string | null;
  active_flights?: number;
}

/** True when the backend reports a healthy, database-backed feed. */
export function isBackendHealthy(health: HealthStatus | null): boolean {
  return health?.status === "ok" || health?.status === "healthy";
}
