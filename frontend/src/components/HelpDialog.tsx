"use client";

import React, { useEffect } from "react";
import {
  ArrowUpRight,
  BrainCircuit,
  KeyRound,
  MessageSquare,
  Rocket,
  X,
} from "lucide-react";

interface HelpDialogProps {
  open: boolean;
  onClose: () => void;
}

const STEPS = [
  {
    icon: KeyRound,
    title: "Generate your API keys",
    body: "AeroTwin uses Gemini as its primary reasoning model with automatic Groq failover. Create a free API key from Google AI Studio and optionally a backup key from Groq Console.",
  },
  {
    icon: Rocket,
    title: "Enter keys in API Settings",
    body: "Click the API button in the dashboard header, choose Gemini or Groq, and paste your key. Keys stay strictly in your current browser session.",
  },
  {
    icon: MessageSquare,
    title: "Query the airspace",
    body: "Ask anything in plain English — storm intersections, flight altitudes, traffic breakdowns, or camera fly-tos on the 3D globe.",
  },
  {
    icon: BrainCircuit,
    title: "Inspect reasoning & tools",
    body: "Expand the Thinking trace on any response to audit the agent's step-by-step reasoning and live MCP tool calls.",
  },
];

const PROMPTS = [
  "Find flights near active severe storms",
  "Show altitude distribution of airborne flights",
  "Fly to the North Atlantic SIGMET and list nearby aircraft",
  "Chart traffic volume by origin country",
];

export default function HelpDialog({ open, onClose }: HelpDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/60 p-4 py-10 backdrop-blur-md">
      <button
        type="button"
        aria-label="Close help"
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />
      <div className="relative z-10 w-full max-w-2xl animate-slide-in rounded-2xl border border-border-strong bg-surface shadow-luxury">
        <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-6 py-5">
          <div>
            <p className="eyebrow text-copper">Quick Start Guide</p>
            <h2 className="mt-1.5 font-serif text-2xl font-medium tracking-tight text-ink-primary">
              How to use AeroTwin
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">
              Four simple steps from a fresh session to live autonomous airspace intelligence.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border-subtle p-1.5 text-ink-muted transition hover:border-copper/40 hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 px-6 py-5">
          {STEPS.map((step, i) => (
            <div
              key={step.title}
              className="flex gap-3.5 rounded-xl border border-border-subtle bg-elevated/50 p-4"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-copper/25 bg-copper-soft">
                <step.icon className="h-4 w-4 text-copper" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink-primary">
                  <span className="mr-2 font-mono text-xs text-copper">
                    0{i + 1}
                  </span>
                  {step.title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  {step.body}
                </p>
                {i === 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-copper/30 bg-copper-soft px-2.5 py-1 font-mono text-[11px] font-medium text-copper transition hover:bg-copper hover:text-white"
                    >
                      Get Gemini API Key <ArrowUpRight className="h-3 w-3" />
                    </a>
                    <a
                      href="https://console.groq.com/keys"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-gold/30 bg-gold-soft px-2.5 py-1 font-mono text-[11px] font-medium text-gold transition hover:bg-gold hover:text-white"
                    >
                      Get Groq API Key <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          ))}

          <div className="rounded-xl border border-border-subtle bg-elevated/40 p-4">
            <p className="eyebrow text-ink-muted">Example Prompts</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {PROMPTS.map((p) => (
                <span
                  key={p}
                  className="rounded-full border border-border-strong bg-surface px-3 py-1 text-xs text-ink-secondary"
                >
                  {p}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border-subtle px-6 py-4">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-ink-muted">
            Press ESC to close
          </p>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary !py-2 !px-5 !text-xs"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
