// The whole repository's vitest suites as one run: every package's config is a project, so one pool schedules all test
// files (no package waits for another to finish), longest first (`LongestFirst`). A new package's vitest config is added
// to `projects`. A package's own `npm test` still runs its config alone (Durable's runs its projects here);
// `scripts/test-suite.sh` picks projects for CI's parallel jobs.

import { availableParallelism } from "node:os";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { defineConfig, mergeConfig } from "vitest/config";
import durable from "./packages/durable/vitest.config.ts";

/**
 * Orders the test files of every project together, the longest first by the last run's durations (files without one,
 * new or never run, first, larger files first): the run ends when its last file does, so the long ones must not start
 * last. Vitest's own sequencer orders by project first, which leaves a later project's long files to the end.
 */
class LongestFirst extends BaseSequencer {
	override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
		const { cache, config } = this.ctx;
		const ranked = files.map((spec) => {
			const key = `${spec.project.name}:${relative(config.root, spec.moduleId)}`;
			return {
				spec,
				duration: cache.getFileTestResults(key)?.duration,
				size: cache.getFileStats(key)?.size ?? 0,
			};
		});
		ranked.sort((a, b) => {
			if (a.duration !== undefined && b.duration !== undefined) return b.duration - a.duration;
			if (a.duration !== b.duration) return a.duration === undefined ? -1 : 1;
			return b.size - a.size;
		});
		return ranked.map(({ spec }) => spec);
	}
}

export default defineConfig({
	test: {
		sequence: { sequencer: LongestFirst },
		reporters: process.env.GITHUB_ACTIONS ? ["dot", "github-actions"] : ["dot"],
		silent: "passed-only",
		// Chord's and Durable's Node tests fork processes and run esbuild on every core: a worker per core leaves them
		// little room on a machine busy with other work. On 18 cores with a load of 15 from other processes, Chord's
		// suite alone took 522 s with timeouts at 17 workers and 251 s at 8; this whole run 117 s at 13, 107 s at 17.
		maxWorkers: Math.max(2, Math.round(availableParallelism() * 0.75)),
		projects: [
			"packages/agent",
			"packages/ai",
			"packages/chord",
			"packages/chord/vitest.isolated.config.ts",
			"packages/codemode",
			"packages/coding-agent",
			"packages/coding-agent/vitest.isolated.config.ts",
			"packages/env",
			"packages/mcp",
			"packages/schema",
			"packages/telemetry",
			"packages/evals/vitest.test.config.ts",
			"packages/durable/vitest.config.ts",
			// Durable's suite again with the Session's document cache evicting each unattached document right after use,
			// without the files that never open a Session (they would run the same code twice).
			mergeConfig(durable, {
				test: {
					name: "durable-evicting",
					root: fileURLToPath(new URL("./packages/durable", import.meta.url)),
					env: { PI_DURABLE_DOCUMENT_RETENTION_MS: "0" },
					exclude: [
						"test/codemode-imports.test.ts",
						"test/env-*.test.ts",
						"test/images-*.test.ts",
						"test/sqlite-commit*.test.ts",
						"test/storage-runtime-boundary.test.ts",
						"test/tool-args-typebox.test.ts",
						"test/tools-images*.test.ts",
					],
				},
			}),
			"packages/durable/vitest.store.config.ts",
			"packages/durable/vitest.isolated.config.ts",
			"packages/durable/test-workers/vitest.config.ts",
		],
	},
});
