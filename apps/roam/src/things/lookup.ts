// The kinds as the things store reads them (`KindsLookup`, one generation of the `ThingKinds` registry with the locks
// installed beside it). Each kind's rung table is a keyed read computed once with the kind, never a scan per question;
// a kind whose lock is in force answers its locked table (`lockedTable`: the ticks the lock withholds taken out). A
// kind no plugin registers now is read from its recorded ticks (`kind-forms.ts`) at version 0, its `placeAtLeast` too;
// one never registered here has an empty table (its things answer nobody).

import type { KindName, TableItem } from "@earendil-works/pi-roam/v1";
import { WORKSPACE_KIND } from "./contract.ts";
import { implementedName, type OwnerHistories } from "./interface.ts";
import type { KindInfo } from "./kind.ts";
import type { KindFacts } from "./kind-facts.ts";
import { lockedTable } from "./locked-table.ts";
import type { Locks } from "./policy-locks.ts";
import type { KindsLookup } from "./rules.ts";
import { type RungTable, rungTableOf } from "./rung-table.ts";
import type { RecordedTicks } from "./tables.ts";
import { WORKSPACE_ITEM } from "./workspace.ts";

/** The kinds as the store reads them: the rules' lookup, and each kind's data. */
export type Kinds = KindsLookup & {
	info(kind: KindName): KindInfo | undefined;
	/** Its facts as policy reads them (`undefined`: no plugin registers it now). */
	facts(kind: KindName): KindFacts | undefined;
	/** The registered interfaces' names, sorted (their owners installed with the kinds). */
	readonly interfaces: readonly KindName[];
};

/** A kind's recorded ticks by name (`undefined`: none recorded, or a kind registered now). */
export type RecordedKinds = (kind: KindName) => RecordedTicks | undefined;

/** The kinds of one registry generation over the recorded ticks a reader sees (see `lookupOf`). */
export type KindsOver = (recorded: RecordedKinds) => Kinds;

/** No ticks. */
const NO_TICKS: ReadonlySet<string> = new Set();

/** The ticks of each rung of a kind nobody declares: none. */
const NO_RUNGS = { viewer: NO_TICKS, participant: NO_TICKS, editor: NO_TICKS, admin: NO_TICKS };

/** The rung table of a kind nobody declares: no tick at any rung (built here: no declaration to check). */
const NO_TABLE: RungTable = {
	rungs: { people: NO_RUNGS, agents: NO_RUNGS },
	roles: { people: new Map(), agents: new Map() },
	here: { people: NO_RUNGS, agents: NO_RUNGS },
};

/**
 * The kinds of `table` (the `ThingKinds` registry's value, one generation) as `Kinds`, with the interfaces' owners
 * `owners` installed with it: what it implements as its installed owner agrees (`implementedName`), and the locks
 * `locks` installed beside it. A kind `table` lacks is read from the `recorded` the answer is given: its rung table and
 * whether it overrides as last registered, at version 0, implementing nothing (the store's own caches for the World, a
 * step check's view of them for a check).
 */
export function lookupOf(
	table: ReadonlyMap<KindName, TableItem<Registered>>,
	owners: OwnerHistories,
	locks: Locks,
): KindsOver {
	const interfaces = [...owners.keys()].sort();
	return (recorded) => ({
		tableOf: (kind) => {
			const info = table.get(kind)?.value;
			if (info !== undefined) {
				// In force for this registration only: a new one is gated again before it applies.
				const held = locks.locked.get(kind);
				return held?.registration === info
					? lockedTable(info.table, info.policy?.withholds ?? NO_WITHHELD)
					: info.table;
			}
			const kept = recorded(kind);
			return kept === undefined ? NO_TABLE : recordedTable(kind, kept);
		},
		versionOf: (kind) => table.get(kind)?.value.contract.version ?? 0,
		overrides: (kind) => table.get(kind)?.value.override ?? recorded(kind)?.override ?? false,
		placeAtLeast: (kind) => {
			const info = table.get(kind)?.value;
			return info === undefined ? (recorded(kind)?.placeAtLeast ?? undefined) : info.placeAtLeast;
		},
		interfaceOf: (kind) => implementedName(table.get(kind)?.value.interface, owners),
		lockedSeed: (kind) => {
			const seed = (locks.gates.get(kind) ?? locks.locked.get(kind))?.seed;
			return seed === "" ? undefined : seed;
		},
		info: (kind) => table.get(kind)?.value,
		facts: (kind) => table.get(kind)?.value.policy,
		interfaces,
	});
}

/** No ticks withheld. */
const NO_WITHHELD: readonly string[] = [];

/** A recorded kind's rung table, made once per record (a new record at every change of its row). */
function recordedTable(kind: KindName, kept: RecordedTicks): RungTable {
	let made = byRecord.get(kept);
	if (made === undefined) {
		made = rungTableOf(kept.ticks, kind);
		byRecord.set(kept, made);
	}
	return made;
}

/** Each recorded kind's rung table, by the cache's record: let go with it. */
const byRecord = new WeakMap<RecordedTicks, RungTable>();

/**
 * A kind as the lookup reads it: its data, and its policy facts when a plugin registered it (the `Workspace` contract
 * beside the kinds has none: no thing row is of it).
 */
type Registered = KindInfo & { readonly policy?: KindFacts };

/**
 * The kinds `table` and the `Workspace` contract beside them (its rung table read as a kind's), with `owners` and the
 * locks `locks`.
 */
export function kindsLookupOf(
	table: ReadonlyMap<KindName, TableItem<Registered>>,
	owners: OwnerHistories,
	locks: Locks,
): KindsOver {
	return lookupOf(new Map([...table, [WORKSPACE_KIND, WORKSPACE_ITEM]]), owners, locks);
}
