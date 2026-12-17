// Chord's Node tests use workspace sources and canonical temporary paths.

import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
import { isolatedTestFiles, SHARED_WORKER_SETUP } from "../../vitest.base.ts";

// Test files share workers (`isolate: false`) unless they mock modules or need fresh module state
// (vitest.isolated.config.ts runs those); see ../coding-agent/vitest.config.ts.
const ROOT = fileURLToPath(new URL(".", import.meta.url));
export const ISOLATED = isolatedTestFiles(ROOT, ["**/*.{test,spec}.?(c|m)[jt]s?(x)"]);

// Spawned processes and bundles still need built workspace packages.
export const shared = defineConfig({
	test: {
		environment: "node",
		// The hang guard of a case and of a hook, as the node:test suites' (--test-timeout=120000): no case races the
		// machine's speed with a deadline of its own; a case that forks or builds takes seconds alone and many times that
		// under a loaded machine (ERNDL-1412: vitest's 5 s default failed such cases in the gates with nothing wrong).
		testTimeout: 120_000,
		hookTimeout: 120_000,
		// A failed case prints the waits it was stuck in; the second runs the support modules' hooks for each file (the
		// isolated files import those modules too) and resets the process between files sharing a worker.
		setupFiles: ["./test/pending-setup.ts", SHARED_WORKER_SETUP],
		// Fixtures and esbuild must name the same files when macOS's temporary directory is a symlink.
		env: { TMPDIR: realpathSync(tmpdir()) },
	},
	resolve: { conditions: ["source"] },
	ssr: { resolve: { conditions: ["source"] } },
});

export default mergeConfig(
	shared,
	defineConfig({
		test: {
			isolate: false,
			exclude: [...configDefaults.exclude, ...ISOLATED],
			// Closes the hosts a file left open: in a shared worker they would run on into the files after it.
			setupFiles: ["./test/file-hosts-setup.ts"],
			restoreMocks: true,
			unstubGlobals: true,
			unstubEnvs: true,
		},
	}),
);
