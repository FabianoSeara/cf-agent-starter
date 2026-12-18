import type { useAgentChat } from "@cloudflare/ai-chat/react";
import { useEffect, useRef, useState } from "react";

type Props = {
  chat: ReturnType<typeof useAgentChat>;
  name: string | undefined;
  disabled: boolean;
};

const SUGGESTIONS = [
  "What's my counter value?",
  "Add 5 to my counter",
  "Remind me in 30 seconds to stretch",
  "What's the weather in Rio de Janeiro?",
  "What can you do?"
];

const MAX_CHARS = 1000; // keep in sync with MAX_CHAT_CHARS in server.ts

const TOOL_LABELS: Record<string, string> = {
  incrementCounter: "Counter increased",
  decrementCounter: "Counter decreased",
  resetCounter: "Counter reset",
  setDisplayName: "Name changed",
  scheduleReminder: "Reminder scheduled",
  cancelReminder: "Reminder cancelled",
  getWeather: "Weather checked"
};

export function Chat({ chat, name, disabled }: Props) {
  const { messages, sendMessage, status, stop, clearHistory, error } = chat;
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

  const send = (text: string) => {
    const value = text.trim();
    if (!value || busy || disabled) return;
    sendMessage({ text: value });
    setInput("");
  };

  return (
    <section className="card chat">
      <header className="card-head">
        <h2>Chat with your agent</h2>
        {messages.length > 0 && (
          <button className="btn ghost small" onClick={clearHistory} disabled={busy}>
            Clear
          </button>
        )}
      </header>

      <div className="messages" aria-live="polite">
        {messages.length === 0 && (
          <div className="empty">
            <p>
              Hi{name && name !== "Guest" ? `, ${name}` : ""}! Ask me about my state, or try one of
              these:
            </p>
            <div className="chips">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="chip" onClick={() => send(s)} disabled={disabled}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => {
          const text = m.parts
            .filter((p): p is Extract<typeof p, { type: "text" }> => p.type === "text")
            .map((p) => p.text)
            .join("");
          // What the agent actually did this turn (tool calls), shown as small chips.
          const actions = m.parts.flatMap((p) => {
            if (!p.type.startsWith("tool-")) return [];
            const tool = p as { type: string; state?: string; toolCallId?: string };
            const key = tool.type.slice("tool-".length);
            const label = TOOL_LABELS[key] ?? key;
            if (tool.state === "output-available") return [{ id: tool.toolCallId ?? key, label, ok: true }];
            if (tool.state === "output-error") return [{ id: tool.toolCallId ?? key, label: `${label} failed`, ok: false }];
            return [];
          });
          if (!text && actions.length === 0 && m.role === "assistant") return null; // still waiting for first token
          return (
            <div key={m.id} className={`msg ${m.role}`}>
              {actions.length > 0 && (
                <div className="actions">
                  {actions.map((a) => (
                    <span key={a.id} className={`action-chip ${a.ok ? "ok" : "fail"}`}>
                      {a.ok ? "✓" : "✕"} {a.label}
                    </span>
                  ))}
                </div>
              )}
              {text && <div className="bubble">{text}</div>}
            </div>
          );
        })}

        {busy && (
          <div className="msg assistant">
            <div className="bubble typing" aria-label="Agent is typing">
              <span />
              <span />
              <span />
            </div>
          </div>
        )}

        {error && <p className="chat-error">Chat error: {error.message}</p>}
        <div ref={endRef} />
      </div>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          placeholder={disabled ? "Connecting…" : "Message your agent…"}
          rows={1}
          maxLength={MAX_CHARS}
          disabled={disabled}
          aria-label="Message"
        />
        {busy ? (
          <button type="button" className="btn" onClick={stop}>
            Stop
          </button>
        ) : (
          <button type="submit" className="btn primary" disabled={disabled || !input.trim()}>
            Send
          </button>
        )}
      </form>
    </section>
  );
}
