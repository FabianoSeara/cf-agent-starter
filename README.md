# cf-agent-starter

A small app I built to learn how a persistent agent works on Cloudflare. Each visitor gets their own agent that remembers things, keeps every open tab in sync, wakes up on its own to run a reminder, and answers in a chat.

It runs on Cloudflare Workers with the Agents SDK, Workers AI, React and Vite.

## About this project

I'm Fabiano, a software engineer in training, learning AI, programming with AI, and security (DevSecOps). I built this project myself, using Claude (an AI assistant by Anthropic) as a coding partner.

**What I did:** I defined the features and the interface, set up the environment and deployment, tested everything manually, found and reported issues, ran the automated checks, reviewed the security notes, and made all the final decisions on what went in.

**What Claude did:** It wrote a large part of the code and tests, suggested the architecture and security headers, and helped me understand how the pieces fit together.

I'm sharing this openly so it's clear how it was made: I directed the work, tested it, and decided what was kept.

## What it does

- Every browser gets its own agent (a Durable Object with SQLite), so the counter, name and chat history are still there after a reload.
- Open the page in two tabs and they stay in sync. Change something in one and the other updates.
- You can schedule a reminder, close everything, and it still fires on the server. The activity log shows it.
- When a reminder fires and the page is open, a siren plays and a banner appears. There is a sound on/off button and a "Test siren" button.
- The chat can actually do things: change the counter, set your name, set or cancel a reminder. It shows a ✓ for each action that really happened.
- Ask the chat for the weather in any city and it looks it up on [Open-Meteo](https://open-meteo.com/). No API key needed.

## Run it

You need Node 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. Things worth trying:

Tip: State syncs across tabs and reminders keep firing even if you close the tab.

### Chat in local development

Workers AI only runs on Cloudflare's network, so plain `npm run dev` works for everything except the AI replies. To get real replies locally, log in and use the other command:

```bash
npx wrangler login
npm run dev:ai
```

This can use your Workers AI allowance, even locally. The weather question also needs this mode, because the model has to decide to call the weather tool.

## Deploy

```bash
npx wrangler login
npm run deploy
```

No secrets are needed. The chat uses the `AI` binding from `wrangler.jsonc`.

## How it fits together

```
Browser ──WebSocket──▶ Worker ──▶ DemoAgent "<user id>"
   ▲                              ├─ state (SQLite), pushed to every open tab
   └── state, results, chat ◀─────┤─ schedule (alarms)
                                  └─ chat history (SQLite) + Workers AI
```

| What you see | What does it | Where |
|---|---|---|
| Counter, name and log update live | `this.setState()` on the agent, `useAgent()` in the page | `src/server.ts`, `src/client/App.tsx` |
| Buttons that call the server | `@callable()` methods, called like `agent.stub.increment(1)` | `src/server.ts` |
| A reminder that fires later | `this.schedule(seconds, "reminderFired")`, stored in the agent's SQLite | `scheduleReminder`, `reminderFired` |
| Streaming chat | `onChatMessage()` with `streamText`, and `useAgentChat()` in the page | `onChatMessage`, `components/Chat.tsx` |
| Chat that does things | AI SDK tools that call the same agent methods the buttons use | `src/chat-tools.ts` |
| Weather | A `getWeather` tool that calls Open-Meteo from the Worker | `src/weather.ts` |
| Siren | The synced `remindersFired` counter goes up and the page plays a sound made with the Web Audio API (no audio file) | `src/client/alarm.ts` |
| One agent per person | A random id in `localStorage` is the agent's name | `src/client/identity.ts` |

## Project layout

```
src/server.ts              The agent, chat limits, and the Worker entry
src/chat-tools.ts          The list of things the chat is allowed to do
src/weather.ts             Open-Meteo lookup
src/client/                The React page, siren, user id, styles
public/_headers            Security headers and caching for the deployed site
public/robots.txt          Lets search engines in, keeps them out of /agents/
wrangler.jsonc             Worker, assets, AI binding, Durable Object
scripts/                   Tests (see below) and a checker for a deployed site
```

## Tests

Start `npm run dev` in one terminal and run this in another:

```bash
npm run test:all
```

That runs 140 checks:

- `smoke`: the whole backend over a real WebSocket (21)
- `test:tools`: the chat tools, using a scripted fake model so no AI is needed (31)
- `test:weather`: the weather lookup against a fake network, including bad input and outages (39)
- `test:security`: things an attacker might try, like another website's origin, odd agent names, private methods and hostile input (49)

After you deploy, you can check the live site (HTTPS, certificate, headers, compression, wss):

```bash
node scripts/check-site.mjs https://cf-agent-starter.YOUR-NAME.workers.dev
```

I also ran automated browser tests in fresh private windows at desktop and phone sizes. Real audio and a live weather lookup were not covered there, so try those yourself.

## Security notes

What is already in place:

- A strict Content-Security-Policy and other headers in `public/_headers`. No inline scripts, no `eval`, no framing.
- Other websites can't open a WebSocket to your agents. Agent names must match `[a-z0-9-]{3,40}`.
- Only `@callable()` methods can be called from the browser. Everything is validated again on the server.
- The chat is limited to 1000 characters per message and 20 messages per 10 minutes per agent. The model sees the last 20 messages and 50 are stored.
- The chat can only use the tools listed in `src/chat-tools.ts`, and a failed tool tells the model it failed, so it can't claim it worked.
- No cookies, no analytics, no tracking. The browser stores a random id, plus your sound on/off choice if you press that button. The Worker contacts Open-Meteo only when someone asks about weather, and the city name goes with that request.
- `npm audit` found 0 known vulnerabilities when I last ran it.

## Before using this for real

It's a demo, so a few things are on purpose:

- **There is no login.** Anyone who knows an agent's name can connect to it, and the `?user=` link is a share link. For real users, authenticate in the Worker before `routeAgentRequest` and take the agent name from the signed-in user.
- **Chat limits are per agent.** Someone could create new agents to get fresh limits and use up your Workers AI quota. Add a [Cloudflare rate limiting rule](https://developers.cloudflare.com/waf/rate-limiting-rules/) on `/agents/*`, and set a usage alert.
- **Models can be tricked** with prompt injection. That is why the chat tools only touch the user's own counter, name and one reminder. Don't give a chat tool access to anything the user couldn't do themselves.
- **Open-Meteo is free for non-commercial use only** and asks for credit (it's in the footer, CC BY 4.0). For a commercial product, use a paid plan or another provider and keep the key in `wrangler secret`.
- **The siren only plays while the page is open.** It is not a push notification.
- Optional: a custom domain with HSTS, and a canonical link and `og:image` in `index.html` once you know the final address.

## Troubleshooting

- `SyntaxError: Invalid or unexpected token` in dev: the `agents()` plugin in `vite.config.ts` handles the `@callable()` decorators. Keep it, and don't turn on `experimentalDecorators` in `tsconfig.json`.
- `vite dev` asks for `CLOUDFLARE_API_TOKEN`: you ran with remote bindings. Use `npm run dev`, or log in and use `npm run dev:ai`.
- The chat says the AI model isn't reachable: expected in plain `npm run dev`. See "Chat in local development".
- The workerd process crashes on Windows: install the Microsoft Visual C++ Redistributable (x64), then try again.

## Credits

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).

Developed by [Fabiano Seára](https://github.com/FabianoSeara) as part of my career-transition portfolio into DevSecOps.

[Linkedin](https://www.linkedin.com/in/fabiano-se%C3%A1ra-074892239/) . [GitHub](https://github.com/FabianoSeara)