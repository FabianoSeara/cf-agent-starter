// Tests the chat tools without any real AI: a scripted "model" decides which tool
// to call, and we check what actually reaches the agent.
//
//   node scripts/tools-test.mjs        (Node 22.18+ runs the .ts import directly)

import { isStepCount, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { createChatTools } from "../src/chat-tools.ts";

let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failed++;
};

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined }
};

const stream = (chunks) => ({
  stream: new ReadableStream({
    start(c) {
      chunks.forEach((x) => c.enqueue(x));
      c.close();
    }
  })
});

const toolStep = (toolName, input) =>
  stream([
    { type: "tool-call", toolCallId: `call-${toolName}`, toolName, input: JSON.stringify(input) },
    { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage }
  ]);

const textStep = (text) =>
  stream([
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: text },
    { type: "text-end", id: "t1" },
    { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage }
  ]);

/** Runs one chat turn where the scripted model first calls `toolName`, then answers. */
async function turn(toolName, input) {
  const calls = [];
  const record = (name, ret) => (...args) => {
    calls.push({ name, args });
    return ret;
  };
  const tools = createChatTools({
    increment: record("increment", 5),
    decrement: record("decrement", 0),
    reset: record("reset", 0),
    setDisplayName: (n) => (calls.push({ name: "setDisplayName", args: [n] }), n),
    scheduleReminder: (s, n) => (calls.push({ name: "scheduleReminder", args: [s, n] }), { fireAt: Date.now() + s * 1000 }),
    cancelReminder: record("cancelReminder", true),
    getWeather: (city) => (calls.push({ name: "getWeather", args: [city] }), { place: city, now: { temperatureC: 24 } })
  });
  const model = new MockLanguageModelV4({ doStream: [toolStep(toolName, input), textStep("ok")] });
  const result = streamText({
    model,
    prompt: "test",
    tools,
    stopWhen: isStepCount(4)
  });
  const parts = [];
  for await (const part of result.fullStream ?? result.stream) parts.push(part);
  return {
    calls,
    toolResults: parts.filter((p) => p.type === "tool-result"),
    toolErrors: parts.filter((p) => p.type === "tool-error"),
    text: parts.filter((p) => p.type === "text-delta").map((p) => p.delta ?? p.text).join("")
  };
}

// 1. "remind me in 2 minutes to drink water"  ->  120 seconds, with a note
{
  const r = await turn("scheduleReminder", { seconds: 120, note: "Drink water" });
  check("scheduleReminder: valid call reaches the agent", r.calls.length === 1 && r.calls[0].args[0] === 120 && r.calls[0].args[1] === "Drink water");
  check("scheduleReminder: result is reported back", r.toolResults.length === 1 && r.toolResults[0].output?.scheduled === true);
  check("model continues and answers after the tool", r.text === "ok");
}

// 2. Out-of-range delays are rejected BEFORE reaching the agent
for (const seconds of [1, 4, 3601, 99999, -5, 1.5]) {
  const r = await turn("scheduleReminder", { seconds });
  check(`scheduleReminder: seconds=${seconds} rejected`, r.calls.length === 0 && r.toolErrors.length === 1);
}

// 3. A note over 80 characters is rejected
{
  const r = await turn("scheduleReminder", { seconds: 30, note: "x".repeat(81) });
  check("scheduleReminder: 81-char note rejected", r.calls.length === 0 && r.toolErrors.length === 1);
}

// 4. Counter tools
{
  const r = await turn("incrementCounter", { by: 5 });
  check("incrementCounter: by=5 reaches the agent", r.calls.length === 1 && r.calls[0].args[0] === 5 && r.toolResults[0].output.newValue === 5);
}
{
  const r = await turn("incrementCounter", {});
  check("incrementCounter: default is 1", r.calls.length === 1 && r.calls[0].args[0] === 1);
}
for (const by of [0, -1, 1001, 2.5, "ten"]) {
  const r = await turn("decrementCounter", { by });
  check(`decrementCounter: by=${JSON.stringify(by)} rejected`, r.calls.length === 0 && r.toolErrors.length === 1);
}
{
  const r = await turn("resetCounter", {});
  check("resetCounter reaches the agent", r.calls.length === 1 && r.calls[0].name === "reset");
}

// 5. Name tool
{
  const r = await turn("setDisplayName", { name: "  Fabiano  " });
  check("setDisplayName: trims and passes the name", r.calls.length === 1 && r.calls[0].args[0] === "Fabiano");
}
for (const name of ["", "   ", "y".repeat(41)]) {
  const r = await turn("setDisplayName", { name });
  check(`setDisplayName: ${JSON.stringify(name.slice(0, 10))}(len ${name.length}) rejected`, r.calls.length === 0 && r.toolErrors.length === 1);
}

// 6. Weather tool
{
  const r = await turn("getWeather", { city: "  Santos, Brazil " });
  check("getWeather: trims the city and reaches the agent", r.calls.length === 1 && r.calls[0].args[0] === "Santos, Brazil" && r.toolResults[0].output.place === "Santos, Brazil");
}
for (const input of [{}, { city: "" }, { city: "a" }, { city: "x".repeat(81) }, { city: 42 }, { city: null }]) {
  const r = await turn("getWeather", input);
  check(`getWeather: ${JSON.stringify(input).slice(0, 30)} rejected`, r.calls.length === 0 && r.toolErrors.length === 1);
}

// 7. Cancel + a tool the model invents
{
  const r = await turn("cancelReminder", {});
  check("cancelReminder reaches the agent", r.calls.length === 1);
}
{
  const r = await turn("sendEmail", { to: "someone@example.com" });
  check("unknown tool (sendEmail) is refused, nothing runs", r.calls.length === 0);
}

console.log(failed ? `\n${failed} FAILED` : "\nAll tool tests passed");
process.exit(failed ? 1 : 0);
