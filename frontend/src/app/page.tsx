"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  CloudLightning,
  Cpu,
  Gauge,
  Globe2,
  HelpCircle,
  KeyRound,
  Layers,
  LineChart,
  MessageSquare,
  Plane,
  Radar,
  Radio,
  Rocket,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import BrandMark, { Wordmark } from "@/components/BrandMark";
import HelpDialog from "@/components/HelpDialog";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

/* ------------------------------------------------------------------ */
/* Scroll reveal                                                       */
/* ------------------------------------------------------------------ */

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
      { threshold: 0.12, rootMargin: "0px 0px -60px 0px" }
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

/* ------------------------------------------------------------------ */
/* Hero airspace scope                                                 */
/* ------------------------------------------------------------------ */

const BLIPS = [
  { top: "24%", left: "63%", rotate: 42, delay: "0s" },
  { top: "57%", left: "73%", rotate: 118, delay: "0.7s" },
  { top: "71%", left: "37%", rotate: 208, delay: "1.4s" },
  { top: "35%", left: "29%", rotate: 296, delay: "2.1s" },
  { top: "47%", left: "52%", rotate: 165, delay: "2.8s" },
  { top: "79%", left: "58%", rotate: 340, delay: "3.5s" },
];

function AirspaceScope({
  flights,
  hazards,
}: {
  flights: number | null;
  hazards: number | null;
}) {
  return (
    <div className="relative mx-auto w-full max-w-[520px]">
      <div className="absolute inset-6 -z-10 rounded-full bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.22),transparent_68%)] blur-2xl" />

      <div className="relative aspect-square">
        {/* Orbit ring */}
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-[-6%] h-[112%] w-[112%] text-ice/25"
          aria-hidden="true"
        >
          <ellipse
            cx="50"
            cy="50"
            rx="48"
            ry="26"
            transform="rotate(-24 50 50)"
            fill="none"
            stroke="currentColor"
            strokeWidth="0.3"
            strokeDasharray="2 3"
            className="animate-dash-flow"
          />
          <circle cx="88" cy="35" r="1.1" fill="#F5B84A" />
        </svg>

        <div className="absolute inset-0 overflow-hidden rounded-full border border-white/10 bg-[#05080f]/85 shadow-[0_0_90px_-25px_rgba(34,211,238,0.45)] backdrop-blur-sm">
          {/* Grid inside scope */}
          <div className="absolute inset-0 bg-grid-fine opacity-40" />

          {/* Radar sweep */}
          <div className="absolute inset-0 animate-radar">
            <div className="absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,rgba(34,211,238,0.34),rgba(34,211,238,0.06)_18%,transparent_34%)]" />
          </div>

          {/* Range rings */}
          <div className="absolute inset-[10%] rounded-full border border-white/[0.07]" />
          <div className="absolute inset-[24%] rounded-full border border-white/[0.06]" />
          <div className="absolute inset-[38%] rounded-full border border-white/[0.05]" />
          <div className="absolute inset-[52%] rounded-full border border-white/[0.05]" />

          {/* Crosshair */}
          <div className="absolute left-1/2 top-[6%] h-[88%] w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-white/[0.08] to-transparent" />
          <div className="absolute top-1/2 left-[6%] h-px w-[88%] -translate-y-1/2 bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />

          {/* Traffic blips */}
          {BLIPS.map((b, i) => (
            <div
              key={i}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{ top: b.top, left: b.left }}
            >
              <span
                className="absolute inset-0 rounded-full bg-jet/40 animate-pulse-ring"
                style={{ animationDelay: b.delay }}
              />
              <Plane
                className="relative h-3.5 w-3.5 text-ice drop-shadow-[0_0_6px_rgba(125,211,252,0.9)]"
                style={{ transform: `rotate(${b.rotate}deg)` }}
                strokeWidth={1.8}
              />
            </div>
          ))}

          {/* Center node */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <span className="absolute -inset-4 rounded-full border border-jet/30" />
            <span className="block h-2.5 w-2.5 rounded-full bg-jet shadow-[0_0_18px_4px_rgba(34,211,238,0.55)]" />
          </div>

          {/* Corner brackets */}
          <span className="absolute left-5 top-5 h-4 w-4 rounded-tl border-l border-t border-ice/30" />
          <span className="absolute right-5 top-5 h-4 w-4 rounded-tr border-r border-t border-ice/30" />
          <span className="absolute bottom-5 left-5 h-4 w-4 rounded-bl border-b border-l border-ice/30" />
          <span className="absolute bottom-5 right-5 h-4 w-4 rounded-br border-b border-r border-ice/30" />

          {/* Scope label */}
          <div className="absolute inset-x-0 bottom-6 flex flex-col items-center gap-1">
            <span className="eyebrow text-[8px] text-ice/60">airspace scope</span>
            <span className="font-mono text-[9px] text-slate-500">
              {flights != null ? `${flights.toLocaleString()} contacts` : "acquiring signal"}
              <span className="mx-1.5 text-slate-700">/</span>
              {hazards != null ? `${hazards} sigmet` : "—"}
            </span>
          </div>
        </div>

        {/* Floating telemetry chips */}
        <div className="absolute -left-3 top-[22%] hidden animate-float rounded-lg border border-white/10 bg-ink-900/90 px-2.5 py-1.5 shadow-panel backdrop-blur sm:block">
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-slate-500">
            fl350
          </p>
          <p className="font-mono text-[11px] text-ice">482 kt · 0 fpm</p>
        </div>

        <div
          className="absolute -right-2 bottom-[24%] hidden animate-float rounded-lg border border-ember/25 bg-ink-900/90 px-2.5 py-1.5 shadow-panel backdrop-blur sm:block"
          style={{ animationDelay: "1.6s" }}
        >
          <p className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.16em] text-ember/80">
            <CloudLightning className="h-2.5 w-2.5" /> sigmet
          </p>
          <p className="font-mono text-[11px] text-slate-200">severe · fl280+</p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

const CAPABILITIES = [
  { icon: Radar, label: "OpenSky ADS-B", note: "Live positions" },
  { icon: CloudLightning, label: "NOAA SIGMETs", note: "Hazard polygons" },
  { icon: Cpu, label: "Gemini → Groq", note: "Provider failover" },
  { icon: Layers, label: "MCP tool layer", note: "4 spatial tools" },
];

const FEATURES = [
  {
    icon: BrainCircuit,
    title: "Spatial reasoning",
    body: "The agent computes storm intersections, altitude bands and proximity, then explains the answer with the exact aircraft involved.",
    tag: "reasoning",
  },
  {
    icon: Radar,
    title: "Live telemetry fusion",
    body: "ADS-B positions and SIGMET polygons refresh on a 30-second cadence, with dead-reckoning interpolation between polls.",
    tag: "telemetry",
  },
  {
    icon: LineChart,
    title: "Generated analytics",
    body: "Ask for a chart and the visualization tool builds it on the spot — altitude profiles, regional traffic, severity splits.",
    tag: "visualization",
  },
  {
    icon: ShieldCheck,
    title: "Keys stay local",
    body: "Provider credentials live in your session or the backend environment. Nothing is bundled, logged or persisted to disk.",
    tag: "security",
  },
];

interface SetupStep {
  icon: React.ElementType;
  title: string;
  body: string;
  links?: { label: string; href: string }[];
}

const STEPS: SetupStep[] = [
  {
    icon: KeyRound,
    title: "Collect two API keys",
    body: "AeroTwin runs Gemini as primary and Groq as fallback. Create a free key in Google AI Studio, and a second one in the Groq console.",
    links: [
      { label: "Gemini key", href: "https://aistudio.google.com/apikey" },
      { label: "Groq key", href: "https://console.groq.com/keys" },
    ],
  },
  {
    icon: Rocket,
    title: "Add them once",
    body: "Paste the key into API Settings inside the command center — it stays in this browser session. For a shared deployment, set the variables in backend/.env instead.",
  },
  {
    icon: MessageSquare,
    title: "Open the command center",
    body: "The dashboard streams live aircraft, SIGMET polygons and the 3D globe. No key is required to explore the telemetry itself.",
  },
  {
    icon: Sparkles,
    title: "Ask in plain language",
    body: "Try “find flights inside severe turbulence”. The agent plans, calls its tools, streams the reasoning, and moves the globe to the answer.",
  },
];

const PROMPTS = [
  "Find flights inside severe turbulence",
  "Show altitude distribution of airborne flights",
  "Chart traffic by origin country",
];

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function LandingPage() {
  const [helpOpen, setHelpOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [stats, setStats] = useState<{
    flights: number | null;
    hazards: number | null;
  }>({ flights: null, hazards: null });

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch(`${API_BASE}/api/flights`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`${API_BASE}/api/weather`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([f, w]) => {
      if (!alive) return;
      const flightCount =
        typeof f?.count === "number"
          ? f.count
          : Array.isArray(f?.flights)
            ? f.flights.length
            : null;
      const hazardCount =
        typeof w?.count === "number"
          ? w.count
          : Array.isArray(w?.hazards)
            ? w.hazards.length
            : null;
      setStats({ flights: flightCount, hazards: hazardCount });
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-ink-950">
      {/* Ambient background */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute left-1/2 top-[-18%] h-[620px] w-[980px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(34,211,238,0.16),transparent_66%)] blur-2xl" />
        <div className="absolute right-[-12%] top-[26%] h-[460px] w-[460px] rounded-full bg-[radial-gradient(circle,rgba(139,124,246,0.16),transparent_70%)] blur-3xl" />
        <div className="absolute bottom-[-10%] left-[-8%] h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(245,184,74,0.08),transparent_70%)] blur-3xl" />
        <div className="absolute inset-0 bg-grid mask-fade opacity-70" />
      </div>

      {/* Navigation */}
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
          scrolled
            ? "border-b border-white/[0.07] bg-ink-950/85 backdrop-blur-xl"
            : "border-b border-transparent"
        }`}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandMark className="h-9 w-9" />
            <Wordmark />
          </Link>

          <nav className="hidden items-center gap-8 md:flex">
            {[
              { label: "Platform", href: "#platform" },
              { label: "How it works", href: "#how" },
              { label: "Command center", href: "#launch" },
            ].map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="text-[13px] font-medium text-slate-400 transition hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-slate-400 transition hover:border-ice/40 hover:text-ice"
              aria-label="How to use"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
            <Link
              href="/dashboard"
              className="group inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-[12.5px] font-medium text-white transition hover:border-jet/40 hover:bg-jet/10"
            >
              Open dashboard
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative px-5 pb-24 pt-32 sm:px-8 lg:pb-32 lg:pt-40">
        <div className="mx-auto grid max-w-7xl items-center gap-16 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <Reveal>
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-jet opacity-70" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-jet" />
                </span>
                <span className="eyebrow text-[9px] text-slate-300">
                  Spatial AI agent for live airspace
                </span>
              </span>
            </Reveal>

            <Reveal delay={90}>
              <h1 className="mt-7 font-display text-[2.65rem] font-semibold leading-[1.03] tracking-[-0.035em] text-white sm:text-[3.4rem] lg:text-[4.05rem]">
                A living
                <br />
                <span className="text-shimmer">digital twin</span> of the sky.
              </h1>
            </Reveal>

            <Reveal delay={180}>
              <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-slate-400">
                AeroTwin fuses live flight telemetry and NOAA SIGMETs into a single
                spatial command surface. Ask a question in plain language — the agent
                reasons, calls its tools, and moves the globe to the answer.
              </p>
            </Reveal>

            <Reveal delay={260}>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link href="/dashboard" className="btn-primary group">
                  Launch command center
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </Link>
                <a href="#how" className="btn-ghost">
                  How it works
                </a>
              </div>
            </Reveal>

            <Reveal delay={340}>
              <div className="mt-11 grid grid-cols-2 gap-x-6 gap-y-6 border-t border-white/[0.07] pt-7 sm:grid-cols-4">
                {[
                  {
                    value:
                      stats.flights != null
                        ? stats.flights.toLocaleString()
                        : "—",
                    label: "Aircraft in view",
                  },
                  {
                    value: stats.hazards != null ? String(stats.hazards) : "—",
                    label: "Active SIGMETs",
                  },
                  { value: "04", label: "Agent tools" },
                  { value: "G → Q", label: "Model routing" },
                ].map((stat) => (
                  <div key={stat.label}>
                    <p className="font-display text-[26px] font-semibold tracking-tight text-white">
                      {stat.value}
                    </p>
                    <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.18em] text-slate-500">
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>
            </Reveal>
          </div>

          <Reveal delay={220} className="lg:pl-4">
            <AirspaceScope flights={stats.flights} hazards={stats.hazards} />
          </Reveal>
        </div>
      </section>

      {/* Capability strip */}
      <section className="border-y border-white/[0.06] bg-white/[0.015]">
        <div className="mx-auto grid max-w-7xl grid-cols-2 divide-white/[0.06] px-5 sm:px-8 lg:grid-cols-4 lg:divide-x">
          {CAPABILITIES.map((cap) => (
            <div
              key={cap.label}
              className="flex items-center gap-3 px-1 py-5 lg:justify-center lg:px-6"
            >
              <cap.icon className="h-4 w-4 shrink-0 text-ice/70" strokeWidth={1.7} />
              <div>
                <p className="text-[12.5px] font-medium text-slate-200">{cap.label}</p>
                <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-slate-500">
                  {cap.note}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Platform */}
      <section id="platform" className="px-5 py-24 sm:px-8 lg:py-32">
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20">
            <Reveal>
              <div className="lg:sticky lg:top-28">
                <p className="eyebrow text-jet/70">The platform</p>
                <h2 className="mt-4 font-display text-[2.1rem] font-semibold leading-[1.1] tracking-[-0.03em] text-white sm:text-[2.6rem]">
                  Built for operators,
                  <br />
                  not dashboards.
                </h2>
                <p className="mt-5 max-w-md text-[14.5px] leading-relaxed text-slate-400">
                  Most airspace tools show you more panels. AeroTwin answers the question
                  you actually asked — with the aircraft, the hazard and the geometry
                  behind it.
                </p>
                <div className="mt-8 flex items-center gap-4 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
                  <Gauge className="h-5 w-5 text-ember" strokeWidth={1.7} />
                  <div>
                    <p className="text-[12.5px] font-medium text-slate-200">
                      30s telemetry cadence
                    </p>
                    <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-slate-500">
                      dead-reckoned between polls
                    </p>
                  </div>
                </div>
              </div>
            </Reveal>

            <div className="grid gap-4 sm:grid-cols-2">
              {FEATURES.map((feature, i) => (
                <Reveal key={feature.title} delay={i * 80}>
                  <div className="group relative h-full overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.02] p-6 transition duration-300 hover:-translate-y-1 hover:border-ice/25 hover:bg-white/[0.035]">
                    <div className="pointer-events-none absolute -right-16 -top-16 h-32 w-32 rounded-full bg-jet/[0.07] blur-2xl transition group-hover:bg-jet/[0.14]" />
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-ink-950/60">
                      <feature.icon className="h-[18px] w-[18px] text-ice" strokeWidth={1.7} />
                    </div>
                    <p className="mt-5 font-mono text-[9px] uppercase tracking-[0.2em] text-slate-600">
                      {feature.tag}
                    </p>
                    <h3 className="mt-1.5 font-display text-[17px] font-semibold tracking-tight text-white">
                      {feature.title}
                    </h3>
                    <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
                      {feature.body}
                    </p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* How to use */}
      <section
        id="how"
        className="relative border-y border-white/[0.06] bg-white/[0.012] px-5 py-24 sm:px-8 lg:py-32"
      >
        <div className="mx-auto grid max-w-7xl gap-14 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20">
          <Reveal>
            <div className="lg:sticky lg:top-28">
              <p className="eyebrow text-ember/80">Setup</p>
              <h2 className="mt-4 font-display text-[2.1rem] font-semibold leading-[1.1] tracking-[-0.03em] text-white sm:text-[2.6rem]">
                From keys to
                <br />
                command in four steps.
              </h2>
              <p className="mt-5 max-w-md text-[14.5px] leading-relaxed text-slate-400">
                You need one model key to talk to the agent. The telemetry layer runs
                without it, so you can open the dashboard and explore the airspace first.
              </p>

              <div className="mt-8 overflow-hidden rounded-xl border border-white/[0.08] bg-ink-950/80">
                <div className="flex items-center gap-2 border-b border-white/[0.06] px-3.5 py-2">
                  <Terminal className="h-3 w-3 text-jet" />
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-slate-500">
                    backend/.env
                  </span>
                </div>
                <pre className="overflow-x-auto px-4 py-3.5 font-mono text-[11.5px] leading-relaxed text-slate-300">
{`GEMINI_API_KEY=your_gemini_key
GROQ_API_KEY=your_groq_key`}
                </pre>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                {PROMPTS.map((p) => (
                  <span
                    key={p}
                    className="rounded-full border border-white/10 bg-white/[0.02] px-2.5 py-1 text-[11px] text-slate-400"
                  >
                    {p}
                  </span>
                ))}
              </div>
            </div>
          </Reveal>

          <div className="relative">
            <div className="absolute left-[19px] top-4 bottom-4 w-px bg-gradient-to-b from-jet/40 via-white/10 to-transparent" />
            <div className="space-y-4">
              {STEPS.map((step, i) => (
                <Reveal key={step.title} delay={i * 90}>
                  <div className="relative flex gap-5">
                    <div className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-ink-900 shadow-panel">
                      <step.icon className="h-4 w-4 text-ice" strokeWidth={1.7} />
                    </div>
                    <div className="flex-1 rounded-2xl border border-white/[0.07] bg-ink-900/60 p-5 transition hover:border-white/[0.12]">
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-mono text-[10px] text-jet/70">
                          0{i + 1}
                        </span>
                        <h3 className="font-display text-[16px] font-semibold tracking-tight text-white">
                          {step.title}
                        </h3>
                      </div>
                      <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
                        {step.body}
                      </p>
                      {step.links && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {step.links.map((link) => (
                            <a
                              key={link.label}
                              href={link.href}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 font-mono text-[10.5px] text-ice transition hover:border-ice/40 hover:bg-ice/[0.06]"
                            >
                              {link.label}
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Launch */}
      <section id="launch" className="px-5 py-24 sm:px-8 lg:py-32">
        <Reveal className="mx-auto max-w-7xl">
          <div className="relative overflow-hidden rounded-[28px] border border-white/[0.08] bg-ink-900 px-6 py-14 sm:px-14">
            <div className="pointer-events-none absolute inset-0 bg-grid-fine opacity-30" />
            <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-jet/15 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-28 -right-16 h-80 w-80 rounded-full bg-agent/15 blur-3xl" />

            <div className="relative flex flex-col items-start justify-between gap-10 lg:flex-row lg:items-center">
              <div className="max-w-xl">
                <div className="flex items-center gap-3">
                  <BrandMark className="h-11 w-11" />
                  <Wordmark className="text-lg" />
                </div>
                <h2 className="mt-6 font-display text-[2rem] font-semibold leading-[1.08] tracking-[-0.03em] text-white sm:text-[2.5rem]">
                  The sky is already live.
                  <br />
                  <span className="text-slate-400">Go read it.</span>
                </h2>
                <p className="mt-4 max-w-md text-[14px] leading-relaxed text-slate-400">
                  Aircraft, SIGMETs, the globe and the agent — one surface, no setup
                  required to look around.
                </p>
              </div>

              <div className="flex flex-col gap-3">
                <Link href="/dashboard" className="btn-primary group px-6 py-3.5">
                  Open command center
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </Link>
                <button
                  type="button"
                  onClick={() => setHelpOpen(true)}
                  className="btn-ghost justify-center px-6 py-3"
                >
                  <HelpCircle className="h-4 w-4" />
                  How to use
                </button>
                <p className="flex items-center justify-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-slate-600">
                  <ShieldCheck className="h-3 w-3" /> keys never leave your session
                </p>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/[0.06] px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-7 w-7" glow={false} />
            <div>
              <Wordmark compact className="text-[13px]" />
              <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-slate-600">
                digital twin · mcp agent
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <span className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-slate-600">
              <Radio className="h-3 w-3" /> OpenSky
            </span>
            <span className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-slate-600">
              <CloudLightning className="h-3 w-3" /> NOAA
            </span>
            <span className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-slate-600">
              <Zap className="h-3 w-3" /> Gemini · Groq
            </span>
            <span className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-slate-600">
              <Globe2 className="h-3 w-3" /> Cesium
            </span>
          </div>
        </div>
      </footer>

      {/* Floating help */}
      <button
        type="button"
        onClick={() => setHelpOpen(true)}
        className="group fixed bottom-6 right-6 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-ink-900/90 text-slate-300 shadow-panel backdrop-blur transition hover:border-jet/50 hover:text-jet"
        aria-label="Open how-to-use guide"
      >
        <span className="absolute inset-0 animate-pulse-ring rounded-full border border-jet/30" />
        <HelpCircle className="relative h-5 w-5" />
      </button>

      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
