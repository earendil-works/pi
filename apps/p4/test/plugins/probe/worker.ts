// The probe on a session's worker (see `contract.ts`): a plugin under test of the end-to-end tests (`testServer`'s
// `plugins`), of a root of its own, so it reaches p4 only through its API, as a third party's plugin does.

import { spawn } from "node:child_process";
import { constant, contribute, defineFacet, type Writable } from "@earendil-works/p4/v1";
import { WorkerBusy, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { Probe } from "./contract.ts";

export default defineFacet((host) => {
	let busy: Writable<number> | undefined;
	contribute(host, "probe.busy", (self) => {
		busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
	});
	// Whoever reaches the worker passed the route's admission (`SessionAgent`): the probe admits every caller.
	host.serve(Probe, (_params, _principal, self) => {
		const runtime = self.registry(WorkerRuntime);
		return {
			pid: constant(process.pid),
			busy: async (count) => {
				busy?.set(count);
				return null;
			},
			crash: async () => {
				setImmediate(() => process.exit(1));
				return null;
			},
			vanish: async () => {
				// The worker's IPC channel is its descriptor 3, passed on to the orphan, so it stays open after the exit.
				const orphan = spawn("sleep", ["60"], { detached: true, stdio: ["ignore", "ignore", "ignore", 3] });
				orphan.unref();
				setImmediate(() => process.exit(1));
				return orphan.pid ?? -1;
			},
			outbox: async (on, ctx) => {
				await runtime.value.store.setOutbox(on, ctx);
				return null;
			},
		};
	});
});
