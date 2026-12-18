type Props = {
  name: string | undefined;
  disabled: boolean;
  onSave: (name: string) => void;
};

export function Profile({ name, disabled, onSave }: Props) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>Profile</h2>
        <span className="tag">persistent</span>
      </header>
      {/* key={name} resets the input whenever the saved name changes (even from another tab) */}
      <form
        key={name}
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const value = new FormData(e.currentTarget).get("name");
          if (typeof value === "string") onSave(value);
        }}
      >
        <input
          name="name"
          defaultValue={name ?? ""}
          placeholder="Your name"
          maxLength={40}
          disabled={disabled}
          aria-label="Display name"
        />
        <button className="btn" type="submit" disabled={disabled}>
          Save
        </button>
      </form>
      <p className="hint">The agent greets you by this name and stores it across visits.</p>
    </section>
  );
}
