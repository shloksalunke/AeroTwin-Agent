"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  CloudLightning,
  Compass,
  Cpu,
  Globe2,
  HelpCircle,
  KeyRound,
  Layers,
  LineChart,
  MessageSquare,
  Plane,
  Radar,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import BrandMark, { Wordmark } from "@/components/BrandMark";
import HelpDialog from "@/components/HelpDialog";
import { ThemeToggle } from "@/components/ThemeProvider";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`reveal ${shown ? "in" : ""} ${className}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

const FEATURES = [
  {
    icon: Globe2,
    tag: "01 · 3D Airspace",
    title: "Live Orbital Globe",
    body: "Track airborne traffic with dead-reckoning interpolation and crisp SIGMET storm polygons without visual clutter.",
  },
  {
    icon: BrainCircuit,
    tag: "02 · Agentic Reasoning",
    title: "Auditable Spatial AI",
    body: "Ask natural questions and inspect the model's step-by-step thinking trace alongside every SQL, spatial, and globe tool call.",
  },
  {
    icon: LineChart,
    tag: "03 · Telemetry Matrix",
    title: "Executive Analytics",
    body: "Real-time altitude bands, speed profiles, hazard exposure matrices, and on-demand charts generated directly from live feeds.",
  },
  {
    icon: ShieldCheck,
    tag: "04 · Zero-Leak Keys",
    title: "Session-Only Access",
    body: "Use your own Gemini or Groq API key directly in browser session storage — never bundled, logged, or persisted to disk.",
  },
];

const HOW_TO_STEPS = [
  {
    step: "01",
    icon: KeyRound,
    title: "Get your Gemini or Groq API Key",
    body: "Create a free API key from Google AI Studio for Gemini (primary engine) and optionally a Groq Console key for instant high-speed fallback.",
    links: [
      { label: "Gemini API Key", href: "https://aistudio.google.com/apikey" },
      { label: "Groq API Key", href: "https://console.groq.com/keys" },
    ],
  },
  {
    step: "02",
    icon: Compass,
    title: "Enter the Command Center & Add Key",
    body: "Click 'Open Command Center', tap the API button in the top bar, select your provider, and paste your key. It stays strictly in your browser session.",
  },
  {
    step: "03",
    icon: MessageSquare,
    title: "Ask the Airspace Agent",
    body: "Ask about flights near severe weather, altitude distributions, or request camera fly-tos. Watch the thinking trace, tool calls, 3D globe, and charts update together.",
  },
];

export default function LandingPage() {
  const [helpOpen, setHelpOpen] = useState(false);
  const [liveStats, setLiveStats] = useState<{
    flights: number | null;
    hazards: number | null;
  }>({ flights: null, hazards: null });

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/api/health`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const flights =
          data.etl?.flights_count ?? data.active_flights ?? null;
        const hazards = data.etl?.hazards_count ?? null;
        setLiveStats({ flights, hazards });
      })
      .catch(() => {
        // silent fallback when backend is sleeping
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-canvas text-ink-primary">
      {/* Subtle architectural grid */}
      <div className="pointer-events-none fixed inset-0 bg-aviation-grid opacity-60" />

      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-border-subtle bg-canvas/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="group flex items-center gap-3">
            <BrandMark className="h-9 w-9 transition-transform duration-300 group-hover:scale-105" />
            <Wordmark />
          </Link>

          <nav className="hidden items-center gap-7 md:flex">
            <a
              href="#capabilities"
              className="text-sm font-medium text-ink-secondary transition hover:text-copper"
            >
              Capabilities
            </a>
            <a
              href="#how-to-use"
              className="text-sm font-medium text-ink-secondary transition hover:text-copper"
            >
              How to Use
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              title="How to use AeroTwin"
              aria-label="How to use AeroTwin"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink-secondary transition hover:border-copper/50 hover:text-copper"
            >
              <HelpCircle className="h-4 w-4" strokeWidth={1.8} />
            </button>
            <Link
              href="/dashboard"
              className="btn-primary !py-2 !px-4 !text-xs sm:!text-sm"
            >
              <span>Open Dashboard</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section with Flight Background */}
      <section className="relative isolate overflow-hidden border-b border-border-subtle">
        {/* Background Aircraft Image */}
        <div className="absolute inset-0 -z-10">
          <img
            src="/hero-flight.jpg"
            alt="Long-range aircraft cruising above golden-hour clouds"
            className="h-full w-full object-cover object-center opacity-55 dark:opacity-50"
          />
          {/* Theme-aware luxury editorial gradient scrim */}
          <div className="absolute inset-0 bg-gradient-to-r from-canvas via-canvas/85 to-canvas/35 dark:from-canvas dark:via-canvas/80 dark:to-canvas/30" />
          <div className="absolute inset-0 bg-gradient-to-t from-canvas via-transparent to-canvas/40" />
        </div>

        {/* Animated Flight Trajectory Arc */}
        <svg
          viewBox="0 0 1200 420"
          className="pointer-events-none absolute inset-x-0 top-12 -z-10 mx-auto w-full max-w-7xl opacity-45"
          aria-hidden="true"
        >
          <path
            d="M 40 320 Q 520 90 1160 150"
            fill="none"
            stroke="var(--gold)"
            strokeWidth="1.25"
            strokeDasharray="6 6"
            className="animate-dash-flow"
          />
          <circle cx="40" cy="320" r="3.5" fill="var(--accent)" />
          <circle cx="1160" cy="150" r="3.5" fill="var(--gold)" />
        </svg>

        <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-28 lg:py-32">
          <div className="max-w-3xl">
            {/* Status Pill */}
            <div
              className="inline-flex items-center gap-2.5 rounded-full border border-border-strong bg-surface/85 px-3.5 py-1.5 backdrop-blur-md animate-fade-up"
              style={{ animationDelay: "40ms" }}
            >
              <span className="h-2 w-2 rounded-full bg-copper animate-pulse-soft" />
              <span className="eyebrow text-ink-secondary">
                Autonomous Airspace Command
              </span>
              {liveStats.flights !== null && (
                <>
                  <span className="h-3 w-px bg-border-strong" />
                  <span className="font-mono text-[11px] font-medium text-copper">
                    {liveStats.flights.toLocaleString()} live flights
                  </span>
                </>
              )}
            </div>

            {/* Editorial Headline */}
            <h1
              className="mt-7 font-serif text-4xl font-medium leading-[1.06] tracking-tight text-ink-primary sm:text-6xl lg:text-[4.25rem] animate-fade-up"
              style={{ animationDelay: "120ms" }}
            >
              Precision intelligence for{" "}
              <span className="italic text-shimmer-luxury">
                every flight in the sky.
              </span>
            </h1>

            <p
              className="mt-6 max-w-2xl text-base leading-relaxed text-ink-secondary sm:text-lg animate-fade-up"
              style={{ animationDelay: "200ms" }}
            >
              AeroTwin unifies live ADS-B flight telemetry, NOAA severe weather
              polygons, and an auditable spatial AI agent inside a single
              3D command surface.
            </p>

            {/* Primary Actions */}
            <div
              className="mt-9 flex flex-wrap items-center gap-3.5 animate-fade-up"
              style={{ animationDelay: "280ms" }}
            >
              <Link href="/dashboard" className="btn-primary group">
                <Plane className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                <span>Launch Command Center</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
              </Link>

              <a href="#how-to-use" className="btn-ghost">
                <HelpCircle className="h-4 w-4 text-copper" />
                <span>How to Use</span>
              </a>
            </div>

            {/* Subtle Executive Telemetry Strip */}
            <div
              className="mt-14 grid max-w-xl grid-cols-3 gap-4 border-t border-border-strong pt-6 animate-fade-up"
              style={{ animationDelay: "360ms" }}
            >
              <div>
                <p className="eyebrow text-ink-muted">Telemetry</p>
                <p className="mt-1 font-serif text-xl font-medium text-ink-primary">
                  OpenSky ADS-B
                </p>
              </div>
              <div>
                <p className="eyebrow text-ink-muted">Hazards</p>
                <p className="mt-1 font-serif text-xl font-medium text-ink-primary">
                  NOAA SIGMETs
                </p>
              </div>
              <div>
                <p className="eyebrow text-ink-muted">Intelligence</p>
                <p className="mt-1 font-serif text-xl font-medium text-ink-primary">
                  Gemini & Groq
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Section */}
      <section
        id="capabilities"
        className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-24"
      >
        <Reveal>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="eyebrow text-copper">Architecture</p>
              <h2 className="mt-2 font-serif text-3xl font-medium tracking-tight text-ink-primary sm:text-4xl">
                Built for clarity under pressure.
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-ink-muted">
              Every surface — from the 3D globe to the telemetry matrix and AI
              reasoning stream — is engineered for zero noise.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feat, i) => (
            <Reveal key={feat.title} delay={i * 80}>
              <div className="luxury-panel group flex h-full flex-col justify-between p-6 transition duration-300 hover:-translate-y-1 hover:border-copper/40">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="eyebrow text-ink-muted">{feat.tag}</span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-copper/25 bg-copper-soft text-copper transition group-hover:bg-copper group-hover:text-white">
                      <feat.icon className="h-4 w-4" strokeWidth={1.8} />
                    </span>
                  </div>
                  <h3 className="mt-5 font-serif text-xl font-medium text-ink-primary">
                    {feat.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
                    {feat.body}
                  </p>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* How to Use Section */}
      <section
        id="how-to-use"
        className="border-t border-border-subtle bg-elevated/45"
      >
        <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-24">
          <Reveal>
            <div className="max-w-2xl">
              <p className="eyebrow text-copper">How to Use</p>
              <h2 className="mt-2 font-serif text-3xl font-medium tracking-tight text-ink-primary sm:text-4xl">
                From API key to live airspace in under a minute.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-secondary sm:text-base">
                Follow these three steps to connect your preferred LLM key and
                start querying live global flight data.
              </p>
            </div>
          </Reveal>

          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {HOW_TO_STEPS.map((item, i) => (
              <Reveal key={item.step} delay={i * 90}>
                <div className="luxury-panel flex h-full flex-col justify-between p-6 sm:p-7">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold tracking-widest text-copper">
                        STEP {item.step}
                      </span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold/30 bg-gold-soft text-gold">
                        <item.icon className="h-4 w-4" strokeWidth={1.8} />
                      </div>
                    </div>
                    <h3 className="mt-5 font-serif text-xl font-medium text-ink-primary">
                      {item.title}
                    </h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
                      {item.body}
                    </p>
                  </div>

                  {item.links && (
                    <div className="mt-6 flex flex-wrap gap-2 border-t border-border-subtle pt-4">
                      {item.links.map((lnk) => (
                        <a
                          key={lnk.href}
                          href={lnk.href}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-copper/30 bg-copper-soft px-3 py-1.5 font-mono text-[11px] font-medium text-copper transition hover:bg-copper hover:text-white"
                        >
                          {lnk.label}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal delay={200}>
            <div className="mt-12 flex flex-col items-start justify-between gap-5 rounded-2xl border border-border-strong bg-surface p-6 shadow-card sm:flex-row sm:items-center sm:p-8">
              <div>
                <p className="eyebrow text-gold">Ready for takeoff</p>
                <h3 className="mt-1.5 font-serif text-2xl font-medium text-ink-primary">
                  Step into the AeroTwin Command Center
                </h3>
              </div>
              <Link href="/dashboard" className="btn-primary shrink-0">
                <Sparkles className="h-4 w-4" />
                <span>Open Dashboard</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-border-subtle bg-canvas">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-5 py-7 sm:flex-row sm:px-8">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-6 w-6" glow={false} />
            <span className="font-serif text-sm font-medium text-ink-primary">
              AeroTwin
            </span>
            <span className="text-xs text-ink-muted">
              · Autonomous Airspace Intelligence
            </span>
          </div>
          <div className="flex items-center gap-5 text-xs text-ink-muted">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="transition hover:text-copper"
            >
              How to Use
            </button>
            <Link href="/dashboard" className="transition hover:text-copper">
              Command Center
            </Link>
          </div>
        </div>
      </footer>

      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
