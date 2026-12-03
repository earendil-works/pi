// The skeleton and runner benches' server plugin, in a launched Pi's user root: the command `bench.gc` runs one full,
// memory-reducing garbage collection in the server (V8's last resort, as under memory pressure) before the bench reads
// its settled USS, and answers what the V8 heap and its external memory hold then (`heapUsed`, `external`, bytes).
// Without it the reading depended on whether V8's memory reducer had run: the same server after the runner's rollouts
// read about 65 or about 95 MiB from run to run, the 30 MiB its V8 heap held (heapTotal 22 or 51 MiB) until a
// collection, and an idle minute more did not shrink it (`performance.md`, "Readings").

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";

/** V8's collector with its options (`--expose-gc`'s `gc`). */
type Collector = (options: { type: "major"; execution: "sync"; flavor: "last-resort" }) => void;

export default defineFacet((host) => {
	contribute(host, "bench.gc", (self) => {
		self.contribute(ServerCommands, {
			name: "bench.gc",
			run: async () => {
				setFlagsFromString("--expose-gc");
				// The flag set, a new context's `gc` is V8's collector.
				const gc = runInNewContext("gc") as Collector;
				gc({ type: "major", execution: "sync", flavor: "last-resort" });
				const { heapUsed, external } = process.memoryUsage();
				return { heapUsed, external };
			},
		});
	});
});
