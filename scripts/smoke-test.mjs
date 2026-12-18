// End-to-end check against a running dev server (or a deployed Worker).
//   npm run dev            # in one terminal
//   npm run smoke          # in another   (BASE=https://your-worker.workers.dev to test a deploy)
import { AgentClient } from "agents/client";

const BASE = new URL(process.env.BASE ?? "http://127.0.0.1:5173");
const secure = BASE.protocol === "https:";
const user = `smoke-${Math.random().toString(36).slice(2, 8)}`;

let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "✓" : "✗"} ${label}${extra ? `  (${extra})` : ""}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(100);
  }
  return false;
};

function connect(name) {
  const client = { state: null, updates: 0 };
  client.ws = new AgentClient({
    agent: "DemoAgent",
    name,
    host: BASE.host,
    protocol: secure ? "wss" : "ws",
    onStateUpdate: (s) => {
      client.state = s;
      client.updates++;
    }
  });
  client.call = (m, args = []) => client.ws.call(m, args);
  return client;
}

const rejects = async (p) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

const a = connect(user);
const b = connect(user); // same agent, second "tab"
const other = connect(`${user}-other`); // a different user

await Promise.all([a.ws.ready, b.ws.ready, other.ws.ready]);
ok(await until(() => a.state && b.state && other.state), "all clients receive initial state");
ok(a.state.count === 0 && a.state.displayName === "Guest", "fresh agent starts from initialState");

// --- callable actions + realtime sync -------------------------------------------------
ok((await a.call("increment", [1])) === 1, "increment(1) returns 1");
ok((await a.call("increment", [4])) === 5, "increment(4) returns 5");
ok((await a.call("decrement", [2])) === 3, "decrement(2) returns 3");
ok(await until(() => b.state.count === 3), "second tab sees count=3 without asking", `b.count=${b.state.count}`);
ok(other.state.count === 0, "a different user's agent is isolated");

// --- validation (server never trusts the client) ---------------------------------------
ok(!!(await rejects(a.call("increment", [1.5]))), "rejects non-integer amounts");
ok(!!(await rejects(a.call("increment", [5000]))), "rejects out-of-range amounts");
ok(!!(await rejects(a.call("setDisplayName", ["   "]))), "rejects empty display name");
ok(a.state.count === 3, "failed calls did not change state");

// --- profile -----------------------------------------------------------------------------
await a.call("setDisplayName", ["Ana"]);
ok(await until(() => b.state.displayName === "Ana"), "display name syncs to other tab");

// --- scheduled task ----------------------------------------------------------------------
const rem = await a.call("scheduleReminder", [5]);
ok(typeof rem.fireAt === "number" && a.state.reminder?.scheduleId === rem.scheduleId, "scheduleReminder stores a pending reminder");
ok(await a.call("cancelReminder"), "cancelReminder cancels it");
ok(await until(() => a.state.reminder === null), "state shows no reminder after cancel");

await a.call("scheduleReminder", [5]);
const t0 = Date.now();
ok(await until(() => a.state.remindersFired === 1, 12000), "scheduled task fires on its own", `${((Date.now() - t0) / 1000).toFixed(1)}s`);
ok(a.state.reminder === null, "reminder cleared after firing");
ok(a.state.activity[0].text.includes("Reminder fired"), "agent logged the fired reminder");
ok(await until(() => b.state.remindersFired === 1), "other tab got the scheduled change too");

// --- persistence: a brand-new connection sees the saved state -----------------------------
a.ws.close();
b.ws.close();
await sleep(300);
const c = connect(user);
await c.ws.ready;
ok(await until(() => c.state?.count === 3 && c.state.displayName === "Ana"), "new connection loads persisted state");

// --- chat history endpoint -----------------------------------------------------------------
const res = await fetch(new URL(`/agents/demo-agent/${user}/get-messages`, BASE));
ok(res.ok, "chat history endpoint responds", `HTTP ${res.status}`);

c.ws.close();
other.ws.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
