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
    title: "Get your model keys",
    body: "AeroTwin runs on Gemini first and falls back to Groq. Create a free key in Google AI Studio and, optionally, a second one in the Groq console.",
  },
  {
    icon: Rocket,
    title: "Add them to the session",
    body: "Open API Settings in the command center and paste the key. It stays in this browser session only — or set GEMINI_API_KEY / GROQ_API_KEY in the backend .env.",
  },
  {
    icon: MessageSquare,
    title: "Ask the airspace",
    body: "Type a question in plain language. The agent plans, calls its telemetry, spatial and visualization tools, then streams the answer.",
  },
  {
    icon: BrainCircuit,
    title: "Read the reasoning",
    body: "Every reply exposes the reasoning trace and the tool calls behind it, so you can audit how a conclusion was reached.",
  },
];

const PROMPTS = [
  "Find flights inside severe turbulence",
  "Show altitude distribution of airborne flights",
  "Fly to the North Atlantic SIGMET and list nearby aircraft",
  "Chart traffic by origin country",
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
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-ink-950/80 p-4 py-10 backdrop-blur-md">
      <button
        type="button"
        aria-label="Close help"
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />
      <div className="relative z-10 w-full max-w-2xl animate-slide-in rounded-2xl border border-white/10 bg-ink-900 shadow-panel">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-5">
          <div>
            <p className="eyebrow text-jet/80">Quick start</p>
            <h2 className="mt-1.5 font-display text-xl font-semibold tracking-tight text-white">
              How to use AeroTwin
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
              Four steps from a blank session to a working airspace command center.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 p-1.5 text-slate-400 transition hover:border-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 px-6 py-5">
          {STEPS.map((step, i) => (
            <div
              key={step.title}
              className="flex gap-3.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-jet/25 bg-jet/10">
                <step.icon className="h-4 w-4 text-jet" />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-white">
                  <span className="mr-1.5 font-mono text-[11px] text-jet/70">
                    0{i + 1}
                  </span>
                  {step.title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{step.body}</p>
                {i === 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-ice transition hover:border-ice/40"
                    >
                      Gemini key <ArrowUpRight className="h-3 w-3" />
                    </a>
                    <a
                      href="https://console.groq.com/keys"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-ice transition hover:border-ice/40"
                    >
                      Groq key <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          ))}

          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
            <p className="eyebrow text-slate-500">Try asking</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {PROMPTS.map((p) => (
                <span
                  key={p}
                  className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-slate-300"
                >
                  {p}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] px-6 py-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-600">
            esc to close
          </p>
          <button type="button" onClick={onClose} className="btn-primary !py-2 !text-xs">
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
