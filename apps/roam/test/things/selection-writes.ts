// The writes that give or take a thing in a person's Selection, and those that order its rows, made at random from what is
// live (`Writer`), and what the lists held meanwhile are compared with: a World made afresh over the same caches
// (`afresh`), and what the reference model reads (`everythingIn`, `kindsNow`). For the oracle, inside every commit
// (`selection-oracle.test.ts`), and the stress run, over a real server's clients (`selection-stress.test.ts`).

import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type KindName,
	NO_TIME,
	type PersonId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { Caches } from "../../src/things/caches.ts";
import type { PolicyNow } from "../../src/things/policy.ts";
import { WorkspaceContractKind } from "../../src/things/workspace.ts";
import { World as Engine, type WorldSources } from "../../src/things/world.ts";
import { Borrower, Starred } from "../plugins/shelf/contract.ts";
import { BY, type Op, type PartyRef, type Writes } from "./random-writes.ts";
import { type Everything, type KindTicks, kindTicksOf } from "./reference.ts";

/** Where a role row goes: a place, or a thing (seen from a place). */
type At = Extract<Op, { readonly op: "role" }>["at"];

/** A write: `random-writes.ts`'s, or one of the rest that decides or orders what a Selection holds. */
export type Write =
	| Op
	| { readonly op: "borrower"; readonly at: At; readonly party: PartyRef; readonly on: boolean }
	| { readonly op: "given"; readonly by: number; readonly party: PartyRef }
	| { readonly op: "nameless"; readonly what: "thing" | "workspace"; readonly i: number }
	| { readonly op: "elevate"; readonly at: number; readonly party: PartyRef; readonly on: boolean }
	| { readonly op: "owner"; readonly person: number; readonly on: boolean }
	| { readonly op: "removeGroup"; readonly group: number }
	| { readonly op: "removePerson"; readonly person: number }
	| { readonly op: "facts"; readonly thing: number; readonly touchedAt: number }
	| { readonly op: "star"; readonly person: number; readonly thing: number; readonly on: boolean }
	| { readonly op: "kinds"; readonly how: ShelfAs }
	| { readonly op: "policy"; readonly holds: boolean };

/** How the shelf plugin is loaded again: a page's rung raised, its thing kinds gone, or as it was. */
export type ShelfAs = "raised" | "removed" | "as before";

/** What a write outside the store does: the shelf plugin loaded again, device policy holding its policed kind back. */
export type Outside = { kinds(how: ShelfAs): Promise<void>; policy(holds: boolean): Promise<void> };

/** A name of an accent alone: folded, as names are ordered, nothing is left of it. */
const NAMELESS = "\u0301";

