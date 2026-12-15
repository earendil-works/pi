import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
import { isolatedTestFiles, SHARED_WORKER_SETUP } from "../../vitest.base.ts";

const durableSrcIndex = fileURLToPath(new URL("./src/index.ts", import.meta.url));
const durableSrcTesting = fileURLToPath(new URL("./src/testing/index.ts", import.meta.url));

// Test files share workers (`isolate: false`) unless they mock modules or need fresh module state
// (vitest.isolated.config.ts runs those); see ../coding-agent/vitest.config.ts.
const ROOT = fileURLToPath(new URL(".", import.meta.url));
export const ISOLATED = isolatedTestFiles(ROOT, ["test/**/*.{test,spec}.?(c|m)[jt]s?(x)"]);

export const shared = defineConfig({
	test: {
		environment: "node",
		// The hang guard of a case and of a hook, as the node:test suites' (--test-timeout=120000): no case races the
		// machine's speed with a deadline of its own (ERNDL-1412: vitest's 5 s default failed code-mode restart cases in
		// the gates with nothing wrong).
		testTimeout: 120_000,
		hookTimeout: 120_000,
		// Run in workerd by their own config: `npm run test:workers`.
		exclude: [...configDefaults.exclude, "test-workers/**"],
		// The second prints the waits a failed case was stuck in.
		setupFiles: ["./test/setup-document-retention.ts", "./test/pending-setup.ts"],
	},
	resolve: {
		conditions: ["source"],
		alias: [
			{ find: /^@earendil-works\/pi-durable$/, replacement: durableSrcIndex },
			{ find: /^@earendil-works\/pi-durable\/testing$/, replacement: durableSrcTesting },
		],
	},
	ssr: { resolve: { conditions: ["source"] } },
});

export default mergeConfig(
	shared,
	defineConfig({
		test: {
			isolate: false,
			exclude: ISOLATED,
			setupFiles: [SHARED_WORKER_SETUP],
			restoreMocks: true,
			unstubGlobals: true,
			unstubEnvs: true,
		},
	}),
);
