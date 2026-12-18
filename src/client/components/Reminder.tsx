import { useEffect, useState } from "react";
import type { Reminder as ReminderState } from "../../server";

type Props = {
  reminder: ReminderState | null;
  fired: number;
  disabled: boolean;
  onSchedule: (seconds: number) => void;
  onCancel: () => void;
};

const OPTIONS = [15, 30, 60];

export function Reminder({ reminder, fired, disabled, onSchedule, onCancel }: Props) {
  const [seconds, setSeconds] = useState(15);
  const [now, setNow] = useState(Date.now());

  // Tick only while a reminder is pending.
  useEffect(() => {
    if (!reminder) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [reminder]);

  const remainingMs = reminder ? Math.max(0, reminder.fireAt - now) : 0;
  const total = reminder ? Math.max(seconds * 1000, remainingMs) : 1;
  const pct = reminder ? Math.round((remainingMs / total) * 100) : 0;

  return (
    <section className="card">
      <header className="card-head">
        <h2>Scheduled task</h2>
        <span className="tag">runs later</span>
      </header>

      {reminder ? (
        <div className="reminder-active">
          <div className="reminder-top">
            <span>
              Firing in <b>{(remainingMs / 1000).toFixed(1)}s</b>
            </span>
            <button className="btn ghost small" onClick={onCancel} disabled={disabled}>
              Cancel
            </button>
          </div>
          <div className="bar" aria-hidden="true">
            <div className="bar-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : (
        <div className="row">
          <select
            value={seconds}
            onChange={(e) => setSeconds(Number(e.target.value))}
            disabled={disabled}
            aria-label="Reminder delay"
          >
            {OPTIONS.map((s) => (
              <option key={s} value={s}>
                in {s} seconds
              </option>
            ))}
          </select>
          <button className="btn primary" onClick={() => onSchedule(seconds)} disabled={disabled}>
            Remind me
          </button>
        </div>
      )}

      <p className="hint">
        Uses <code>this.schedule(seconds, "reminderFired")</code>. The agent wakes itself up and
        logs the result, even if you close the tab. Reminders fired so far: <b>{fired}</b>.
      </p>
    </section>
  );
}
