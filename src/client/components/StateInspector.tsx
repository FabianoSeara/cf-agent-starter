import type { DemoState } from "../../server";

export type LastUpdate = { source: "server" | "client"; at: number };

type Props = {
  state: DemoState | undefined;
  lastUpdate: LastUpdate | null;
};

export function StateInspector({ state, lastUpdate }: Props) {
  // Keep the JSON short: show only the newest activity entry.
  const shown = state ? { ...state, activity: state.activity.slice(0, 1) } : null;

  return (
    <section className="card">
      <header className="card-head">
        <h2>Live agent state</h2>
        {lastUpdate && (
          <span className="tag" key={lastUpdate.at}>
            last update from {lastUpdate.source}
          </span>
        )}
      </header>
      <pre className="json" key={lastUpdate?.at ?? 0}>
        {shown ? JSON.stringify(shown, null, 2) : "Connecting…"}
      </pre>
      <p className="hint">
        This is <code>agent.state</code> straight from the hook. Nothing here is polled; the agent
        pushes every change.
      </p>
    </section>
  );
}
