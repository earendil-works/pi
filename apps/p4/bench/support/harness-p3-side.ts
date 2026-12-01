// The B side of the harness bench's apply rows (`bench/harness.ts`): p3's agent parts (main's, frozen) with the same
// kinds, held things and tools as the p4 side, in one file that goes when p3 does. p3 is driven, never edited.

import { defineTool } from "@earendil-works/p3/v1/worker";
import { obj } from "@earendil-works/pi-schema";
import { AgentParts } from "../../../p3/plugins/harness/agent-parts.ts";
import type { HarnessSession, HeldThing, ThingHarnessPart } from "../../../p3/plugins/things/contract.worker.ts";
import type { ApplySide } from "../harness.ts";

/** p3's agent parts over `kinds` kinds, kind 0's grant changed by `apply`. */
export function p3Side(kinds: number): ApplySide {
	const session = { session: "s1", workspace: "s1" } as unknown as HarnessSession;
	const parts = new AgentParts(session);
	let publications = 0;
	parts.registry.subscribe(() => publications++);
	const table = new Map(
		Array.from({ length: kinds }, (_, i) => {
			const kind = `bench.k${i}`;
			const part = (things: readonly HeldThing[]) => ({
				extension: {
					tools: things.flatMap(({ granted }) =>
						Array.from({ length: granted.size }, (_, t) =>
							defineTool({
								name: `${kind.replace(".", "_")}_${t}`,
								description: "A bench tool.",
								parameters: obj({}),
								execute: async () => ({ output: [] }),
							}),
						),
					),
				},
			});
			return [
				kind,
				{ value: { kind: { name: kind } as unknown as ThingHarnessPart["kind"], part }, plugin: "bench" },
			] as const;
		}),
	);
	const others = new Map(Array.from({ length: kinds }, (_, i) => [`bench.k${i}`, [heldThing(i, 2)]] as const));
	return {
		apply: (grant) => {
			const held = new Map(others);
			if (kinds > 0) held.set("bench.k0", [heldThing(0, grant === 0 ? 3 : 2)]);
			parts.apply(held, table);
		},
		publications: () => publications,
	};
}

/** A held thing of kind `i` granted `ticks` ticks (the part reads its id and grant). */
function heldThing(i: number, ticks: number): HeldThing {
	return {
		thing: `t${i}`,
		granted: new Set(Array.from({ length: ticks }, (_, t) => `tick${t}`)),
	} as unknown as HeldThing;
}
