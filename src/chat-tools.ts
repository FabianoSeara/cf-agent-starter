import { tool } from "ai";
import { z } from "zod";

/**
 * The only things the chat model is allowed to do. Every tool calls a method on
 * the agent itself, so a chat request ends up in exactly the same code path as a
 * button click (same validation, same activity log, same state sync).
 *
 * Keeping this in its own file, behind a small interface, means it can be tested
 * without Cloudflare's runtime (see scripts/tools-test.mjs).
 */
export interface AgentActions {
  increment(by: number): number | Promise<number>;
  decrement(by: number): number | Promise<number>;
  reset(): number | Promise<number>;
  setDisplayName(name: string): string | Promise<string>;
  scheduleReminder(seconds: number, note?: string): { fireAt: number } | Promise<{ fireAt: number }>;
  cancelReminder(): boolean | Promise<boolean>;
  getWeather(city: string): unknown | Promise<unknown>;
}

export function createChatTools(actions: AgentActions) {
  return {
    incrementCounter: tool({
      description: "Add to the user's counter. Use it when they ask to increase, add or bump the counter.",
      inputSchema: z.object({
        by: z.number().int().min(1).max(1000).default(1).describe("How much to add (whole number, 1-1000)")
      }),
      execute: async ({ by }) => ({ newValue: await actions.increment(by) })
    }),

    decrementCounter: tool({
      description: "Subtract from the user's counter. Use it when they ask to decrease or lower the counter.",
      inputSchema: z.object({
        by: z.number().int().min(1).max(1000).default(1).describe("How much to subtract (whole number, 1-1000)")
      }),
      execute: async ({ by }) => ({ newValue: await actions.decrement(by) })
    }),

    resetCounter: tool({
      description: "Set the user's counter back to 0.",
      inputSchema: z.object({}),
      execute: async () => ({ newValue: await actions.reset() })
    }),

    setDisplayName: tool({
      description: "Change the name the agent uses for the user.",
      inputSchema: z.object({
        name: z.string().trim().min(1).max(40).describe("The new name, at most 40 characters")
      }),
      execute: async ({ name }) => ({ name: await actions.setDisplayName(name) })
    }),

    scheduleReminder: tool({
      description:
        "Schedule ONE reminder that fires once after a delay (5 to 3600 seconds). " +
        "It replaces any pending reminder. It cannot repeat. Convert minutes to seconds yourself.",
      inputSchema: z.object({
        seconds: z.number().int().min(5).max(3600).describe("Delay in seconds, 5-3600"),
        note: z.string().trim().max(80).optional().describe("Short text to show when it fires")
      }),
      execute: async ({ seconds, note }) => {
        const { fireAt } = await actions.scheduleReminder(seconds, note);
        return { scheduled: true, inSeconds: seconds, fireAtIso: new Date(fireAt).toISOString() };
      }
    }),

    cancelReminder: tool({
      description: "Cancel the pending reminder, if there is one.",
      inputSchema: z.object({}),
      execute: async () => ({ cancelled: await actions.cancelReminder() })
    }),

    getWeather: tool({
      description:
        "Get the REAL current weather and a 3-day forecast for a city (Celsius, km/h), from Open-Meteo. " +
        "Use it whenever the user asks about weather, temperature, rain or a forecast. " +
        "Pass only the place name; add the country to avoid mix-ups (for example \"Santos, Brazil\").",
      inputSchema: z.object({
        city: z.string().trim().min(2).max(80).describe("City name, optionally followed by the country")
      }),
      execute: async ({ city }) => actions.getWeather(city)
    })
  };
}

export type ChatTools = ReturnType<typeof createChatTools>;
