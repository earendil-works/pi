// The runner plugin on the server: contributes the local runner to `WorkerRunners`.
// The runner is a native of its object, so its end (a reload of this plugin, the server's close) closes it and stops
// every worker, and a successor's runner is contributed only after that close finished. The runner counts as closing
// from the object's end, which comes first.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { ServerRuntime, WorkerRunners } from "@earendil-works/p4/v1/server";
import { LocalRunner } from "./local-runner.ts";
import { runnerPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, runnerPlugin.id("local"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const runner = new LocalRunner(() => runtime.value);
		// A native's object withdraws its contributions at its seal and its successor runs after its natives closed
		// (Chord §§13, 21): two runners never start workers of one session side by side.
		// The open's context is aborted at the object's end (Chord §13): a server's close ends the object in the step that
		// ends the workers' links, before any worker's exit is handled.
		self.open(
			async (context) => {
				// An open's context always has the attempt's signal.
				runner.endsWith(context.abortSignal!);
				return runner;
			},
			(local) => local.close(),
		);
		self.contribute(WorkerRunners, runner);
	});
});
