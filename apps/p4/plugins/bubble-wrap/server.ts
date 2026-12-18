// The bubble wrap kind on the server: a sheet's value (its round, pops and counts), kept by the base, and what a sheet
// is for one caller (the things layer admits; nothing here checks a caller).

import { defineFacet, partyKey } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { Sheet, SheetKind } from "./contract.ts";
import { bubbleWrapPlugin } from "./plugin.ts";

/** A sheet's value: no pops until the first. */
const Value = bubbleWrapPlugin.thingValue(SheetKind, "pops", {
	// 2: a square sheet, 56 bubbles; a sheet from before starts anew (its pops sat in another layout).
	version: 2,
	schema: Sheet,
	empty: { round: 0, pops: [], counts: [] },
	migrate: () => ({ round: 0, pops: [], counts: [] }),
});

export default defineFacet((host) => {
	thingServer(host, SheetKind, {
		values: [Value],
		implement: ({ thing, caller, self }) => {
			const sheet = Value.at(self, thing);
			return {
				sheet: () => sheet.value,
				pop: async ({ bubble }, ctx) => {
					// Only people and agents pop; the server calls no method of a sheet.
					if (caller.kind === "server") return null;
					const by = partyKey(caller.kind === "person" ? caller : { kind: "agent", session: caller.session });
					return sheet.update((current) => {
						if (current.pops.some((pop) => pop.bubble === bubble)) return current;
						current.pops.push({ bubble, by });
						const mine = current.counts.find((count) => count.by === by);
						if (mine === undefined) current.counts.push({ by, count: 1 });
						else mine.count += 1;
						return current;
					}, ctx);
				},
				fresh: (ctx) => sheet.update((current) => ({ ...current, round: current.round + 1, pops: [] }), ctx),
			};
		},
	});
});
