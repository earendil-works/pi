// The kinds as the things store reads them (one generation of the `ThingKinds` registry, with the interfaces' owners
// installed with it): the rules' lookup (`KindsLookup`), each kind's ticks listed once, whom each is for a keyed read
// of its data, never a scan per question.

import type { TableItem } from "@earendil-works/p4/v1";
import { ticksOf } from "@earendil-works/p4/v1";
import { WORKSPACE_KIND } from "./contract.ts";
import { implementedName, type OwnerHistories } from "./interface.ts";
import { type KindInfo, tickFor } from "./kind.ts";
import { NO_GUESTS } from "./makes.ts";
import type { KindsLookup } from "./rules.ts";
import { WORKSPACE_ITEM } from "./workspace.ts";

/** The kinds as the store reads them: the rules' lookup, and each kind's data. */
export type Kinds = KindsLookup & {
	info(kind: string): KindInfo | undefined;
	/** The registered interfaces' names, sorted (their owners installed with the kinds). */
	readonly interfaces: readonly string[];
};

/** One kind's ticks as the rules read them: all, and those for people (sorted: an owner's answer). */
type KindTicks = { readonly all: readonly string[]; readonly people: readonly string[] };

const NO_TICKS: KindTicks = { all: [], people: [] };

/**
 * The kinds of `table` (the `ThingKinds` registry's value, one generation) as `Kinds`, with the interfaces' owners
 * `owners` installed with it: each kind's ticks listed once, whom each is for a keyed read of its data (`tickFor`),
 * never a scan per question; what it implements as its installed owner agrees (`implementedName`).
 */
export function lookupOf(table: ReadonlyMap<string, TableItem<KindInfo>>, owners: OwnerHistories): Kinds {
	const ticks = new Map(
		[...table].map(([kind, { value }]): [string, KindTicks] => {
			// The ticks the things layer knows (those with a `for`): the workspace's internal ones are none of them.
			const all = ticksOf(value.contract)
				.map(({ name }) => name)
				.filter((tick) => tickFor(value, tick) !== undefined);
			const people = all.filter((tick) => tickFor(value, tick) !== "agents").sort();
			return [kind, { all, people }];
		}),
	);
	return {
		tickFor: (kind, tick) => {
			const info = table.get(kind)?.value;
			return info === undefined ? undefined : tickFor(info, tick);
		},
		ticksOf: (kind) => (ticks.get(kind) ?? NO_TICKS).all,
		peopleTicksOf: (kind) => (ticks.get(kind) ?? NO_TICKS).people,
		versionOf: (kind) => table.get(kind)?.value.contract.version ?? 0,
		guestsOf: (kind) => table.get(kind)?.value.defaultTicks.guests ?? NO_GUESTS,
		stackingOf: (kind) => table.get(kind)?.value.stacking ?? "all",
		interfaceOf: (kind) => implementedName(table.get(kind)?.value.interface, owners),
		info: (kind) => table.get(kind)?.value,
		interfaces: [...owners.keys()].sort(),
	};
}

/** The kinds `table` and the `Workspace` contract beside them (a workspace's own rows are of it), with `owners`. */
export function kindsLookupOf(table: ReadonlyMap<string, TableItem<KindInfo>>, owners: OwnerHistories): Kinds {
	return lookupOf(new Map([...table, [WORKSPACE_KIND, WORKSPACE_ITEM]]), owners);
}
