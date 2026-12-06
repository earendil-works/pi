// The kinds as the things store reads them (one generation of the `ThingKinds` registry, with the interfaces' owners
// installed with it): the rules' lookup (`KindsLookup`), each kind's ticks listed once, whom each is for a keyed read
// of its data, never a scan per question. A kind no plugin registers now is read from its recorded ticks
// (`kind-forms.ts`), if this store ever registered it: its things are answered as before it went, at version 0, its
// rows of older versions read through its recorded tick history.

import { type KindName, type TableItem, tickMapping } from "@earendil-works/p4/v1";
import type { TickFor } from "./contract.ts";
import { WORKSPACE_KIND } from "./contract.ts";
import { implementedName, type OwnerHistories } from "./interface.ts";
import type { KindInfo } from "./kind.ts";
import { declaredTicksOf } from "./kind-forms.ts";
import { NO_GUESTS } from "./makes.ts";
import type { KindsLookup } from "./rules.ts";
import type { RecordedTicks } from "./tables.ts";
import { WORKSPACE_ITEM } from "./workspace.ts";

/**
 * How a tick row written at a version of its kind reads now: `"current"` as written (the version in use, or a kind
 * nobody declares, whose rows count for nobody), what each tick of its version became (a renamed tick's new name, a
 * split's targets, none for a removed one; a name absent was no tick then), or `undefined` for a version its kind's
 * history lacks (a code downgrade, a new base, a version no registration recorded), which fails closed.
 */
export type TickReading = "current" | ReadonlyMap<string, readonly string[]> | undefined;

/** The kinds as the store reads them: the rules' lookup, and each kind's data. */
export type Kinds = KindsLookup & {
	info(kind: KindName): KindInfo | undefined;
	/** How a row of kind `kind` written at `version` reads now (see `TickReading`). */
	readingOf(kind: KindName, version: number): TickReading;
	/** The registered interfaces' names, sorted (their owners installed with the kinds). */
	readonly interfaces: readonly KindName[];
};

/** A kind's recorded ticks by name (`undefined`: none recorded, or a kind registered now). */
export type RecordedKinds = (kind: KindName) => RecordedTicks | undefined;

/**
 * One kind's ticks as the rules read them: all, those for people (sorted: an owner's answer), whom each is for, and
 * each with the ticks it gives, directly or through another.
 */
type KindTicks = {
	readonly all: readonly string[];
	readonly people: readonly string[];
	readonly for: ReadonlyMap<string, TickFor>;
	readonly gives: ReadonlyMap<string, ReadonlySet<string>>;
};

const NO_TICKS: KindTicks = { all: [], people: [], for: new Map(), gives: new Map() };
const GIVES_NONE: ReadonlySet<string> = new Set();

/** The kinds of one registry generation over the recorded ticks a reader sees (see `lookupOf`). */
export type KindsOver = (recorded: RecordedKinds) => Kinds;

/**
 * The kinds of `table` (the `ThingKinds` registry's value, one generation) as `Kinds`, with the interfaces' owners
 * `owners` installed with it: each kind's ticks listed once, whom each is for a keyed read (`tickFor`), never a scan
 * per question; what it implements as its installed owner agrees (`implementedName`). A kind `table` lacks is read from
 * the `recorded` the answer is given: its ticks, guests and whether it overrides as last registered, at version 0, implementing
 * nothing (the store's own caches for the World, a step check's view of them for a check).
 */
