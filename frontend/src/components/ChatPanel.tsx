"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  BrainCircuit,
  Check,
  ChevronDown,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Settings2,
  Sparkles,
  Square,
  Terminal,
  X,
} from "lucide-react";
import type {
  ChartConfig,
  ChatMessage,
  GlobeCommand,
  LLMProvider,
  ToolCallEvent,
} from "@/types/aerotwin";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const QUICK_PROMPTS = [
  "Find flights near active storms",
  "Show flight delay breakdown chart",
  "Fly to North Atlantic turbulence & check diversion rules",
  "Show altitude distribution of airborne flights",
];

const TOOL_LABELS: Record<string, string> = {
  sql_tool: "SQL query",
  geo_tool: "Spatial query",
  viz_tool: "Chart builder",
  globe_control_tool: "Globe control",
};

function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name.replace(/_/g, " ");
}

/* ------------------------------------------------------------------ */
/* Markdown rendering                                                  */
/* ------------------------------------------------------------------ */

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(
    /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\n]+\*)/g
  );

  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-white/[0.06] px-1 py-0.5 font-mono text-[11px] text-ice"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      return (
        <a
          key={idx}
          href={link[2]}
          target="_blank"
          rel="noreferrer"
          className="text-ice underline decoration-ice/30 underline-offset-2 transition hover:decoration-ice"
        >
          {link[1]}
        </a>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic text-slate-300">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedMessage({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-3 border-white/[0.08]" />);
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre
          key={`code-${i}`}
          className="my-2 overflow-x-auto rounded-lg border border-white/[0.08] bg-ink-950/80 p-2.5 font-mono text-[11px] leading-relaxed text-ice"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      lines[i + 1].trim().startsWith("|") &&
      lines[i + 1].includes("---")
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseRow(lines[i]));
        i++;
      }

      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-2 overflow-x-auto rounded-lg border border-white/[0.08] bg-ink-950/50"
        >
          <table className="w-full text-left">
            <thead className="border-b border-white/[0.08] bg-white/[0.03]">
              <tr>
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-2.5 py-1.5 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ice/80"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                >
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-[11.5px] text-slate-300">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={`q-${i}`}
          className="my-2 border-l-2 border-jet/40 bg-white/[0.02] py-1.5 pl-3 text-[12px] text-slate-400"
        >
          {renderInline(quote.join(" "))}
        </blockquote>
      );
      continue;
    }

    // Headings
    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      blocks.push(
        <h4
          key={`h-${i}`}
          className="mb-1 mt-3 font-display text-[12px] font-semibold tracking-tight text-white first:mt-0"
        >
          {renderInline(heading[2])}
        </h4>
      );
      i++;
      continue;
    }

    // Bullet list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-1.5 space-y-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex gap-2 text-[12.5px] leading-relaxed text-slate-300">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-jet/80" />
              <span>{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-1.5 space-y-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex gap-2 text-[12.5px] leading-relaxed text-slate-300">
              <span className="font-mono text-[10.5px] text-jet/80">{idx + 1}.</span>
              <span>{renderInline(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={`p-${i}`} className="my-1 text-[12.5px] leading-relaxed text-slate-300 first:mt-0 last:mb-0">
        {renderInline(trimmed)}
      </p>
    );
    i++;
  }

  return <div className="break-words">{blocks}</div>;
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

interface ChatPanelProps {
  provider: LLMProvider;
  onProviderChange: (p: LLMProvider) => void;
  apiKey: string;
  onApiKeyChange: (k: string) => void;
  onGlobeCommand: (cmd: GlobeCommand) => void;
  onChartConfig: (cfg: ChartConfig) => void;
}

export default function ChatPanel({
  provider,
  onProviderChange,
  apiKey,
  onApiKeyChange,
  onGlobeCommand,
  onChartConfig,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>(
    {}
  );
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const toggleThinking = (msgId: string) => {
    setExpandedThinking((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
  };

  const handleStartEdit = (msg: ChatMessage) => {
    if (isStreaming) {
      abortRef.current?.abort();
    }
    setEditingMsgId(msg.id);
    setEditingText(msg.content);
  };

  const handleSaveEdit = (msgId: string) => {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    const priorMessages = idx >= 0 ? messages.slice(0, idx) : messages;
    setEditingMsgId(null);
    setEditingText("");
    void sendMessage(trimmed, priorMessages);
  };

  const sendMessage = async (
    queryText?: string,
    baseMessages?: ChatMessage[]
  ) => {
    const trimmed = (queryText ?? input).trim();
    if (!trimmed || (isStreaming && !baseMessages)) return;

    if (!queryText) setInput("");

    const sourceMessages = baseMessages ?? messages;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    const assistantId = `assistant-${Date.now() + 1}`;
    const initialAssistant: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      thinking: [],
      toolCalls: [],
      provider,
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      isStreaming: true,
    };

    setMessages([...sourceMessages, userMsg, initialAssistant]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const history = sourceMessages
      .filter((m) => m.role === "user" || (m.role === "assistant" && m.content))
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const response = await fetch(`${API_BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          api_key: apiKey.trim() || undefined,
          provider,
          history,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(
          `Backend returned HTTP ${response.status} (${response.statusText})`
        );
      }

      if (!response.body) {
        throw new Error("Streaming response body is unavailable.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const rawEvent of events) {
          const lines = rawEvent.split("\n");
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;

            try {
              const evt = JSON.parse(jsonStr) as {
                type: string;
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                content: any;
              };

              if (evt.type === "thinking") {
                const text =
                  typeof evt.content === "string"
                    ? evt.content
                    : JSON.stringify(evt.content);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, thinking: [...(m.thinking ?? []), text] }
                      : m
                  )
                );
              } else if (evt.type === "tool_call") {
                const toolName = evt.content?.tool ?? "unknown_tool";
                const args = evt.content?.args ?? {};
                const tc: ToolCallEvent = {
                  id: `tc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  tool: toolName,
                  args,
                  status: "running",
                  timestamp: new Date().toLocaleTimeString(),
                };
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, toolCalls: [...(m.toolCalls ?? []), tc] }
                      : m
                  )
                );
              } else if (evt.type === "tool_result") {
                const toolName = evt.content?.tool ?? "";
                const rawResult = evt.content?.result ?? "";

                setMessages((prev) =>
                  prev.map((m) => {
                    if (m.id !== assistantId) return m;
                    const updated = [...(m.toolCalls ?? [])];
                    const idx = updated
                      .slice()
                      .reverse()
                      .findIndex(
                        (t) => t.tool === toolName && t.status === "running"
                      );
                    if (idx !== -1) {
                      const realIdx = updated.length - 1 - idx;
                      updated[realIdx] = {
                        ...updated[realIdx],
                        status: "completed",
                        result:
                          typeof rawResult === "string"
                            ? rawResult
                            : JSON.stringify(rawResult),
                      };
                    }
                    return { ...m, toolCalls: updated };
                  })
                );

                if (toolName === "viz_tool" && rawResult) {
                  try {
                    const parsed =
                      typeof rawResult === "string"
                        ? JSON.parse(rawResult)
                        : rawResult;
                    if (parsed && parsed.chartType && parsed.data) {
                      onChartConfig(parsed as ChartConfig);
                    }
                  } catch {
                    // ignore partial/truncated JSON
                  }
                }
              } else if (evt.type === "globe_command") {
                if (evt.content && typeof evt.content === "object") {
                  onGlobeCommand({
                    ...(evt.content as GlobeCommand),
                    _issuedAt: Date.now(),
                  });
                }
              } else if (evt.type === "viz_command") {
                if (
                  evt.content &&
                  typeof evt.content === "object" &&
                  evt.content.chartType &&
                  evt.content.data
                ) {
                  onChartConfig(evt.content as ChartConfig);
                }
              } else if (evt.type === "answer") {
                const chunk =
                  typeof evt.content === "string"
                    ? evt.content
                    : JSON.stringify(evt.content);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, content: m.content + chunk }
                      : m
                  )
                );
              } else if (evt.type === "error") {
                const errMsg =
                  typeof evt.content === "string"
                    ? evt.content
                    : JSON.stringify(evt.content);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, error: errMsg, isStreaming: false }
                      : m
                  )
                );
              } else if (evt.type === "done") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, isStreaming: false } : m
                  )
                );
              }
            } catch {
              // ignore non-JSON SSE line
            }
          }
        }
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, isStreaming: false } : m
        )
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isStreaming: false,
                  content: m.content
                    ? `${m.content}\n\n*(paused by operator)*`
                    : "*(response paused by operator)*",
                  toolCalls: (m.toolCalls ?? []).map((tc) =>
                    tc.status === "running" ? { ...tc, status: "completed" } : tc
                  ),
                }
              : m
          )
        );
      } else {
        const errMessage =
          err instanceof Error
            ? err.message
            : "Unable to reach the AeroTwin backend";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isStreaming: false,
                  error: `${errMessage}. Verify the FastAPI server is running on port 8000.`,
                }
              : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900/70 backdrop-blur-sm">
      {/* Header */}
      <div className="shrink-0 border-b border-white/[0.06] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-jet/25 to-agent/25 ring-1 ring-white/10">
              <Sparkles className="h-4 w-4 text-ice" strokeWidth={1.9} />
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-ink-900 bg-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-[13px] font-semibold tracking-tight text-white">
                AeroTwin Agent
              </h2>
              <p className="truncate font-mono text-[8.5px] uppercase tracking-[0.2em] text-slate-500">
                spatial reasoning · 4 tools
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="hidden rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-slate-400 sm:inline">
              {provider}
            </span>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className={`flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                showSettings || apiKey
                  ? "border-jet/40 bg-jet/10 text-jet"
                  : "border-white/10 text-slate-400 hover:border-white/20 hover:text-slate-200"
              }`}
              title="Provider & key"
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Collapsible settings */}
        {showSettings && (
          <div className="mt-3 animate-slide-in rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.16em] text-slate-500">
                <Cpu className="h-3 w-3 text-jet" /> provider
              </label>
              <select
                value={provider}
                onChange={(e) => onProviderChange(e.target.value as LLMProvider)}
                className="rounded-md border border-white/10 bg-ink-950 px-2 py-1 font-mono text-[10.5px] text-slate-200 focus:border-jet/50 focus:outline-none"
              >
                <option value="gemini">Gemini (primary)</option>
                <option value="groq">Groq (fallback)</option>
              </select>
            </div>

            <div className="mt-2.5">
              <label className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.16em] text-slate-500">
                <KeyRound className="h-3 w-3 text-jet" /> session key
              </label>
              <div className="relative mt-1.5">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  placeholder={`${provider} key — optional if set in .env`}
                  className="w-full rounded-md border border-white/10 bg-ink-950 py-1.5 pl-2.5 pr-8 font-mono text-[10.5px] text-slate-200 placeholder:text-slate-600 focus:border-jet/50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 transition hover:text-slate-200"
                  title={showKey ? "Hide key" : "Show key"}
                >
                  {showKey ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Messages */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4">
        {messages.length === 0 && (
          <div className="flex h-full flex-col justify-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-jet/20 to-agent/20 ring-1 ring-white/10">
              <BrainCircuit className="h-5 w-5 text-ice" strokeWidth={1.8} />
            </div>
            <h3 className="mt-4 text-center font-display text-[15px] font-semibold tracking-tight text-white">
              Ask the airspace anything
            </h3>
            <p className="mx-auto mt-1.5 max-w-[240px] text-center text-[11.5px] leading-relaxed text-slate-500">
              The agent reads live telemetry, checks storm geometry and can drive the
              globe or build a chart.
            </p>

            <div className="mt-5 space-y-1.5">
              {QUICK_PROMPTS.slice(0, 3).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="group flex w-full items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 text-left transition hover:border-jet/30 hover:bg-jet/[0.05]"
                >
                  <span className="text-[11.5px] text-slate-300 group-hover:text-white">
                    {prompt}
                  </span>
                  <ArrowUp className="h-3.5 w-3.5 shrink-0 rotate-45 text-slate-600 transition group-hover:text-jet" />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-5">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            const steps = msg.thinking ?? [];
            const hasThinking = steps.length > 0;
            const thinkingOpen = expandedThinking[msg.id] ?? !!msg.isStreaming;

            return (
              <div key={msg.id} className="animate-slide-in">
                {/* Author line */}
                <div
                  className={`mb-1.5 flex items-center gap-1.5 ${
                    isUser ? "justify-end" : "justify-start"
                  }`}
                >
                  {isUser ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStartEdit(msg)}
                        className="rounded p-0.5 text-slate-600 transition hover:text-ice"
                        title="Edit & resend"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                      </button>
                      <span className="font-mono text-[8.5px] uppercase tracking-[0.18em] text-slate-500">
                        operator
                      </span>
                      <span className="font-mono text-[8.5px] text-slate-700">
                        {msg.timestamp}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="flex h-4 w-4 items-center justify-center rounded bg-gradient-to-br from-jet/25 to-agent/25">
                        <Sparkles className="h-2.5 w-2.5 text-ice" />
                      </span>
                      <span className="font-mono text-[8.5px] uppercase tracking-[0.18em] text-ice/80">
                        aerotwin
                      </span>
                      <span className="font-mono text-[8.5px] text-slate-700">
                        {msg.timestamp}
                      </span>
                    </>
                  )}
                </div>

                {/* Body */}
                <div
                  className={
                    isUser
                      ? "ml-auto max-w-[92%] rounded-2xl rounded-tr-sm border border-jet/25 bg-jet/[0.09] px-3.5 py-2.5"
                      : "w-full rounded-2xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3"
                  }
                >
                  {/* Reasoning trace */}
                  {hasThinking && (
                    <div className="mb-2.5 overflow-hidden rounded-xl border border-white/[0.07] bg-ink-950/50">
                      <button
                        type="button"
                        onClick={() => toggleThinking(msg.id)}
                        className="flex w-full items-center justify-between gap-2 px-2.5 py-2"
                      >
                        <span className="flex items-center gap-1.5">
                          <Terminal
                            className={`h-3 w-3 text-agent ${
                              msg.isStreaming ? "animate-pulse" : ""
                            }`}
                          />
                          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-slate-400">
                            {msg.isStreaming ? "reasoning" : "thought process"}
                          </span>
                          <span className="rounded bg-white/[0.06] px-1 font-mono text-[8.5px] text-slate-500">
                            {steps.length}
                          </span>
                        </span>
                        <ChevronDown
                          className={`h-3 w-3 text-slate-500 transition-transform ${
                            thinkingOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {thinkingOpen && (
                        <div className="max-h-[220px] overflow-y-auto border-t border-white/[0.06] px-3 py-2.5">
                          <div className="relative space-y-2.5 border-l border-white/10 pl-3">
                            {steps.map((step, idx) => (
                              <div key={idx} className="relative">
                                <span className="absolute -left-[16.5px] top-[5px] h-1.5 w-1.5 rounded-full bg-agent/70 ring-2 ring-ink-950" />
                                <p className="font-mono text-[10.5px] leading-relaxed text-slate-400">
                                  {step}
                                </p>
                              </div>
                            ))}
                            {msg.isStreaming && (
                              <div className="relative">
                                <span className="absolute -left-[16.5px] top-[5px] h-1.5 w-1.5 animate-pulse rounded-full bg-jet ring-2 ring-ink-950" />
                                <p className="font-mono text-[10.5px] text-jet/70">
                                  working…
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tool calls */}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div className="mb-2.5 flex flex-wrap gap-1.5">
                      {msg.toolCalls.map((tc) => (
                        <span
                          key={tc.id}
                          title={tc.args ? JSON.stringify(tc.args, null, 2) : tc.tool}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.1em] ${
                            tc.status === "running"
                              ? "border-amber-400/30 bg-amber-400/[0.08] text-amber-200"
                              : "border-emerald-400/25 bg-emerald-400/[0.06] text-emerald-200"
                          }`}
                        >
                          {tc.status === "running" ? (
                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          ) : (
                            <Check className="h-2.5 w-2.5" />
                          )}
                          {toolLabel(tc.tool)}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Content */}
                  {isUser && editingMsgId === msg.id ? (
                    <div className="flex min-w-[220px] flex-col gap-2">
                      <textarea
                        rows={2}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleSaveEdit(msg.id);
                          } else if (e.key === "Escape") {
                            setEditingMsgId(null);
                          }
                        }}
                        autoFocus
                        className="w-full resize-none rounded-lg border border-jet/40 bg-ink-950/80 p-2 text-[12px] text-slate-100 focus:outline-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-slate-400 hover:text-slate-200"
                        >
                          <X className="h-2.5 w-2.5" /> cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(msg.id)}
                          disabled={!editingText.trim()}
                          className="flex items-center gap-1 rounded-md bg-jet px-2 py-1 font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-ink-950 hover:bg-ice disabled:opacity-40"
                        >
                          <Check className="h-2.5 w-2.5" /> resend
                        </button>
                      </div>
                    </div>
                  ) : (
                    msg.content && (
                      <div className={isUser ? "text-[12.5px] leading-relaxed text-slate-100" : ""}>
                        {isUser ? (
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        ) : (
                          <FormattedMessage content={msg.content} />
                        )}
                        {msg.isStreaming && <span className="caret" />}
                      </div>
                    )
                  )}

                  {/* Thinking skeleton */}
                  {msg.isStreaming && !msg.content && !msg.error && !hasThinking && (
                    <div className="flex items-center gap-2">
                      <span className="flex gap-1">
                        <span className="h-1 w-1 animate-bounce rounded-full bg-jet [animation-delay:-0.2s]" />
                        <span className="h-1 w-1 animate-bounce rounded-full bg-jet [animation-delay:-0.1s]" />
                        <span className="h-1 w-1 animate-bounce rounded-full bg-jet" />
                      </span>
                      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
                        reading telemetry
                      </span>
                    </div>
                  )}

                  {msg.error && (
                    <div className="mt-2 flex items-start gap-2 rounded-lg border border-red-400/25 bg-red-950/30 p-2.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                      <span className="font-mono text-[10.5px] leading-relaxed text-red-200">
                        {msg.error}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-white/[0.06] p-3">
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2 transition focus-within:border-jet/40 focus-within:bg-white/[0.045]">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about flights, SIGMETs, routes or the globe…"
            className="w-full resize-none bg-transparent px-1.5 pt-0.5 text-[12.5px] leading-relaxed text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-slate-600">
              enter to send · shift+enter newline
            </span>
            {isStreaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-red-400/30 bg-red-400/10 text-red-300 transition hover:bg-red-400/20"
                title="Stop response"
              >
                <Square className="h-3 w-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => sendMessage()}
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-ice to-jet text-ink-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:from-white/10 disabled:to-white/10 disabled:text-slate-600"
                title="Send"
              >
                <ArrowUp className="h-3.5 w-3.5" strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
