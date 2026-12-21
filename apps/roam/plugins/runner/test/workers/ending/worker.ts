// A worker plugin of the runner's tests (`runner.test.ts`, built by `workerScripts`): it says `started` on the rig's
// gate (`gate.sock` in the runner's data directory) and, at the test's word `end`, ends the worker
// (`WorkerRuntime.end`), its end step (`atEnd`) saying `ending`, then `reload` once a reload reached the process (its
// IPC message, as the base hears it), and waiting for the word `go`. So a test sees an ending worker take no reload
// while its step runs, and stop once it finished.

import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";

/** The maker of the fixture's names. */
const runnerTestEndingPlugin = plugin("roam-runner-test-ending");

export default defineFacet((host) => {
	contribute(host, runnerTestEndingPlugin.id("ending"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		self.onLive(async () => {
			const gate = await opened(join(runtime.value.dir, "..", "..", "gate.sock"));
			say(gate, "started");
			await word(gate, "end");
			runtime.value.atEnd(async () => {
				say(gate, "ending");
				process.on("message", (message) => {
					// The base's control envelope (`api/v1/shared/control.ts`): `{ piRoam: { kind, ... } }`.
					if ((message as { piRoam?: { kind?: string } }).piRoam?.kind === "reload") say(gate, "reload");
				});
				await word(gate, "go");
				gate.destroy();
			});
			runtime.value.end();
		});
	});
});

/** The gate at `path`, connected. */
function opened(path: string): Promise<Socket> {
	return new Promise((resolve) => {
		const gate = connect(path, () => resolve(gate));
		gate.setEncoding("utf8");
	});
}

/** Says `event` on `gate`, as a stand-in reports. */
function say(gate: Socket, event: string): void {
	gate.write(`${JSON.stringify({ event, scripts: "" })}\n`);
}

/** Resolves once the test says `expected` on `gate`. */
function word(gate: Socket, expected: string): Promise<void> {
	return new Promise((resolve) => {
		const listen = (data: string) => {
			if (data.trim() !== expected) return;
			gate.off("data", listen);
			resolve();
		};
		gate.on("data", listen);
	});
}
