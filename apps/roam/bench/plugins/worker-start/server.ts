// The runner bench's server plugin, in a launched Pi's user root (no sign-in exists for a client): the command
// `bench.start` starts the worker of a new session by holding its `BenchWorker` as the server (held until this object
// ends), and `bench.versions` answers the version each held worker shows now.

import {
	BACKGROUND_CONTEXT,
	contribute,
	defineFacet,
	type Reference,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { BenchWorker } from "./contract.ts";

export default defineFacet((host) => {
	// The held workers, read by both commands (an object contributes to a registry once).
	const held: Reference<typeof BenchWorker>[] = [];
	contribute(host, "bench.start", (self) => {
		const runtime = self.registry(ServerRuntime);
		// The server's holds end with this object (the server's close).
		self.open(
			async () => held,
			(holds) => {
				for (const hold of holds.splice(0)) hold.release();
			},
		);
		self.contribute(ServerCommands, {
			name: "bench.start",
			run: async (ctx) => {
				const session = `bench-${held.length + 1}` as SessionId;
				// Held past the command's answer, until this object ends.
				const worker = runtime.value.host.hold(BenchWorker, { session }, BACKGROUND_CONTEXT);
				held.push(worker);
				await until(worker.state, (state) => state.kind === "live", ctx);
				return session;
			},
		});
	});
	contribute(host, "bench.versions", (self) => {
		self.contribute(ServerCommands, {
			name: "bench.versions",
			run: async () => held.map((worker) => (worker.state.value.kind === "live" ? worker.version.value : null)),
		});
	});
});