/** Runs `write` on `writes`; a refusal of the store's is an answer. */
export async function run(writes: Writes, write: Write, outside: Outside): Promise<void> {
	const { store, made } = writes;
	const { c } = writes.engine;
	const answered = async (writing: Promise<unknown>) => {
		try {
			await writing;
		} catch (error) {
			if (!isChordError(error) || (error.code !== "invalid" && error.code !== "forbidden")) throw error;
		}
	};
	/** Where the thing made as `i` lives now. */
	const placeOf = (i: number) => {
		const thing = made.things[i];
		return thing === undefined ? undefined : c.places.get({ thing });
	};
	switch (write.op) {
		case "borrower": {
			const party = writes.party(write.party);
			const placed = "thing" in write.at ? placeOf(write.at.thing) : undefined;
			const workspace = "workspace" in write.at ? made.workspaces[write.at.workspace] : placed?.workspace;
			if (party === undefined || workspace === undefined) return;
			const target = { workspace, ...(placed === undefined ? {} : { thing: placed.thing }) };
			const extras = write.on ? [Borrower.name] : [];
			return answered(store.setRole({ ...target, party, role: "viewer", extras, source: BY, by: BY }, context));
		}
		case "given": {
			// A role at a thing's place, the thing its source: it goes with the thing.
			const [party, placed] = [writes.party(write.party), placeOf(write.by)];
			if (party === undefined || placed === undefined) return;
			const { workspace, thing } = placed;
			const source = { kind: "thing", thing } as const;
			return answered(store.setRole({ workspace, party, role: "viewer", source, by: source }, context));
		}
		case "nameless": {
			const [thing, workspace] = [made.things[write.i], made.workspaces[write.i]];
			if (write.what === "workspace")
				return workspace === undefined || write.i === 0
					? undefined
					: answered(store.renameWorkspace({ workspace, name: NAMELESS }, context));
			return thing === undefined ? undefined : answered(store.rename({ thing, name: NAMELESS }, context));
		}
		case "elevate": {
			const [party, workspace] = [writes.party(write.party), made.workspaces[write.at]];
			if (party === undefined || workspace === undefined) return;
			return answered(
				write.on
					? store.elevate({ workspace, party, until: NO_TIME, by: BY }, context)
					: store.takeBack({ workspace, party }, context),
			);
		}
		case "owner": {
			const person = made.persons[write.person];
			if (person !== undefined) await answered(store.setOwner({ person, owner: write.on }, context));
			return;
		}
		case "removeGroup": {
			const group = made.groups[write.group];
			if (group !== undefined) await answered(store.removeGroup({ workspace: made.workspaces[0]!, group }, context));
			return;
		}
		case "removePerson": {
			const person = made.persons[write.person];
			if (person !== undefined) await answered(store.removePerson({ person }, context));
			return;
		}
		case "facts": {
			const placed = placeOf(write.thing);
			if (placed === undefined) return;
			const facts = { row: placed.thing, kind: placed.kind, touchedAt: ids.epochMs(write.touchedAt) };
			return answered(store.setFacts(facts, context));
		}
		case "star": {
			const [person, placed] = [made.persons[write.person], placeOf(write.thing)];
			if (person === undefined || placed === undefined) return;
			const { workspace, thing } = placed;
			return answered(
				store.setMark({ person, workspace, row: thing, mark: Starred.name, value: write.on }, context),
			);
		}
		case "kinds":
			return outside.kinds(write.how);
		case "policy":
			return outside.policy(write.holds);
		default:
			return writes.run(write);
	}
}

/**
 * What a `Writer` makes and how much: how many places, people, groups and things its setup makes (twice as many of each
 * are the most there are at once), how many thing kinds and which leaf workspace kinds there are, and how many of the
 * first persons stay (the machine's owner, and those whose lists a test keeps).
 */
export type Sizes = {
	readonly workspaces: number;
	readonly persons: number;
	readonly groups: number;
	readonly things: number;
	readonly thingKinds: number;
	readonly leaves: readonly KindName[];
	readonly staying: number;
};

/** What is live, each by its index in what was made. */
type Live = Readonly<
	Record<"workspaces" | "containers" | "leaves" | "things" | "persons" | "groups", readonly number[]>
>;

/** How many writes `Writer.setup` answers for `sizes`: the last ones role rows, two a person. */
export function setupsOf({ workspaces, persons, groups, things }: Sizes): number {
	return workspaces + persons + 3 * groups + things + 2 * persons;
}

/** Makes the next write from what is live now, by `random`: nearly every one changes something. */
export class Writer {
	readonly #random: () => number;
	readonly #writes: Writes;
	readonly #sizes: Sizes;
	/** The workspaces it archived and hasn't restored, each once. */
	readonly #archived: number[] = [];
	/** The things that gave a role at their place: removed, they take it with them. */
	readonly #givers = new Set<number>();

	constructor(random: () => number, writes: Writes, sizes: Sizes) {
		this.#random = random;
		this.#writes = writes;
		this.#sizes = sizes;
	}

	#below(n: number): number {
		return Math.floor(this.#random() * n);
	}

