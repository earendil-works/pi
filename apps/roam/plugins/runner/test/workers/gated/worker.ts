// A worker plugin of the runner's tests (`runner.test.ts`, built by `workerScripts`): an object whose native's close
// says `closing` on the rig's gate (`gate.sock` in the runner's data directory, as a stand-in reports there) and waits
// for the test's word: `go` ends the close, `fail` makes it throw (the worker's host close fails), none holds it (the
// worker's forced exit ends it). So a test sees a stopping worker stay while its closes run, and what follows each.

import { connect } from "node:net";
import { join } from "node:path";
import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";

/** The maker of the fixture's names. */
const runnerTestGatedPlugin = plugin("roam-runner-test-gated");

export default defineFacet((host) => {
	contribute(host, runnerTestGatedPlugin.id("gated"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		self.open(
			async () => join(runtime.value.dir, "..", "..", "gate.sock"),
			(gate) => closeAsked(gate),
		);
	});
});

/** Says `closing` on the gate at `path` and settles as the test's word says. */
function closeAsked(path: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const gate = connect(path);
		gate.setEncoding("utf8");
		gate.once("connect", () => gate.write(`${JSON.stringify({ event: "closing", scripts: "" })}\n`));
		gate.once("data", (word: string) => {
			gate.destroy();
			if (word.trim() === "go") resolve();
			else reject(new Error("the gated close failed, as the test asked"));
		});
	});
}
