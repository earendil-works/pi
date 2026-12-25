import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		environment: "node",
		globalSetup: ["test/build-daemon.ts"],
		// The tests start daemon processes and copy its debug binary (over 80 MB): slow on a busy machine.
		testTimeout: 30_000,
	},
	resolve: {
		conditions: ["source"],
	},
	ssr: { resolve: { conditions: ["source"] } },
});
