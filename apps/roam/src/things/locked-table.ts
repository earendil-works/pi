// A locked kind's rung table (target §8, "Locked kinds"): its rung table with the ticks the lock withholds taken out of
// every rung's, every plugin role's and every rung's `here` set, for people and agents alike. Server code keeps every tick: it reads no
// rung table. Made once per table and held as long as the table is (a `WeakMap` by table). And the declaration
// policy of `lock.withholds`, checked at registration: what it takes out leaves every set closed.

import { memberNames, ticksOf } from "@earendil-works/pi-roam/v1";
import type { KindInfo } from "./kind.ts";
import { recordedTicksOf } from "./kind-forms.ts";
import { type Audience, type RungTable, rungTableOf } from "./rung-table.ts";
import type { Rung } from "./rungs.ts";

/**
 * `table` without the ticks `withheld` names (a kind's `lock.withholds`, checked at registration: no tick left gives
 * one, so each set stays closed). The same answer while the table's kind keeps its `withholds`.
 */
export function lockedTable(table: RungTable, withheld: readonly string[]): RungTable {
	if (withheld.length === 0) return table;
	const known = byTable.get(table);
	if (known !== undefined && sameNames(known.withheld, withheld)) return known.locked;
	// The table is the kind's contract's; its `withholds` its server facet's, which a reload may change on its own.
	const locked = without(table, new Set(withheld));
	byTable.set(table, { withheld, locked });
	return locked;
}

/** Each rung table's locked form and the ticks it withholds, by table: let go with it. */
const byTable = new WeakMap<RungTable, { readonly withheld: readonly string[]; readonly locked: RungTable }>();

/** Whether `a` and `b` name the same ticks in the same order (a registration's list, compared name by name). */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a === b || (a.length === b.length && a.every((name, i) => name === b[i]));
}

/** `table` with the ticks `out` removed from every set. */
function without(table: RungTable, out: ReadonlySet<string>): RungTable {
	const rungs = (sets: Readonly<Record<Rung, ReadonlySet<string>>>) =>
		Object.fromEntries(Object.entries(sets).map(([rung, ticks]) => [rung, minus(ticks, out)])) as Record<
			Rung,
			ReadonlySet<string>
		>;
	const roles = (audience: Audience) =>
		new Map([...table.roles[audience]].map(([role, ticks]) => [role, minus(ticks, out)] as const));
	return {
		rungs: { people: rungs(table.rungs.people), agents: rungs(table.rungs.agents) },
		roles: { people: roles("people"), agents: roles("agents") },
		here: { people: rungs(table.here.people), agents: rungs(table.here.agents) },
	};
}

/** `ticks` without those in `out`. */
function minus(ticks: ReadonlySet<string>, out: ReadonlySet<string>): ReadonlySet<string> {
	return new Set([...ticks].filter((tick) => !out.has(tick)));
}

/**
 * Refuses (throws, declaration policy) kind `info`'s `withholds` unless each is a tick of it that gives no state
 * member directly (its things' values stay readable), no tick kept gives one, and the table without them is the table
 * built from the ticks kept: every set stays closed (a tick a withheld one gives is still given where it was).
 */
export function checkWithholds(info: KindInfo, withholds: readonly string[]): void {
	const { ticks } = recordedTicksOf(info);
	const withheld = new Set(withholds);
	const state = new Set(memberNames(info.contract).state);
	// The contract's ticks: what each gives, members included (the recorded ones give ticks only).
	const declared = ticksOf(info.contract);
	for (const name of withholds) {
		const tick = declared.find((one) => one.name === name);
		if (tick === undefined) throw new Error(`${info.name}: lock.withholds names "${name}", no tick of the kind`);
		const given = tick.gives.find((member) => state.has(member));
		if (given !== undefined)
			throw new Error(`${info.name}: lock.withholds "${name}" gives state "${given}" directly`);
	}
	for (const tick of ticks) {
		const given = withheld.has(tick.name) ? undefined : tick.gives.find((member) => withheld.has(member));
		if (given !== undefined)
			throw new Error(`${info.name}: tick "${tick.name}" gives "${given}", which a lock withholds`);
	}
	const kept = rungTableOf(
		ticks.filter((tick) => !withheld.has(tick.name)),
		info.name,
	);
	if (!sameTable(kept, lockedTable(info.table, withholds))) {
		throw new Error(`${info.name}: lock.withholds leaves a tick that only a withheld one gives`);
	}
}

/** Whether `a` and `b` hold the same ticks in every set. */
function sameTable(a: RungTable, b: RungTable): boolean {
	return (["people", "agents"] as const).every(
		(audience) =>
			Object.entries(a.rungs[audience]).every(([rung, ticks]) => sameSet(ticks, b.rungs[audience][rung as Rung])) &&
			Object.entries(a.here[audience]).every(([rung, ticks]) => sameSet(ticks, b.here[audience][rung as Rung])) &&
			[...new Set([...a.roles[audience].keys(), ...b.roles[audience].keys()])].every((role) =>
				sameSet(a.roles[audience].get(role) ?? NO_TICKS, b.roles[audience].get(role) ?? NO_TICKS),
			),
	);
}

/** No ticks: a plugin role one table has and the other doesn't. */
const NO_TICKS: ReadonlySet<string> = new Set();

/** Whether `a` and `b` hold the same members. */
function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
	return a.size === b.size && [...a].every((member) => b.has(member));
}
