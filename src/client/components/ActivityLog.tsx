import type { ActivityEntry } from "../../server";

const ICON = { action: "●", schedule: "⏰", system: "◆" } as const;

// Today: just the time. Older entries also show the date, so they can't be mistaken for today's.
const time = (ms: number) => {
  const d = new Date(ms);
  const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return d.toDateString() === new Date().toDateString()
    ? t
    : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${t}`;
};

export function ActivityLog({ entries }: { entries: ActivityEntry[] }) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>Activity</h2>
        <span className="tag">stored by the agent</span>
      </header>
      {entries.length === 0 ? (
        <p className="hint">Nothing yet.</p>
      ) : (
        <ul className="activity">
          {entries.map((e) => (
            <li key={e.id} className={`kind-${e.kind}`}>
              <span className="icon" aria-hidden="true">
                {ICON[e.kind]}
              </span>
              <span className="text">{e.text}</span>
              <time>{time(e.at)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
