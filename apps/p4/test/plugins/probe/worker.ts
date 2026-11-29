// The probe on a session's worker (see `contract.ts`): a plugin under test of the end-to-end tests (`testServer`'s
// `plugins`), of a root of its own, so it reaches p4 only through its API, as a third party's plugin does.

import { constant, contribute, defineFacet, type Writable } from "@earendil-works/p4/v1";
import { WorkerBusy, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { Probe } from "./contract.ts";

export default defineFacet((host) => {
	// A worker's reports go to its stderr through `console.error`, which no test reads: kept here as well.
	const reported: string[] = [];
	const write = console.error;
	console.error = (...args: unknown[]) => {
		reported.push(args.map(String).join(" "));
		write(...args);
	};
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
			outbox: async (on, ctx) => {
				await runtime.value.store.setOutbox(on, ctx);
				return null;
			},
			reported: async () => [...reported],
		};
	});
});