	#chance(p: number): boolean {
		return this.#random() < p;
	}

	#pick<T>(list: readonly T[]): T {
		return list[this.#below(list.length)]!;
	}

	#live(): Live {
		const { made, engine } = this.#writes;
		const { c } = engine;
		const indexes = <T>(list: readonly T[], live: (one: T) => boolean) =>
			list.flatMap((one, i) => (live(one) ? [i] : []));
		const kindOf = (workspace: WorkspaceId) => c.workspaces.get({ workspace })?.kind;
		const workspaces = indexes(made.workspaces, (id) => kindOf(id) !== undefined);
		const leaves = workspaces.filter((i) => this.#sizes.leaves.includes(kindOf(made.workspaces[i]!)!));
		return {
			workspaces,
			leaves,
			containers: workspaces.filter((i) => !leaves.includes(i)),
			things: indexes(made.things, (thing) => c.places.get({ thing }) !== undefined),
			persons: indexes(made.persons, (person) => c.persons.get({ person }) !== undefined),
			groups: indexes(made.groups, (group) => c.groups.get({ group }) !== undefined),
		};
	}

	/** Write `i` of the setup (`setupsOf`): the places, people, groups with members, things and role rows to start with. */
	setup(i: number): Write {
		const live = this.#live();
		const { workspaces, persons, groups, things } = this.#sizes;
		let at = i;
		if (at < workspaces)
			return { op: "workspace", parent: this.#pick(live.containers), kind: this.#below(3), by: null };
		at -= workspaces;
		if (at < persons) return { op: "person" };
		at -= persons;
		if (at < 3 * groups)
			return at % 3 === 0
				? { op: "group", managedBy: null }
				: { op: "join", group: live.groups.at(-1)!, person: this.#pick(live.persons) };
		at -= 3 * groups;
		return at < things ? this.#thing(live) : this.#role(live);
	}

	/** The next random write; `outside`: a reload of the kinds' plugin or a policy change among them now and then. */
	next(outside: boolean): Write {
		const live = this.#live();
		const { workspaces, containers, leaves, things, persons, groups } = live;
		const most = this.#sizes;
		// Pi is the first made: never moved, archived or removed.
		const below = workspaces.filter((i) => i !== 0);
		const leaving = persons.filter((i) => i >= most.staying);
		const givers = things.filter((i) => this.#givers.has(i));
		if (givers.length > 0 && this.#chance(0.06)) return { op: "removeThing", thing: this.#pick(givers) };
		const roll = this.#random() * 100;
		if (roll < 24) return this.#role(live);
		if (roll < 28)
			return { op: "borrower", at: this.#at(live, 0.5), party: this.#party(live), on: this.#chance(0.7) };
		if (roll < 33)
			return { op: "elevate", at: this.#pick(workspaces), party: this.#party(live), on: this.#chance(0.5) };
		if (roll < 37) return { op: "owner", person: this.#pick(persons), on: this.#chance(0.4) };
		if (roll < 44) return { op: "private", at: this.#pick(workspaces), on: this.#chance(0.5) };
		if (roll < (things.length < most.things ? 52 : 50) && things.length < 2 * most.things) return this.#thing(live);
		if (roll < 52 && things.length > 0) return { op: "removeThing", thing: this.#leaving(live) };
		if (roll < 59 && things.length > 0)
			return { op: "moveThing", thing: this.#leaving(live), to: this.#pick(workspaces) };
		if (roll < 63 && workspaces.length < 2 * most.workspaces)
			return { op: "workspace", parent: this.#pick(containers), kind: this.#below(3), by: null };
		if (roll < 68 && below.length > 0)
			return { op: "moveWorkspace", workspace: this.#pick(below), to: this.#pick(containers) };
		// Few stay archived at once, however large what each takes with it is.
		const archived = this.#archived.length;
		if (roll < 74 && archived > 0 && (below.length === 0 || this.#chance(archived / (archived + 2))))
			return { op: "archive", workspace: this.#archived.splice(this.#below(archived), 1)[0]!, archived: false };
		if (roll < 74 && below.length > 0) {
			// One with places below it as often as any: its restore puts back places nested in each other.
			const nesting = below.filter(
				(i) => this.#writes.engine.c.workspaces.index("children").get(this.#writes.made.workspaces[i]!).size > 0,
			);
			const workspace = this.#pick(nesting.length > 0 && this.#chance(0.5) ? nesting : below);
			this.#archived.push(workspace);
			return { op: "archive", workspace, archived: true };
		}
		// A leaf mostly, a place with all below it now and then, and none while there are few.
		if (roll < 74.6 && workspaces.length >= most.workspaces)
			return {
				op: "removeWorkspace",
				workspace: this.#pick(leaves.length > 0 && this.#chance(0.8) ? leaves : below),
			};
		if (roll < 75.5 && things.length > 0)
			return { op: "switch", at: this.#pick(workspaces), thing: this.#pick(things), shown: this.#chance(0.4) };
		if (roll < 76) return { op: "quiet", at: this.#pick(workspaces), shows: this.#chance(0.5) };
		if (roll < 83 && groups.length > 0) {
			const op = this.#chance(0.6) ? "join" : "leave";
			return { op, group: this.#pick(groups), person: this.#pick(persons) };
		}
		if (roll < 84 && groups.length < 2 * most.groups) return { op: "group", managedBy: this.#pick(workspaces) };
		if (roll < 84.6 && groups.length > 0) return { op: "removeGroup", group: this.#pick(groups) };
		if (roll < 85.4 && persons.length < 2 * most.persons) return { op: "person" };
		if (roll < 85.8 && leaving.length > 0) return { op: "removePerson", person: this.#pick(leaving) };
		if (roll < 91) {
			const op = this.#chance(0.25) ? "nameless" : "rename";
			return this.#chance(0.5) || things.length === 0
				? { op, what: "workspace", i: this.#pick(workspaces) }
				: { op, what: "thing", i: this.#pick(things) };
		}
		if (roll < 95 && things.length > 0)
			return { op: "facts", thing: this.#pick(things), touchedAt: this.#below(1000) };
		if ((roll < 98 || !outside) && things.length > 0)
			return { op: "star", person: this.#pick(persons), thing: this.#pick(things), on: this.#chance(0.7) };
		if (roll < 99.3 || !outside)
			return { op: "kinds", how: this.#pick(["raised", "removed", "as before", "as before"] as const) };
		return { op: "policy", holds: this.#chance(0.5) };
	}

	#thing(live: Live): Write {
		// A person's own things have their Admin row on them.
		const by: PartyRef | null = this.#chance(0.3) ? { kind: "person", i: this.#pick(live.persons) } : null;
		return { op: "thing", at: this.#pick(live.workspaces), kind: this.#below(this.#sizes.thingKinds), by };
	}

	/** Where thing `i` lives now, by its index. */
	#placeOf(i: number): number {
		const { made, engine } = this.#writes;
		return made.workspaces.indexOf(engine.c.places.get({ thing: made.things[i]! })!.workspace);
	}

	/** A live thing to take out of its place: with probability `alone` the only thing there, if there is one. */
	#leaving({ things }: Live, alone = 0.5): number {
		const { made, engine } = this.#writes;
		const only = things.filter(
			(i) => engine.c.places.index("here").get(made.workspaces[this.#placeOf(i)]!).size === 1,
		);
		return this.#pick(only.length > 0 && this.#chance(alone) ? only : things);
	}

	/**
	 * A role for a party at a place or, nearly as often, on a thing; now and then one a thing gives at its place, or one
	 * the agents of the session a thing lives in have on it (handed on by a move, their session goes Private).
	 */
	#role(live: Live): Write {
		if (live.things.length > 0 && this.#chance(0.12)) {
			const by = this.#leaving(live, 0.8);
			this.#givers.add(by);
			// One of the first persons (a test's lists are theirs) the place is hidden from: it alone lets them in.
			const { made, engine } = this.#writes;
			const at = made.workspaces[this.#placeOf(by)]!;
			const out = live.persons.filter(
				(i) =>
					i < this.#sizes.persons &&
					!engine.rules.presentAt(at, engine.rules.who({ kind: "person", person: made.persons[i]! })),
			);
			return { op: "given", by, party: out.length > 0 ? { kind: "person", i: this.#pick(out) } : this.#party(live) };
		}
		if (live.things.length > 0 && this.#chance(0.08)) {
			const thing = this.#pick(live.things);
			const from = this.#placeOf(thing);
			if (live.leaves.includes(from))
				return { op: "role", at: { thing, from }, party: { kind: "agent", i: from }, role: "viewer" };
		}
		const role = this.#pick([
			"none",
			"viewer",
			"viewer",
			"participant",
			"editor",
			"admin",
			"unset",
			"unset",
		] as const);
		return { op: "role", at: this.#at(live, 0.45), party: this.#party(live), role };
	}

	#party(live: Live): PartyRef {
		const roll = this.#random();
		if (roll < 0.65 || live.groups.length === 0) return { kind: "person", i: this.#pick(live.persons) };
		if (roll < 0.92 || live.leaves.length === 0) return { kind: "group", i: this.#pick(live.groups) };
		return { kind: "agent", i: this.#pick(live.leaves) };
	}

	/** A place, or with probability `onThing` a thing seen from its own place. */
	#at(live: Live, onThing: number): At {
		if (live.things.length === 0 || !this.#chance(onThing)) return { workspace: this.#pick(live.workspaces) };
		const thing = this.#pick(live.things);
		return { thing, from: this.#placeOf(thing) };
	}
}

/**
 * Thing kinds `things` as registered now, as the reference reads them (each kind's declared reach): `ticks`, and which of
 * them a Selection may show (`free`: registered, and not held back by device policy, which here restricts by `make`).
 */
export function kindsNow(
	engine: Engine,
	things: readonly KindName[],
	policy: PolicyNow,
): { readonly ticks: KindTicks; readonly free: readonly KindName[] } {
	const { info, facts } = engine.listReads().kinds();
	const registered = things.flatMap((name) => {
		const known = info(name);
		return known === undefined ? [] : [{ name, info: known }];
	});
	// Nobody may make one: every one there is is held back.
	const free = registered.filter(({ name }) => policy.compiled.of(facts(name)!)?.make.rule !== "none");
	return { ticks: kindTicksOf([WorkspaceContractKind, ...registered]), free: free.map(({ name }) => name) };
}

/** The live rows of the tables the reference reads, taken from caches `c` as they are: the file's at their commit. */
export function everythingIn(c: Caches): Everything {
	return {
		workspaces: [...c.workspaces.rows()].map(({ workspace, ...line }) => ({ ...line, id: workspace })),
		things: [...c.things.rows()],
		places: [...c.places.rows()],
		roles: [...c.roles.rows()].map(({ at, partyKey: party, role, extras }) => ({ at, party, role, extras })),
		elevations: [...c.elevations.rows()].map(({ at, partyKey: party }) => ({ at, party })),
		// A Selection shows a thing where it lives: no hide decides it, and no link.
		switches: [],
		invites: [],
		memberships: [...c.groupMembers.rows()],
		persons: [...c.persons.rows()].map(({ person, name, owner }) => ({ id: person, name, owner: owner === 1 })),
		groups: [...c.groups.rows()].map(({ group, name }) => ({ id: group, name })),
	};
}

/** A World made afresh over `engine`'s caches: the kinds, marks and policy as they are now, nothing memoized. */
export function afresh(engine: Engine, marks: WorldSources["marks"], policy: () => PolicyNow): Engine {
	return new Engine(
		engine.c,
		{
			kinds: () => engine.listReads().kinds(),
			policy,
			catalog: () => engine.rules.catalog(),
			marks,
			// No kind here has a summary.
			summaries: { of: () => undefined, summaryOf: () => null },
			selections: () => new Map(),
			verifiedGroupSource: () => false,
			archived: async () => [],
			clock: { now: () => ids.epochMs(Date.now()), setTimer: () => () => {} },
			machineOwner: () => "" as PersonId,
		},
		context,
	);
}
