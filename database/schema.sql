-- Enable vector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Live flight telemetry (refreshed every 15 min by ETL)
CREATE TABLE IF NOT EXISTS live_flights (
    icao24 VARCHAR(10) PRIMARY KEY,
    callsign VARCHAR(20),
    origin_country VARCHAR(60),
    longitude FLOAT,
    latitude FLOAT,
    baro_altitude FLOAT,
    velocity FLOAT,
    true_track FLOAT,
    vertical_rate FLOAT,
    on_ground BOOLEAN,
    last_contact BIGINT,
    squawk VARCHAR(10),
    fetched_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Weather hazards / SIGMETs
CREATE TABLE IF NOT EXISTS weather_hazards (
    hazard_id VARCHAR(50) PRIMARY KEY,
    hazard_type VARCHAR(30),
    severity VARCHAR(20),
    description TEXT,
    polygon_coords JSONB,
    valid_from TIMESTAMPTZ,
    valid_to TIMESTAMPTZ,
    raw_json JSONB,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Aviation docs for RAG (NOTAMs, diversion protocols, safety rules)
CREATE TABLE IF NOT EXISTS aviation_docs (
    id SERIAL PRIMARY KEY,
    doc_type VARCHAR(50),
    title VARCHAR(200),
    content TEXT,
    source VARCHAR(100),
    embedding vector(384),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- HNSW index for fast similarity search
CREATE INDEX IF NOT EXISTS aviation_docs_embedding_idx
    ON aviation_docs USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- Agent audit logs
CREATE TABLE IF NOT EXISTS agent_audit_logs (
    id SERIAL PRIMARY KEY,
    session_id VARCHAR(50),
    user_query TEXT,
    provider VARCHAR(20),
    tools_called JSONB,
    rag_context TEXT,
    final_response TEXT,
    latency_ms INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed aviation_docs with NOTAMs, diversion protocols, safety rules
INSERT INTO aviation_docs (doc_type, title, content, source) VALUES
('NOTAM', 'KJFK Airport Construction Notice', 'NOTAM KJFK: Runway 13L/31R closed for resurfacing 2200-0600Z daily until 2026-12-31. All aircraft use 13R/31L or 4L/22R. ILS approaches affected on 31R. Contact ground control on 121.9 for updated taxi procedures.', 'FAA NOTAM System'),
('NOTAM', 'EGLL Heathrow Noise Abatement', 'NOTAM EGLL: Preferential runway operations in effect. Runway 27L preferred for arrivals 0600-2300 local. Night restrictions apply 2300-0600: no departures runway 09L/09R. Noise sensitive areas west of airport require reduced power approaches.', 'NATS UK'),
('NOTAM', 'RJTT Tokyo Haneda GPS Interference', 'NOTAM RJTT: GPS signal degradation reported in Tokyo TMA at altitudes below FL150. Pilots should cross-check with VOR/DME navigation. RNAV approaches may be unreliable. Conventional ILS approaches recommended as primary.', 'JCAB Japan'),
('DIVERSION_PROTOCOL', 'Emergency Fuel Diversion Procedure', 'When declaring minimum fuel (MAYDAY FUEL or PAN PAN FUEL): 1) Declare emergency on 121.5 MHz. 2) Request immediate vectors to nearest suitable airport. 3) Calculate fuel remaining vs distance to alternates. 4) Consider diversion to: JFK, BOS, PHL for KZNY airspace; LAX, SFO, LAS for KZLA. Minimum fuel = fuel to destination + 30 min fixed reserve + alternate fuel.', 'ICAO Doc 4444'),
('DIVERSION_PROTOCOL', 'Severe Turbulence Avoidance', 'On encountering severe turbulence (>1g vertical acceleration): 1) Reduce to turbulence penetration speed (Vb). 2) Set autopilot altitude hold OFF. 3) Maintain pitch attitude, do not chase altitude. 4) Request deviation 20-30nm lateral or FL+/-40 vertical. 5) SIGMET CB cells: maintain 20nm lateral separation. Report PIREPs on ACARS or voice.', 'FAA AIM Chapter 7'),
('DIVERSION_PROTOCOL', 'Volcanic Ash Avoidance', 'ICAO volcanic ash avoidance: 1) Do not fly through visible ash cloud. 2) If ash encountered: idle thrust, exit cloud immediately. 3) Restart engines if flameout occurs: use windmill start above FL250. 4) Avoid area depicted in SIGMET VOLCANIC ASH. 5) VAACs (Volcanic Ash Advisory Centers): London, Washington, Montreal, Buenos Aires, Darwin, Tokyo, Toulouse, Anchorage, Nadi, Wellington, Pretoria, Montreal.', 'ICAO Doc 9974'),
('SAFETY_RULE', 'RVSM Airspace Requirements', 'Reduced Vertical Separation Minima (RVSM): 1000ft separation between FL290-FL410. Requirements: approved altimetry system, autopilot altitude hold, ATC Mode C transponder. Aircraft not RVSM approved must remain below FL290 or above FL430 unless emergency. RVSM monitoring by RMA (Regional Monitoring Agency) mandatory.', 'ICAO Doc 4444 Chapter 3'),
('SAFETY_RULE', 'TCAS Resolution Advisory Compliance', 'TCAS II RA compliance is MANDATORY. 1) Immediately follow RA: do not delay for ATC clearance. 2) Adjust vertical speed to green arc (clear of conflict). 3) Return to ATC clearance after RA resolved. 4) Report all RAs to ATC as soon as workload permits. 5) Crossing/reversal RAs: comply immediately without hesitation. Non-compliance with RA is violation of ICAO Annex 2.', 'ICAO Annex 2, Section 3.3.5'),
('SAFETY_RULE', 'Windshear Recovery Procedure', 'On windshear warning (predictive or reactive): 1) TOGA thrust immediately. 2) Rotate to go-around attitude (15 degrees). 3) Do NOT retract gear/flaps until clear. 4) Call "WINDSHEAR" to crew. 5) If stick pusher activates: do not fight it. Recovery altitude minimum 400ft AGL. Report windshear encounter to ATC with intensity (light/moderate/severe) and altitude.', 'Boeing FCTM'),
('SIGMET', 'Active SIGMET: North Atlantic Turbulence', 'SIGMET NOVEMBER 1: Valid 2100Z-0300Z. Severe turbulence forecast over North Atlantic between FL350-FL450. Coordinates: 50N 030W to 55N 020W to 60N 010W to 55N 040W. Associated with active jet stream deviation. Recommend avoidance or altitude change to FL330 or FL470.', 'ICAO EUR/NAT'),
('SIGMET', 'Active SIGMET: Caribbean TS Activity', 'SIGMET TANGO 3: Valid 1800Z-0000Z. Tropical Storm activity Caribbean Basin. Embedded CB to FL550. Area: 15N 070W to 20N 060W to 25N 075W to 15N 070W. Severe icing, severe turbulence, hail possible. All aircraft avoid area. Coordinate with Miami ARTCC for routing alternatives via northern or southern routes.', 'Miami ARTCC'),
('FLIGHT_RULE', 'Oceanic Track System Navigation', 'North Atlantic Tracks (NATs): Published daily by Shanwick and Gander OACs. Westbound tracks (A-Z) active 1130Z-1900Z. Eastbound tracks (Z-A) active 0100Z-0800Z. SELCAL mandatory. HF radio primary, SATCOM secondary. Position reports at: OTS entry, every 10 degrees longitude, OTS exit. Fuel planning: include ETOPS fuel for twin-engine aircraft.', 'NAT Doc 007');

