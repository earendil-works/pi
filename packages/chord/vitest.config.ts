// Chord's Node tests use workspace sources and canonical temporary paths.

import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { defineConfig } from "vitest/config";

// Spawned processes and bundles still need built workspace packages.
export default defineConfig({
	test: {
		environment: "node",
		// The hang guard of a case and of a hook, as the node:test suites' (--test-timeout=120000): no case races the
		// machine's speed with a deadline of its own; a case that forks or builds takes seconds alone and many times that
		// under a loaded machine (ERNDL-1412: vitest's 5 s default failed such cases in the gates with nothing wrong).
		testTimeout: 120_000,
		hookTimeout: 120_000,
		// A failed case prints the waits it was stuck in.
		setupFiles: ["./test/pending-setup.ts"],
		// Fixtures and esbuild must name the same files when macOS's temporary directory is a symlink.
		env: { TMPDIR: realpathSync(tmpdir()) },
	},
	resolve: { conditions: ["source"] },
	ssr: { resolve: { conditions: ["source"] } },
});
