import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import agents from "agents/vite";
import { defineConfig } from "vite";

// Workers AI only runs on Cloudflare's network, so the `AI` binding is "remote".
// By default we skip remote bindings in dev: state, actions, schedules, and chat
// history all work offline, and you don't need a Cloudflare login to try the demo.
// Run `npm run dev:ai` (after `npx wrangler login`) to get real AI replies locally.
const useRemoteAI = process.env.USE_REMOTE_AI === "1";

export default defineConfig({
  // `agents()` adds the transform for the @callable() decorators that Vite's
  // default TypeScript transpiler (Oxc) doesn't lower yet.
  plugins: [agents(), react(), cloudflare({ remoteBindings: useRemoteAI })],
  build: { chunkSizeWarningLimit: 700 }
});
