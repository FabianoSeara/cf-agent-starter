import { useAgentChat } from "@cloudflare/ai-chat/react";
import { useAgent } from "agents/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DemoAgent, DemoState } from "../server";
import { ActivityLog } from "./components/ActivityLog";
import { Chat } from "./components/Chat";
import { Counter } from "./components/Counter";
import { Profile } from "./components/Profile";
import { Reminder } from "./components/Reminder";
import { StateInspector, type LastUpdate } from "./components/StateInspector";
import { playSiren, stopSiren, unlockAudio } from "./alarm";
import { createNewUserId, getUserId, shareUrl } from "./identity";

type Connection = "connecting" | "connected" | "disconnected";

// Remembers only the choice to mute, in this browser (written when the person flips the switch).
const SOUND_KEY = "agent-demo-sound";
const readSoundPreference = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
};

export function App() {
  const [userId] = useState(getUserId);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [lastUpdate, setLastUpdate] = useState<LastUpdate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(readSoundPreference);
  const [alarm, setAlarm] = useState<{ text: string; soundBlocked: boolean } | null>(null);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const lastFired = useRef<number | null>(null);

  // 1) Connect to *this user's* agent over a WebSocket. `state` is kept in sync
  //    automatically: whenever the agent calls setState(), every client gets it.
  const agent = useAgent<DemoAgent, DemoState>({
    agent: "DemoAgent",
    name: userId,
    onOpen: () => setConnection("connected"),
    onClose: () => setConnection("disconnected"),
    onStateUpdate: (_state, source) => setLastUpdate({ source, at: Date.now() })
  });

  // 2) Chat with the same agent. Messages are stored by the agent, replies stream in.
  const chat = useAgentChat({ agent });

  const state = agent.state;
  const ready = connection === "connected" && !!state;

  // Calls a method on the agent (RPC over the same WebSocket) and surfaces errors.
  const run = useCallback(async (call: () => Promise<unknown>) => {
    try {
      setError(null);
      await call();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  // A reminder fired while this page was open: show a banner and sound the siren.
  // The first value we see after loading is only remembered, so reloading never replays an old alarm.
  const fired = state?.remindersFired;
  useEffect(() => {
    if (fired === undefined) return;
    const previous = lastFired.current;
    lastFired.current = fired;
    if (previous === null || fired <= previous) return;
    setAlarm({ text: state?.activity[0]?.text ?? "Reminder fired", soundBlocked: false });
    if (soundOnRef.current) {
      void playSiren().then((played) => {
        if (!played) setAlarm((a) => (a ? { ...a, soundBlocked: true } : a));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fired]);

  // While an alarm is showing, make the browser tab itself say so (useful when the tab is in the background).
  useEffect(() => {
    if (!alarm) return;
    const original = document.title;
    document.title = "⏰ Reminder! · " + original;
    return () => {
      document.title = original;
    };
  }, [alarm]);

  const dismissAlarm = () => {
    stopSiren();
    setAlarm(null);
  };

  const enableSound = async () => {
    if (await unlockAudio()) {
      setAlarm((a) => (a ? { ...a, soundBlocked: false } : a));
      void playSiren(4000);
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    try {
      localStorage.setItem(SOUND_KEY, next ? "on" : "off");
    } catch {
      /* storage unavailable: the choice just won't be remembered */
    }
    if (next) void playSiren(1200);
    else stopSiren();
  };

  const switchUser = () => {
    createNewUserId();
    // Drop ?user= so the freshly created id is used.
    history.replaceState(null, "", location.pathname);
    location.reload();
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true" />
          <div>
            <h1>Persistent Agent Demo</h1>
            <p>Cloudflare Agents · state, actions, schedules, chat</p>
          </div>
        </div>
        <div className="topbar-right">
          <span className={`pill ${connection}`} role="status">
            <span className="dot" /> {connection}
          </span>
          <span className="user-chip" title="Your agent's name. It is its own Durable Object.">
            agent <code>{userId}</code>
          </span>
          <button className="btn ghost small" aria-pressed={soundOn} onClick={toggleSound}>
            {soundOn ? "🔔 Sound on" : "🔕 Sound off"}
          </button>
          {soundOn && (
            <button className="btn ghost small" onClick={() => void playSiren(1500)}>
              Test siren
            </button>
          )}
          <a className="btn ghost small" href={shareUrl(userId)} target="_blank" rel="noreferrer">
            Open in new tab
          </a>
          <button className="btn ghost small" onClick={switchUser}>
            New user
          </button>
        </div>
      </header>

      <section className="tryit" aria-label="Quick tip">
  <strong>Tip:</strong> State syncs across tabs and reminders keep firing even if you close the tab.
</section>

      {alarm && (
        <div className="alarm" role="alert">
          <span className="alarm-text">⏰ {alarm.text.replace(/^⏰\s*/, "")}</span>
          {alarm.soundBlocked && (
            <button className="btn small" onClick={enableSound}>
              Enable sound
            </button>
          )}
          <button className="btn small primary" onClick={dismissAlarm}>
            {soundOn && !alarm.soundBlocked ? "Stop" : "Dismiss"}
          </button>
        </div>
      )}

      {error && (
        <div className="toast" role="alert">
          {error}
        </div>
      )}

      <main className="grid">
        <div className="col">
          <Counter
            count={state?.count}
            disabled={!ready}
            onIncrement={() => run(() => agent.stub.increment(1))}
            onDecrement={() => run(() => agent.stub.decrement(1))}
            onReset={() => run(() => agent.stub.reset())}
          />
          <Profile
            name={state?.displayName}
            disabled={!ready}
            onSave={(name) => run(() => agent.stub.setDisplayName(name))}
          />
          <Reminder
            reminder={state?.reminder ?? null}
            fired={state?.remindersFired ?? 0}
            disabled={!ready}
            onSchedule={(seconds) => run(() => agent.stub.scheduleReminder(seconds))}
            onCancel={() => run(() => agent.stub.cancelReminder())}
          />
          <ActivityLog entries={state?.activity ?? []} />
        </div>

        <div className="col">
          <Chat chat={chat} name={state?.displayName} disabled={connection !== "connected"} />
          <StateInspector state={state} lastUpdate={lastUpdate} />
        </div>
      </main>

      <footer className="footnote">
        Each browser gets its own agent (a Durable Object with SQLite). Reload the page and your
        counter, activity, and chat history are still there. Weather data by{" "}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a> (CC BY 4.0).
      </footer>
    </div>
  );
}
