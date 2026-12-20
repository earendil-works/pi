// A kind's rung table (target §3, §11): per rung and audience the ticks it has, the ticks each plugin role adds, and the
// `here` ticks a rung has where the thing is opened through a place below its own (read by the role at that place,
// uncapped). Computed once per kind, then looked up per admission. The one place a tick's `atLeast`, `for` and `here`
// are read as rungs, so the declaration policy over rungs is checked here too. Data only, on every host.

import type { TickFor } from "./contract.ts";
import { covers } from "./declaration.ts";
import { type Reach, RUNGS, type Rung, reaches, samePartyReach } from "./rungs.ts";

/** Whose rung a table answers for: a person's or a session's agents'. */
export type Audience = "people" | "agents";

/**
 * A tick as the table is built from: its name, whom it is for, its reach, whether it is read at the place it is opened
 * through (`here`) and what it gives (ticks among members).
 */
export type TableTick = {
	readonly name: string;
	readonly for: TickFor;
	readonly atLeast: Reach;
	readonly here: boolean;
	readonly gives: readonly string[];
};

/** A kind's rung table (see the file's head). */
export type RungTable = {
	/** Per audience and rung, the ticks it has. */
	readonly rungs: Readonly<Record<Audience, Readonly<Record<Rung, ReadonlySet<string>>>>>;
	/** Per audience and plugin role, the ticks it adds. */
	readonly roles: Readonly<Record<Audience, ReadonlyMap<string, ReadonlySet<string>>>>;
	/**
	 * Per audience and rung, the `here` ticks it has, with the ticks they give: what a role at a place below the thing's
	 * own gives there beside the capped role's ticks (`ticksThrough`, `rules.ts`).
	 */
	readonly here: Readonly<Record<Audience, Readonly<Record<Rung, ReadonlySet<string>>>>>;
};

/** The ticks a rung's table holds for no tick: a shared empty set. */
const NONE: ReadonlySet<string> = new Set();

/**
 * The rung table of kind or interface `what` with `ticks`. Throws when a tick gives one at a higher rung (a rung's
 * ticks are closed; only rung entries are compared: a plugin role only adds, its ticks bringing what they give), and
 * when a `here` tick gives a member or is reached through a plugin role (`checkHere`).
 */
export function rungTableOf(ticks: readonly TableTick[], what: string): RungTable {
	const byName = new Map(ticks.map((tick) => [tick.name, tick]));
	checkParties(ticks, what);
	checkClosed(ticks, byName, "people", what);
	checkClosed(ticks, byName, "agents", what);
	checkHere(ticks, byName, what);
	const here = ticks.filter((tick) => tick.here);
	return {
		rungs: { people: rungsFor(ticks, byName, "people"), agents: rungsFor(ticks, byName, "agents") },
		roles: { people: rolesFor(ticks, byName, "people"), agents: rolesFor(ticks, byName, "agents") },
		here: { people: rungsFor(here, byName, "people"), agents: rungsFor(here, byName, "agents") },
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

/**
 * Refuses a `here` tick reached through a plugin role, or giving a member of its kind (declaration policy, `what`'s).
 * It is read by the rung of the role at a place below the thing's own, which carries no plugin role there (those are
 * the thing's own side's), so a here tick naming a plugin role, or given (directly or through other ticks) by a tick
 * naming one, would reach that role's holders by another way than the place's rung. And that rung may be above the
 * role where the thing lives, so a here tick may only let in and give other ticks, never a member (directly or through
 * the ticks it gives) that changes the thing for everyone (a method) or shows what those let in where it lives don't
 * see. A tick `byName` doesn't hold is a member (a recorded kind's ticks give ticks only: nothing to refuse there).
 */
function checkHere(ticks: readonly TableTick[], byName: ReadonlyMap<string, TableTick>, what: string): void {
	for (const { name, here, atLeast } of ticks) {
		const role = atLeast.people.roles[0] ?? atLeast.agents.roles[0];
		if (here) {
			if (role !== undefined) {
				throw new Error(`${what}.ticks.${name}: a here tick names no plugin role (it names "${role}"): only rungs`);
			}
			for (const { given, by } of givenFrom(name, byName)) {
				if (byName.has(given)) continue;
				throw new Error(
					`${what}.ticks.${name}: a here tick gives no members of its kind, only other ticks; it gives "${given}"${through(name, by)}`,
				);
			}
		} else if (role !== undefined) {
			for (const { given, by } of givenFrom(name, byName)) {
				if (byName.get(given)?.here !== true) continue;
				throw new Error(
					`${what}.ticks.${name}: names the plugin role "${role}" and gives the here tick "${given}"${through(name, by)}: a here tick is reached by rungs only`,
				);
			}
		}
	}
}

/** Each member and tick `name` gives, directly or through the ticks it gives, with the tick giving it (`by`). */
function* givenFrom(
	name: string,
	byName: ReadonlyMap<string, TableTick>,
): Generator<{ readonly given: string; readonly by: string }> {
	const seen = new Set<string>();
	const next = [name];
	for (let tick = next.pop(); tick !== undefined; tick = next.pop()) {
		if (seen.has(tick)) continue;
		seen.add(tick);
		for (const given of byName.get(tick)!.gives) {
			yield { given, by: tick };
			if (byName.has(given)) next.push(given);
		}
	}
}

/** How a refusal names the tick through which `name` gives what it refuses: none when `name` gives it itself. */
function through(name: string, by: string): string {
	return by === name ? "" : ` through "${by}"`;
}

/**
 * Refuses a tick for one party kind (`for` `people` or `agents`) whose `atLeast` differs per party kind: the other
 * party kind's half would never be read (declaration policy, `what`'s).
 */
function checkParties(ticks: readonly TableTick[], what: string): void {
	for (const { name, for: audience, atLeast } of ticks) {
		if (audience !== "all" && !samePartyReach(atLeast.people, atLeast.agents)) {
			throw new Error(`${what}.ticks.${name}: for ${audience} only, so its atLeast is one for both`);
		}
	}
}

/**
 * Refuses a tick of `ticks` for `audience` that gives one whose lowest rung for `audience` is above its own
 * (declaration policy, `what`'s): a rung's ticks are closed for each party kind.
 */
function checkClosed(
	ticks: readonly TableTick[],
	byName: ReadonlyMap<string, TableTick>,
	audience: Audience,
	what: string,
): void {
	for (const { name, for: own, atLeast, gives } of ticks) {
		if (!covers(own, audience)) continue;
		const rung = atLeast[audience].rung;
		for (const given of gives) {
			const needs = byName.get(given)?.atLeast[audience].rung;
			if (needs !== undefined && !reaches(rung, needs)) {
				throw new Error(
					`${what}.ticks.${name}: at ${rung} for ${audience}, gives "${given}", which is at ${needs}: a rung's ticks are closed`,
				);
			}
		}
	}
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
			own.filter((tick) => reaches(rung, tick.atLeast[audience].rung)),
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
	for (const role of new Set(own.flatMap((tick) => tick.atLeast[audience].roles))) {
		roles.set(
			role,
			closure(
				own.filter((tick) => tick.atLeast[audience].roles.includes(role)),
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
