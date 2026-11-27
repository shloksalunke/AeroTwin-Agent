"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Send,
  Sparkles,
  Square,
  Terminal,
  User,
  Wrench,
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

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-800/90 px-1 py-0.5 font-mono text-[11px] text-cyan-300"
        >
          {part.slice(1, -1)}
        </code>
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
    const line = lines[i].trimEnd();
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block (```...```)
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
          className="my-2 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/90 p-2.5 font-mono text-[11px] text-cyan-200"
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
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseRow(lines[i]));
        i++;
      }

      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-2 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/70"
        >
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="border-b border-slate-800 bg-slate-900/90 text-cyan-300">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2.5 py-1.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {rows.map((row, ri) => (
                <tr key={ri} className="hover:bg-slate-900/50">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-slate-300">
                      {renderInlineMarkdown(cell)}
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

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <h4
          key={`h-${i}`}
          className="mt-2 mb-1 font-mono text-[11px] font-bold uppercase tracking-wider text-cyan-300 first:mt-0"
        >
          {renderInlineMarkdown(headingMatch[2])}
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
        <ul key={`ul-${i}`} className="my-1.5 space-y-1 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 text-slate-200">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
              <span>{renderInlineMarkdown(item)}</span>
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
        <ol key={`ol-${i}`} className="my-1.5 space-y-1 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 text-slate-200">
              <span className="font-mono text-[11px] font-semibold text-cyan-400">
                {idx + 1}.
              </span>
              <span>{renderInlineMarkdown(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph
    blocks.push(
      <p key={`p-${i}`} className="my-1 text-slate-200 first:mt-0 last:mb-0">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
    i++;
  }

  return <div className="space-y-1 break-words">{blocks}</div>;
}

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
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome-msg",
      role: "assistant",
      content:
        "AeroTwin MCP Command Agent online. Query live airspace telemetry, run spatial storm-intersection checks, generate analytics charts, or control the 3D globe.",
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    },
  ]);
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

    // Build multi-turn history from existing messages (user + assistant text only)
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

                // Dispatch viz_tool output to AnalyticsDashboard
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

      // Ensure streaming flag is cleared on stream end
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
                    ? `${m.content}\n\n*(Paused by operator)*`
                    : "*(Response paused by operator)*",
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
            : "Unable to reach AeroTwin MCP backend at http://localhost:8000";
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
    <div className="flex h-full flex-col rounded-xl border border-slate-800/90 bg-slate-950/95">
      {/* Chat Header & Provider Controls */}
      <div className="border-b border-slate-800/90 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/15 border border-cyan-500/40">
              <Bot className="h-4 w-4 text-cyan-400" />
            </div>
            <div>
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-100">
                MCP AI Copilot
              </h2>
              <p className="font-mono text-[10px] text-slate-400">
                Hybrid RAG + Spatial & Viz Tools
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[10px] transition ${
              showSettings || apiKey
                ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-300"
                : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
            }`}
          >
            <KeyRound className="h-3 w-3" />
            <span>{provider.toUpperCase()}</span>
          </button>
        </div>

        {/* Collapsible Runtime Provider & API Key Bar */}
        {showSettings && (
          <div className="mt-3 flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="font-mono text-[10px] uppercase text-slate-400 flex items-center gap-1">
                <Cpu className="h-3 w-3 text-cyan-400" />
                LLM Provider
              </label>
              <select
                value={provider}
                onChange={(e) => onProviderChange(e.target.value as LLMProvider)}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none"
              >
                <option value="gemini">Gemini (Primary)</option>
                <option value="groq">Groq (Fallback)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-mono text-[10px] uppercase text-slate-400">
                Runtime API Key (Optional if set in backend .env)
              </label>
              <div className="relative flex items-center">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  placeholder={`Enter ${provider.toUpperCase()} API key (session only)...`}
                  className="w-full rounded border border-slate-700 bg-slate-950 py-1.5 pl-2.5 pr-8 font-mono text-[11px] text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 text-slate-400 hover:text-slate-200"
                  title={showKey ? "Hide API key" : "Show API key"}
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

      {/* Messages Feed */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {messages.map((msg) => {
          const isUser = msg.role === "user";
          const hasThinking = msg.thinking && msg.thinking.length > 0;
          const isThinkingOpen = !!expandedThinking[msg.id];

          return (
            <div
              key={msg.id}
              className={`flex flex-col gap-1.5 ${
                isUser ? "items-end" : "items-start"
              }`}
            >
              <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500">
                {isUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(msg)}
                      className="rounded p-0.5 text-slate-500 transition hover:bg-slate-800 hover:text-cyan-300"
                      title="Edit & resend prompt"
                    >
                      <Pencil className="h-2.5 w-2.5" />
                    </button>
                    <span>OPERATOR</span>
                    <User className="h-3 w-3 text-slate-400" />
                  </>
                ) : (
                  <>
                    <Bot className="h-3 w-3 text-cyan-400" />
                    <span className="text-cyan-400">AEROTWIN</span>
                    {msg.provider && (
                      <span className="rounded bg-slate-800 px-1 py-0.2 text-[9px] uppercase text-slate-400">
                        {msg.provider}
                      </span>
                    )}
                  </>
                )}
                <span>• {msg.timestamp}</span>
              </div>

              <div
                className={`max-w-[95%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  isUser
                    ? "bg-cyan-600/20 border border-cyan-500/40 text-slate-100"
                    : "bg-slate-900/90 border border-slate-800 text-slate-200 w-full"
                }`}
              >
                {/* Collapsible Thinking Trace */}
                {hasThinking && (
                  <div className="mb-2 rounded-lg border border-slate-800 bg-slate-950/70">
                    <button
                      type="button"
                      onClick={() => toggleThinking(msg.id)}
                      className="flex w-full items-center justify-between px-2.5 py-1.5 font-mono text-[10px] text-slate-400 hover:text-slate-200"
                    >
                      <span className="flex items-center gap-1.5">
                        <Terminal className="h-3 w-3 text-indigo-400" />
                        Agent Reasoning ({msg.thinking!.length} steps)
                      </span>
                      {isThinkingOpen ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                    </button>
                    {isThinkingOpen && (
                      <div className="border-t border-slate-800/80 px-2.5 py-2 space-y-1 font-mono text-[10px] text-slate-400">
                        {msg.thinking!.map((t, i) => (
                          <div key={i} className="leading-snug">
                            → {t}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Tool Call Badges */}
                {msg.toolCalls && msg.toolCalls.length > 0 && (
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {msg.toolCalls.map((tc) => (
                      <div
                        key={tc.id}
                        className={`flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] ${
                          tc.status === "running"
                            ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                            : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        }`}
                        title={
                          tc.args ? JSON.stringify(tc.args, null, 2) : tc.tool
                        }
                      >
                        {tc.status === "running" ? (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        ) : (
                          <Wrench className="h-2.5 w-2.5" />
                        )}
                        <span>{tc.tool}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Answer / Message Content (with inline edit for user messages) */}
                {isUser && editingMsgId === msg.id ? (
                  <div className="flex flex-col gap-2 min-w-[220px]">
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
                      className="w-full resize-none rounded-lg border border-cyan-500/50 bg-slate-950/90 p-2 text-xs text-slate-100 focus:outline-none"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingMsgId(null)}
                        className="flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-800"
                      >
                        <X className="h-2.5 w-2.5" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(msg.id)}
                        disabled={!editingText.trim()}
                        className="flex items-center gap-1 rounded bg-cyan-500 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                      >
                        <Check className="h-2.5 w-2.5" />
                        Save & Resend
                      </button>
                    </div>
                  </div>
                ) : (
                  msg.content && <FormattedMessage content={msg.content} />
                )}

                {msg.isStreaming && !msg.content && !msg.error && (
                  <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Synthesizing telemetry & RAG context...</span>
                  </div>
                )}

                {msg.error && (
                  <div className="mt-2 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 p-2 font-mono text-[11px] text-red-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                    <span>{msg.error}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Quick-Action Prompt Chips */}
      <div className="border-t border-slate-800/80 px-3 pt-2.5 pb-1.5">
        <div className="mb-1.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-slate-500">
          <Sparkles className="h-3 w-3 text-cyan-400" />
          <span>Quick Commands</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isStreaming}
              onClick={() => sendMessage(prompt)}
              className="rounded-md border border-slate-800 bg-slate-900/90 px-2 py-1 text-left font-mono text-[10px] text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Prompt Input Bar */}
      <div className="p-3 pt-1.5">
        <div className="flex items-end gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-2 focus-within:border-cyan-500/60">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask AeroTwin about live flights, SIGMETs, delays, or globe navigation..."
            className="flex-1 resize-none bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={stopStreaming}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-500/50 bg-red-500/20 text-red-300 transition hover:bg-red-500/30"
              title="Pause / Stop response"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!input.trim()}
              onClick={() => sendMessage()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-500 text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-600"
              title="Send command"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
