// The apply bench's server plugin, in a launched Pi's user root: the command `bench.heap` answers the server's heap
// in use once garbage was collected (three full collections), for the soak's settled readings. The server runs with
// no-op telemetry (p4's default): the in-memory recorder keeps every span and would grow the heap by design (D117).
// Loaded, it turns V8's bytecode flushing off in the server (`performance.md`, How to measure): a flush of functions
// idle for a while would shrink a reading, and hide a small growth per apply.

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";

export default defineFacet((host) => {
	setFlagsFromString("--no-flush-bytecode");
	contribute(host, "bench.heap", (self) => {
		self.contribute(ServerCommands, {
			name: "bench.heap",
			run: async () => {
				setFlagsFromString("--expose-gc");
				// The flag set, a new context's `gc` is V8's collector.
				const gc = runInNewContext("gc") as () => void;
				for (let i = 0; i < 3; i++) {
					await new Promise((resolve) => setImmediate(resolve));
					gc();
				}
				return process.memoryUsage().heapUsed;
			},
		});
	});
});
