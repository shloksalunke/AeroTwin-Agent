"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronRight,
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
import {
  formatUtcHHMM,
  type ChartConfig,
  type ChatMessage,
  type GlobeCommand,
  type LLMProvider,
  type ToolCallEvent,
} from "@/types/aerotwin";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const QUICK_PROMPTS = [
  "Find flights near active severe storms",
  "Show altitude distribution of airborne flights",
  "Fly to North Atlantic turbulence & check diversion rules",
  "Show traffic volume by origin country",
];

const TOOL_LABELS: Record<string, string> = {
  sql_tool: "SQL Query",
  geo_tool: "Spatial Query",
  viz_tool: "Chart Builder",
  globe_control_tool: "Globe Control",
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
        <strong key={idx} className="font-semibold text-ink-primary">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md border border-border-subtle bg-elevated px-1.5 py-0.5 font-mono text-[11.5px] text-copper"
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
          className="text-copper underline decoration-copper/40 underline-offset-2 transition hover:decoration-copper"
        >
          {link[1]}
        </a>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic text-ink-secondary">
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

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-3.5 border-border-subtle" />);
      i++;
      continue;
    }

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
          className="my-2.5 overflow-x-auto rounded-xl border border-border-subtle bg-elevated/80 p-3 font-mono text-[11.5px] leading-relaxed text-ink-primary"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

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
          className="my-2.5 overflow-x-auto rounded-xl border border-border-subtle bg-surface"
        >
          <table className="w-full text-left">
            <thead className="border-b border-border-subtle bg-elevated/70">
              <tr>
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-3 py-2 eyebrow text-[9.5px] text-ink-muted"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {rows.map((row, ri) => (
                <tr key={ri} className="hover:bg-elevated/40">
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className="px-3 py-2 text-xs text-ink-secondary"
                    >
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

    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={`q-${i}`}
          className="my-2.5 rounded-r-lg border-l-2 border-copper bg-elevated/50 py-2 pl-3.5 pr-3 text-[13px] text-ink-secondary"
        >
          {renderInline(quote.join(" "))}
        </blockquote>
      );
      continue;
    }

    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      blocks.push(
        <h4
          key={`h-${i}`}
          className="mb-1.5 mt-3.5 font-serif text-base font-semibold tracking-tight text-ink-primary first:mt-0"
        >
          {renderInline(heading[2])}
        </h4>
      );
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-2 space-y-1.5">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex gap-2.5 text-[13px] leading-relaxed text-ink-secondary"
            >
              <span className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-copper/80" />
              <span>{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-2 space-y-1.5">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex gap-2.5 text-[13px] leading-relaxed text-ink-secondary"
            >
              <span className="font-mono text-xs font-semibold text-copper">
                {idx + 1}.
              </span>
              <span>{renderInline(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    blocks.push(
      <p
        key={`p-${i}`}
        className="my-1.5 text-[14px] leading-relaxed text-ink-secondary first:mt-0 last:mb-0"
      >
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
  const [expandedThinking, setExpandedThinking] = useState<
    Record<string, boolean>
  >({});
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

    // Clear previous flight highlights as soon as a new prompt is submitted
    onGlobeCommand({ action: "clear_highlights", _issuedAt: Date.now() });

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
                    // ignore partial JSON
                  }
                }
              } else if (evt.type === "freshness") {
                if (evt.content && typeof evt.content === "object") {
                  const ts = evt.content.data_as_of ?? null;
                  const stale = Boolean(evt.content.is_stale);
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantId
                        ? { ...m, dataAsOf: ts, isStale: stale }
                        : m
                    )
                  );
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
              // ignore non-JSON line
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
                    ? `${m.content}\n\n*(paused)*`
                    : "*(response paused)*",
                  toolCalls: (m.toolCalls ?? []).map((tc) =>
                    tc.status === "running"
                      ? { ...tc, status: "completed" }
                      : tc
                  ),
                }
              : m
          )
        );
      } else {
        const errMessage =
          err instanceof Error
            ? err.message
            : "Unable to reach AeroTwin Agent backend.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, error: errMessage, isStreaming: false }
              : m
          )
        );
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  return (
    <div className="luxury-panel flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-copper/25 bg-copper-soft text-copper">
            <BrainCircuit className="h-3.5 w-3.5" strokeWidth={1.8} />
          </span>
          <div>
            <p className="font-serif text-[17px] font-medium leading-none text-ink-primary">
              Airspace Agent
            </p>
            <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.12em] text-ink-muted">
              {provider === "gemini" ? "Gemini" : "Groq"} ·{" "}
              {apiKey ? "Session Key" : "Server Env"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowSettings((v) => !v)}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[10.5px] uppercase tracking-[0.12em] transition ${
            showSettings
              ? "border-copper/40 bg-copper-soft text-copper"
              : "border-border-subtle bg-elevated/60 text-ink-secondary hover:border-copper/40 hover:text-copper"
          }`}
          title="Quick model settings"
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Model</span>
        </button>
      </div>

      {/* Inline Quick Settings */}
      {showSettings && (
        <div className="animate-slide-in space-y-2.5 border-b border-border-subtle bg-elevated/45 px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="eyebrow text-[9.5px] text-ink-muted">
              Provider & Session Key
            </span>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="text-ink-muted hover:text-ink-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(["gemini", "groq"] as LLMProvider[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onProviderChange(p)}
                className={`flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition ${
                  provider === p
                    ? "border-copper/50 bg-copper-soft text-copper"
                    : "border-border-subtle bg-surface text-ink-secondary hover:border-border-strong"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5" />
                  {p}
                </span>
                {provider === p && <Check className="h-3.5 w-3.5" />}
              </button>
            ))}
          </div>

          <div className="relative">
            <KeyRound className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => onApiKeyChange(e.target.value)}
              placeholder={`Paste ${provider} API key (session only)`}
              className="w-full rounded-lg border border-border-subtle bg-surface py-1.5 pl-9 pr-9 font-mono text-xs text-ink-primary placeholder:text-ink-muted focus:border-copper focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-primary"
            >
              {showKey ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col justify-center py-6">
            <div className="mx-auto max-w-sm text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-copper/25 bg-copper-soft text-copper">
                <Sparkles className="h-5 w-5" strokeWidth={1.7} />
              </div>
              <h3 className="mt-4 font-serif text-xl font-medium text-ink-primary">
                Ask the airspace anything.
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                Query live flights, inspect SIGMET storm overlaps, control the
                3D globe, or generate telemetry charts.
              </p>
            </div>

            <div className="mt-6 space-y-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-border-subtle bg-elevated/40 px-3.5 py-2.5 text-left text-[13px] font-medium text-ink-secondary transition hover:border-copper/40 hover:bg-copper-soft/50 hover:text-ink-primary"
                >
                  <span className="truncate">{prompt}</span>
                  <ArrowUp className="h-3.5 w-3.5 shrink-0 rotate-45 text-copper" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="group flex justify-end">
                  {editingMsgId === msg.id ? (
                    <div className="w-full space-y-2 rounded-2xl border border-copper/40 bg-elevated p-3">
                      <textarea
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        rows={2}
                        className="w-full resize-none bg-transparent text-xs text-ink-primary focus:outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="rounded-lg px-2.5 py-1 text-xs text-ink-muted hover:text-ink-primary"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(msg.id)}
                          className="rounded-lg bg-copper px-3 py-1 text-xs font-medium text-white"
                        >
                          Resend
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="relative max-w-[88%] rounded-2xl rounded-br-sm border border-copper/25 bg-copper-soft px-3.5 py-2.5">
                      <p className="text-[14px] leading-relaxed text-ink-primary">
                        {msg.content}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleStartEdit(msg)}
                        title="Edit & resend"
                        className="absolute -left-7 top-2 opacity-0 transition group-hover:opacity-100 text-ink-muted hover:text-copper"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            }

            const hasThinking = (msg.thinking?.length ?? 0) > 0;
            const hasTools = (msg.toolCalls?.length ?? 0) > 0;
            const isThinkingOpen =
              expandedThinking[msg.id] ?? (msg.isStreaming && !msg.content);

            return (
              <div key={msg.id} className="space-y-2.5">
                {/* Trending Reasoning & Tool Trace Accordion */}
                {(msg.isStreaming || hasThinking || hasTools) && (
                  <div className="overflow-hidden rounded-xl border border-border-subtle bg-elevated/45">
                    <button
                      type="button"
                      onClick={() => toggleThinking(msg.id)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-elevated/70"
                    >
                      <span className="flex items-center gap-2">
                        {msg.isStreaming && !msg.content ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-copper" />
                        ) : (
                          <BrainCircuit className="h-3.5 w-3.5 text-gold" />
                        )}
                        <span className="font-mono text-[11px] font-medium text-ink-secondary">
                          {msg.isStreaming && !msg.content
                            ? "Reasoning & querying airspace…"
                            : `Thought process · ${msg.thinking?.length ?? 0} steps${
                                hasTools
                                  ? ` · ${msg.toolCalls?.length} tools`
                                  : ""
                              }`}
                        </span>
                      </span>
                      {isThinkingOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-ink-muted" />
                      )}
                    </button>

                    {isThinkingOpen && (hasThinking || hasTools) && (
                      <div className="space-y-2 border-t border-border-subtle px-3 py-2.5">
                        {msg.thinking?.map((step, idx) => (
                          <p
                            key={idx}
                            className="border-l-2 border-gold/40 pl-2.5 font-mono text-[11px] leading-relaxed text-ink-muted"
                          >
                            {step}
                          </p>
                        ))}

                        {hasTools && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {msg.toolCalls?.map((tc) => (
                              <span
                                key={tc.id}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[10.5px] ${
                                  tc.status === "running"
                                    ? "border-copper/40 bg-copper-soft text-copper"
                                    : "border-border-subtle bg-surface text-ink-secondary"
                                }`}
                              >
                                {tc.status === "running" ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Terminal className="h-3 w-3 text-emerald-500" />
                                )}
                                <span>{toolLabel(tc.tool)}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Assistant Answer */}
                {msg.content && (
                  <div className="rounded-2xl border border-border-subtle bg-surface px-4 py-3 shadow-sm">
                    <FormattedMessage content={msg.content} />
                    {msg.isStreaming && <span className="caret" />}
                    {!msg.isStreaming && msg.dataAsOf && (
                      <div className="mt-2 flex items-center justify-between border-t border-border-subtle pt-1.5 font-mono text-[10px] text-ink-muted">
                        <span>
                          as of {formatUtcHHMM(msg.dataAsOf) ?? msg.dataAsOf}
                        </span>
                        {msg.isStale && (
                          <span className="text-rose-500">
                            stale (&gt;5m old)
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {msg.error && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{msg.error}</span>
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-border-subtle bg-surface p-3">
        <div className="flex items-end gap-2 rounded-xl border border-border-strong bg-elevated/55 p-2 transition focus-within:border-copper/60">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder="Ask about flights, storm hazards, or charts…"
            className="max-h-28 min-h-[38px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={stopStreaming}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-500 text-white transition hover:bg-rose-600"
              title="Stop response"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void sendMessage()}
              disabled={!input.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-copper to-gold text-white shadow-sm transition hover:brightness-110 disabled:opacity-40"
              title="Send message"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
