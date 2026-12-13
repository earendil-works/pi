// A worker plugin of the runner's tests (`runner.test.ts`, built by `workerScripts`): at the worker's exit it writes
// its exit code to `exited` in the session's directory, synchronously, so a test that keeps its own process from
// running (a stalled server) sees that the worker exited, and how, without reading the process's state.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { contribute, defineFacet, plugin } from "@earendil-works/p4/v1";
import { WorkerRuntime } from "@earendil-works/p4/v1/worker";

/** The maker of the fixture's names. */
const runnerTestExitMarkPlugin = plugin("p4-runner-test-exit-mark");

export default defineFacet((host) => {
	contribute(host, runnerTestExitMarkPlugin.id("mark"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		self.open(
			async () => {
				const mark = join(runtime.value.dir, "exited");
				process.once("exit", (code) => writeFileSync(mark, String(code)));
			},
			// Kept past the host's close, which comes before the exit.
			() => {},
		);
	});
});
