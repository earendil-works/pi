// The hot-swap probe plugin's worker facet: the worker's generation tokens, after garbage collection or as they are,
// and its heap snapshot. A session's worker runs with `--expose-gc` (`WORKER_V8_FLAGS`).

import { writeHeapSnapshot } from "node:v8";
import { allow, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { WorkerHeap } from "./contract.ts";

/** A token as the facets of a generation leave it (`../generations.ts`). */
type HeldToken = {
	readonly run: string;
	readonly plugin: string;
	readonly kind: "server" | "worker" | "web";
	readonly gen: number;
	readonly ref: WeakRef<object>;
};

/** Collects garbage four times, a turn apart (a `WeakRef` read in a turn keeps its target to the turn's end). */
async function collect(): Promise<void> {
	const gc = (globalThis as { gc?: () => void }).gc;
	if (gc === undefined) throw new Error("hot-swap probe: the worker runs without --expose-gc");
	for (let round = 0; round < 4; round++) {
		await new Promise((resolve) => setImmediate(resolve));
		gc();
	}
}

/** The worker's tokens now. */
function states() {
	const tokens = (globalThis as { __hsTokens?: HeldToken[] }).__hsTokens ?? [];
	return tokens.map(({ run, plugin, kind, gen, ref }) => ({
		run,
		plugin,
		kind,
		gen,
		alive: ref.deref() !== undefined,
	}));
}

export default defineFacet((host) => {
	host.serve(
		WorkerHeap,
		() => ({
			pid: constant(process.pid),
			tokens: async () => {
				await collect();
				return states();
			},
			peek: async () => states(),
			snapshot: async (path) => {
				await collect();
				return writeHeapSnapshot(path);
			},
		}),
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("hot-swap probe: the server only")),
		},
	);
});
