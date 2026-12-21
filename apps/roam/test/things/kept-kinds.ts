// Kept things' test fixtures (`kept.test.ts`, `things-old-store.test.ts`): a kind a keeper keeps, a workspace made with
// one, and the base's runtime with the config files' fence answering from the generations a test sets.

import {
	defineFacet,
	editor,
	int,
	type KeptFrom,
	obj,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type ThingId,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { ids, standInConfig } from "@earendil-works/pi-roam/v1/testing";

const testNames = plugin("test");

/** A kind a keeper keeps (an MCP server's shape): its `making` writes data its `deleted` clears, and records `kept`. */
export const Kept = testNames.thing("kept", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ n: int() }),
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, atLeast: viewer } },
});

/** A workspace made with one of the kept kind's things (not fixed, not kept): what its `making` gets. */
export const Shelf = testNames.workspace("shelf", { leaf: false, make: { atLeast: editor }, input: obj({}) });

/** What the kept kind's hooks did and got, its data by thing, and the gate its `making` waits at. */
export const KEPT = {
	making: [] as { readonly n: number; readonly kept: KeptFrom | null }[],
	deleted: [] as ThingId[],
	data: new Map<ThingId, number>(),
	makingGate: undefined as Promise<void> | undefined,
	inMaking: Promise.withResolvers<void>(),
};

/** The kept kind's plugin, and the shelf's. */
export const KEPT_FACET: PluginFacet<PiRoamPrincipal> = {
	name: "roam-test-kept",
	facet: defineFacet((host) => {
		thingServer(host, Kept, {
			implement: () => ({}),
			making: async ({ thing, input, kept }) => {
				KEPT.making.push({ n: input.n, kept });
				KEPT.data.set(thing, input.n);
				KEPT.inMaking.resolve();
				await KEPT.makingGate;
			},
			deleted: async (thing) => {
				KEPT.deleted.push(thing);
				KEPT.data.delete(thing);
			},
		});
		workspaceServer(host, Shelf, {
			making: async () => ({ things: [{ kind: Kept, name: "Starter", input: { n: 0 }, fixed: false }] }),
		});
	}),
};

/** The config files' current generations, by name, as the test's runtime answers them. */
export const GENERATIONS = new Map<string, number>();

/**
 * The base's runtime as the things plugin reads it, with the config files' fence (`config.current`) answering from
 * `GENERATIONS` (C's `ServerRuntime.config`, the part a kept make's fence calls).
 */
export const RUNTIME_WITH_CONFIG: PluginFacet<PiRoamPrincipal> = {
	name: "pi.server",
	facet: defineFacet((host) =>
		host.serve(ServerRuntime, {
			compose: () =>
				({
					machine: { user: "ann", hostname: "test" },
					config: {
						...standInConfig(),
						current: (name: string, generation: number) => GENERATIONS.get(name) === generation,
					},
				}) as unknown as ServerRuntime,
		}),
	),
};

export const KEEPER = ids.plugin("test.keeper");
export const FILE = "things.json";

/** Resets `KEPT` and `GENERATIONS` between cases: `FILE` at generation 1. */
export function resetKept(): void {
	GENERATIONS.clear();
	GENERATIONS.set(FILE, 1);
	KEPT.making.length = 0;
	KEPT.deleted.length = 0;
	KEPT.data.clear();
	KEPT.makingGate = undefined;
	KEPT.inMaking = Promise.withResolvers<void>();
}
