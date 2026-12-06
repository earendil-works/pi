// A kind's rung table (target §3, §11): for each rung and audience the ticks it has, every tick whose reach the rung
// meets, for that audience, with every tick they give (the closure Chord takes over `gives`); and for each plugin role
// the ticks it adds. Computed once from a kind's ticks (its declaration, or its record in `p4.things.kind-forms` for a
// kind no plugin registers now), then looked up per admission. Data only, on every host: the page reads the same table
// for Share's invite preview.

import type { TickFor } from "./contract.ts";
import { covers } from "./declaration.ts";
import { type Reach, RUNGS, type Rung, reaches } from "./rungs.ts";

/** Whose rung a table answers for: a person's or a session's agents'. */
export type Audience = "people" | "agents";

/** A tick as the table is built from: its name, whom it is for, its reach and what it gives (ticks among members). */
export type TableTick = {
	readonly name: string;
	readonly for: TickFor;
	readonly atLeast: Reach;
	readonly gives: readonly string[];
};

/** A kind's rung table (see the file's head). */
export type RungTable = {
	/** Per audience and rung, the ticks it has. */
	readonly rungs: Readonly<Record<Audience, Readonly<Record<Rung, ReadonlySet<string>>>>>;
	/** Per audience and plugin role, the ticks it adds. */
	readonly roles: Readonly<Record<Audience, ReadonlyMap<string, ReadonlySet<string>>>>;
};

/** The ticks a rung's table holds for no tick: a shared empty set. */
const NONE: ReadonlySet<string> = new Set();

/** The rung table of a kind with `ticks`. */
export function rungTableOf(ticks: readonly TableTick[]): RungTable {
	const byName = new Map(ticks.map((tick) => [tick.name, tick]));
	return {
		rungs: { people: rungsFor(ticks, byName, "people"), agents: rungsFor(ticks, byName, "agents") },
		roles: { people: rolesFor(ticks, byName, "people"), agents: rolesFor(ticks, byName, "agents") },
	};
}

/** The ticks `rung` has for `audience` in `table`, with what plugin roles `extras` add. */
export function ticksAt(
	table: RungTable,
	rung: Rung,
	audience: Audience,
	extras: readonly string[] = [],
): ReadonlySet<string> {
	const base = table.rungs[audience][rung];
	const added = extras.map((role) => table.roles[audience].get(role)).filter((ticks) => ticks !== undefined);
	if (added.length === 0) return base;
	// A union of closed sets is closed: each role's ticks come with what they give.
	const all = new Set(base);
	for (const ticks of added) for (const tick of ticks) all.add(tick);
	return all;
}

/** Each rung's ticks for `audience`: those whose reach it meets, closed over `gives`. */
function rungsFor(
	ticks: readonly TableTick[],
	byName: ReadonlyMap<string, TableTick>,
	audience: Audience,
): Readonly<Record<Rung, ReadonlySet<string>>> {
	const own = ticks.filter((tick) => covers(tick.for, audience));
	const at = (rung: Rung) =>
		closure(
			own.filter((tick) => reaches(rung, tick.atLeast.rung)),
			byName,
		);
	return Object.fromEntries(RUNGS.map((rung) => [rung, at(rung)])) as Record<Rung, ReadonlySet<string>>;
}

/** Each plugin role's ticks for `audience`: those naming it, closed over `gives`. */
function rolesFor(
	ticks: readonly TableTick[],
	byName: ReadonlyMap<string, TableTick>,
	audience: Audience,
): ReadonlyMap<string, ReadonlySet<string>> {
	const roles = new Map<string, ReadonlySet<string>>();
	const own = ticks.filter((tick) => covers(tick.for, audience));
	for (const role of new Set(own.flatMap((tick) => tick.atLeast.roles))) {
		roles.set(
			role,
			closure(
				own.filter((tick) => tick.atLeast.roles.includes(role)),
				byName,
			),
		);
	}
	return roles;
}

/** `granted` with every tick they give, directly or through others (members given are no ticks: left out). */
function closure(granted: readonly TableTick[], byName: ReadonlyMap<string, TableTick>): ReadonlySet<string> {
	if (granted.length === 0) return NONE;
	const all = new Set<string>();
	const next = granted.map((tick) => tick.name);
	for (let name = next.pop(); name !== undefined; name = next.pop()) {
		if (all.has(name)) continue;
		all.add(name);
		for (const given of byName.get(name)!.gives) if (byName.has(given)) next.push(given);
	}
	return all;
}
