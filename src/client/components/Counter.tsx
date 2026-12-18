type Props = {
  count: number | undefined;
  disabled: boolean;
  onIncrement: () => void;
  onDecrement: () => void;
  onReset: () => void;
};

export function Counter({ count, disabled, onIncrement, onDecrement, onReset }: Props) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>Counter</h2>
        <span className="tag">synced state</span>
      </header>
      <div className="counter">
        {/* key={count} replays the little pop animation on every change */}
        <output key={count} className="count" aria-live="polite">
          {count ?? "–"}
        </output>
        <div className="counter-actions">
          <button className="btn round" onClick={onDecrement} disabled={disabled} aria-label="Decrement">
            −
          </button>
          <button className="btn round primary" onClick={onIncrement} disabled={disabled} aria-label="Increment">
            +
          </button>
        </div>
        <button className="btn ghost small" onClick={onReset} disabled={disabled}>
          Reset
        </button>
      </div>
      <p className="hint">
        Each press runs <code>await agent.stub.increment(1)</code>. The agent updates its state and
        every connected client receives it.
      </p>
    </section>
  );
}
