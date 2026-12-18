// MUST be the first import in main.tsx: it has to run before any library creates a Zod schema.
//
// Zod (used inside the AI SDK) normally probes whether `eval` is allowed to speed up validation.
// Our Content-Security-Policy forbids eval on purpose, so we tell Zod up front and skip the probe.
import { z } from "zod";

z.config({ jitless: true });
