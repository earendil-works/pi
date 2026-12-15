// The hot-swap probe's worker facet: the worker's generation tokens after garbage collection, and its heap snapshot. A
// session's worker runs with `--expose-gc` (`WORKER_V8_FLAGS`).

import { writeHeapSnapshot } from "node:v8";
import { allow, constant, defineFacet, deny } from "@earendil-works/p4/v1";
import { WorkerHeap } from "./contract.ts";

/** A token as the facets of a generation leave it (`test/hot-swap/generations.ts`). */
type Token = {
	readonly run: string;
	readonly plugin: string;
	readonly kind: string;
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

export default defineFacet((host) => {
	host.serve(
		WorkerHeap,
		() => ({
			tokens: async () => {
				await collect();
				const tokens = ((globalThis as { __hsTokens?: Token[] }).__hsTokens ?? []).map((token) => ({
					run: token.run,
					plugin: token.plugin,
					kind: token.kind,
					gen: token.gen,
					alive: token.ref.deref() !== undefined,
				}));
				return JSON.stringify(tokens);
			},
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