export function lookupOf(table: ReadonlyMap<KindName, TableItem<KindInfo>>, owners: OwnerHistories): KindsOver {
	const ticks = new Map([...table].map(([kind, { value }]) => [kind, kindTicksOf(declaredTicksOf(value))] as const));
	const interfaces = [...owners.keys()].sort();
	return (recorded) => {
		const ticksOfKind = (kind: KindName): KindTicks => {
			const registered = ticks.get(kind);
			if (registered !== undefined) return registered;
			const kept = recorded(kind);
			return kept === undefined ? NO_TICKS : recordedKindTicks(kept);
		};
		return {
			tickFor: (kind, tick) => ticksOfKind(kind).for.get(tick),
			ticksOf: (kind) => ticksOfKind(kind).all,
			peopleTicksOf: (kind) => ticksOfKind(kind).people,
			givenBy: (kind, tick) => ticksOfKind(kind).gives.get(tick) ?? GIVES_NONE,
			versionOf: (kind) => table.get(kind)?.value.contract.version ?? 0,
			guestsOf: (kind) => {
				const info = table.get(kind)?.value;
				return info === undefined ? (recorded(kind)?.guests ?? NO_GUESTS) : (info.defaultTicks.guests ?? NO_GUESTS);
			},
			overrides: (kind) => table.get(kind)?.value.override ?? recorded(kind)?.override ?? false,
			interfaceOf: (kind) => implementedName(table.get(kind)?.value.interface, owners),
			info: (kind) => table.get(kind)?.value,
			readingOf: (kind, version) => {
				const contract = table.get(kind)?.value.contract;
				if (contract !== undefined)
					return version === contract.version ? "current" : tickMapping(contract, version);
				const kept = recorded(kind);
				if (kept === undefined || version === kept.version) return "current";
				return recordedHistory(kept).get(version);
			},
			interfaces,
		};
	};
}

/** A recorded kind's ticks as the rules read them, made once per record (a new record at every change of its row). */
function recordedKindTicks(kept: RecordedTicks): KindTicks {
	let ticks = byRecord.get(kept);
	if (ticks === undefined) {
		ticks = kindTicksOf(kept.ticks);
		byRecord.set(kept, ticks);
	}
	return ticks;
}

/** Each recorded kind's ticks as read, by the cache's record: let go with it. */
const byRecord = new WeakMap<RecordedTicks, KindTicks>();

/** A recorded kind's older versions, each with what its ticks became, made once per record. */
function recordedHistory(kept: RecordedTicks): ReadonlyMap<number, ReadonlyMap<string, readonly string[]>> {
	let history = historyByRecord.get(kept);
	if (history === undefined) {
		history = new Map(
			kept.history.map(({ version, ticks }) => [version, new Map(ticks.map(({ name, now }) => [name, now]))]),
		);
		historyByRecord.set(kept, history);
	}
	return history;
}

/** Each recorded kind's history as read, by the cache's record: let go with it. */
const historyByRecord = new WeakMap<RecordedTicks, ReadonlyMap<number, ReadonlyMap<string, readonly string[]>>>();

/**
 * Declared ticks `declared` (each with whom it is for and the known ticks it gives directly) as the rules read them:
 * each with every tick it gives, directly or through another (Chord's ticks giving ticks).
 */
function kindTicksOf(declared: RecordedTicks["ticks"]): KindTicks {
	const direct = new Map(declared.map(({ name, gives }) => [name, gives]));
	const gives = new Map<string, ReadonlySet<string>>();
	for (const { name } of declared) {
		const reached = new Set<string>();
		const walk = (tick: string) => {
			for (const next of direct.get(tick) ?? []) {
				if (reached.has(next)) continue;
				reached.add(next);
				walk(next);
			}
		};
		walk(name);
		if (reached.size > 0) gives.set(name, reached);
	}
	const all = declared.map(({ name }) => name);
	const people = declared
		.filter((tick) => tick.for !== "agents")
		.map(({ name }) => name)
		.sort();
	return { all, people, for: new Map(declared.map((tick) => [tick.name, tick.for])), gives };
}

/** The kinds `table` and the `Workspace` contract beside them (a workspace's own rows are of it), with `owners`. */
export function kindsLookupOf(table: ReadonlyMap<KindName, TableItem<KindInfo>>, owners: OwnerHistories): KindsOver {
	return lookupOf(new Map([...table, [WORKSPACE_KIND, WORKSPACE_ITEM]]), owners);
}
