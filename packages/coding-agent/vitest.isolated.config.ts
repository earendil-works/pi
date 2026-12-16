// coding-agent's test files that mock modules or rely on fresh module state, each in a fresh module graph (vitest.config.ts runs the rest sharing
// workers).
import { defineConfig, mergeConfig } from "vitest/config";
import { ISOLATED, shared } from "./vitest.config.ts";

export default mergeConfig(
	shared,
	defineConfig({ test: { name: "pi-coding-agent-isolated", include: ISOLATED, isolate: true } }),
);
