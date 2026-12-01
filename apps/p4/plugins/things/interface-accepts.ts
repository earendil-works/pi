// The older versions a kind serves, with their mappings (target §7): one Chord `accepts` table, built once per load
// by `thingServer`. For each older version of a kind implementing an interface, the interface's members changed since
// map through the interface's own down-mappings, composed step by step from the current interface version to the one
// that kind version implemented; the kind supplies exactly the rest: its own members changed since (Chord requires
// them), and what the interface's steps can't compose (a removed method only each kind serves, a member removed and
// added again since). A version is served when its table is complete: the kind gave it (Chord checks it whole), or
// the interface's mappings cover everything it needs. Kind-only intermediate versions included: an old version maps
// directly to the current one. Pure: no host, no registry.

import { type Context, memberNames } from "@earendil-works/p4/v1";
import {
	historyOf,
	type InterfaceData,
	type MethodMapping,
	type StepChanges,
	type StepMappings,
	type StepNeeds,
	stepNeeds,
	type ThingInterface,
} from "./interface.ts";
import type { KindInfo, KindVersion } from "./kind.ts";

/** A kind's own mappings for its older versions, by version: Chord's `accepts` shape (state, methods, events). */
export type OwnAccepts = { readonly [version: number]: StepMappings };

/** A version's mappings as Chord takes them (`accepts[version]`). */
type VersionMappings = {
	readonly state?: Record<string, unknown>;
	readonly methods?: Record<string, unknown>;
	readonly events?: Record<string, unknown>;
};

/**
 * What a kind serves: Chord's `accepts` table of its older versions, and the versions that bind (the current one and
 * each older one without a refusal: Chord refuses a version with any `"refuse"` to every consumer).
 */
export type KindAccepts = {
	readonly accepts: Readonly<Record<number, VersionMappings>>;
	readonly bindable: readonly KindVersion[];
};

/**
 * The older versions kind `info` serves with `own`, its own mappings: for a kind implementing an interface, each
 * older version's interface part composed and the kind's merged in (exactly the remainder: an override of what the
 * interface maps, or a gap it leaves, is refused naming the member); for one implementing none, `own` as given (Chord
 * checks it at the load).
 */
export function kindAccepts(info: KindInfo, own: OwnAccepts = {}): KindAccepts {
	const current = info.versions.at(-1)!;
	const accepts: Record<number, VersionMappings> = {};
	const face = info.interface;
	for (const [index, version] of info.versions.slice(0, -1).entries()) {
		const at = version.contract.version;
		const mine = Object.hasOwn(own, at) ? own[at] : undefined;
		if (face === undefined || version.implements === undefined) {
			if (mine !== undefined) accepts[at] = mine;
			continue;
		}
		const table = versionTable(info, index, face, mine);
		if (table !== undefined) accepts[at] = table;
	}
	for (const key of Object.keys(own)) {
		if (!info.versions.slice(0, -1).some(({ contract }) => String(contract.version) === key)) {
			throw new Error(`${info.name} accepts[${key}]: not an older version`);
		}
	}
	const bindable = [
		...info.versions.filter(
			({ contract }) => Object.hasOwn(accepts, contract.version) && !refuses(accepts[contract.version]!),
		),
		current,
	];
	return { accepts, bindable };
}

/**
 * Older version `index` of kind `info` (implementing `face` now) as Chord takes it: the interface's part composed from
 * the current interface version down to the one it implemented, the kind's `mine` merged in; `undefined` (not served)
 * when the kind gave none and something is left for it.
 */
function versionTable(
	info: KindInfo,
	index: number,
	face: ThingInterface,
	mine: StepMappings | undefined,
): VersionMappings | undefined {
	const version = info.versions[index]!;
	const path = `${info.name} accepts[${version.contract.version}]`;
	const composed = composeInterface(face, version.implements!.version);
	const kindOnly = kindNeeds(info, index, composed.members);
	if (mine === undefined) return kindOnly.size === 0 && composed.left.size === 0 ? composed.table : undefined;
	for (const [section, members] of Object.entries(mine) as [keyof StepMappings, Record<string, unknown>][]) {
		for (const member of Object.keys(members ?? {})) {
			if (composed.table[section] !== undefined && Object.hasOwn(composed.table[section], member)) {
				throw new Error(`${path}.${section}.${member}: its interface maps it; the kind maps only the rest`);
			}
		}
	}
	for (const member of composed.left) {
		const { section, name } = member;
		if (mine[section] === undefined || !Object.hasOwn(mine[section], name)) {
			throw new Error(`${path}.${section}.${name}: missing mapping (its interface leaves it to each kind)`);
		}
	}
	return {
		state: { ...composed.table.state, ...mine.state },
		methods: { ...composed.table.methods, ...mine.methods },
		events: { ...composed.table.events, ...mine.events },
	};
}

/** Whether a version's mappings refuse anything (then Chord refuses the version to every consumer). */
function refuses(table: VersionMappings): boolean {
	return [table.state, table.methods, table.events].some(
		(section) => section !== undefined && Object.values(section).includes("refuse"),
	);
}

/** A member the interface's steps leave to each kind: its section and name. */
type Left = { readonly section: keyof StepMappings; readonly name: string };

/**
 * The interface part of an older kind version implementing `face`'s version `from`: the mappings composed for every
 * interface member that needs one (`table`), the ones only each kind can map (`left`), and every interface member
 * name at either end (`members`: the kind's needs for them are the interface's).
 */
function composeInterface(
	face: ThingInterface,
	from: number,
): {
	readonly table: {
		state: Record<string, unknown>;
		methods: Record<string, unknown>;
		events: Record<string, unknown>;
	};
	readonly left: ReadonlySet<Left>;
	readonly members: ReadonlySet<string>;
} {
	const chain = new Chain(face, from);
	const needs = stepNeeds(chain.dataAt(from), face.data, chain.changes());
	const table = {
		state: {} as Record<string, unknown>,
		methods: {} as Record<string, unknown>,
		events: {} as Record<string, unknown>,
	};
	const left = new Set<Left>();
	for (const [member, need] of needs.state) {
		const mapping = need === "changed" ? chain.stateDown(member, face.version, from) : chain.removedState(member);
		if (mapping === undefined) left.add({ section: "state", name: member });
		else table.state[member] = mapping;
	}
	for (const [member] of needs.methods) {
		const mapping = chain.method(member);
		if (mapping === undefined) left.add({ section: "methods", name: member });
		else table.methods[member] = mapping;
	}
	for (const member of needs.events) {
		const mapping = chain.eventDown(member);
		if (mapping === undefined) left.add({ section: "events", name: member });
		else table.events[member] = mapping;
	}
	const members = new Set([...memberSet(chain.dataAt(from)), ...memberSet(face.data)]);
	return { table, left, members };
}

/** The member names of interface data `data`. */
function memberSet(data: InterfaceData): string[] {
	return [...Object.keys(data.state), ...Object.keys(data.methods), ...Object.keys(data.events)];
}

/** A value mapping, current to old (or old to current, for a method's arguments). */
type Map1 = (value: never) => unknown;

/**
 * An interface's steps from version `from` up to its current one: each step's data, changes and mappings, and how a
 * member's mappings compose across them.
 */
class Chain {
	readonly #from: number;
	readonly #byVersion: ReadonlyMap<number, ThingInterface>;
	readonly #to: number;

	constructor(face: ThingInterface, from: number) {
		this.#from = from;
		this.#to = face.version;
		this.#byVersion = new Map(historyOf(face).map((version) => [version.version, version]));
	}

	/** The interface data at `version`. */
	dataAt(version: number): InterfaceData {
		return this.#byVersion.get(version)!.data;
	}

	/** Every change of the steps after `from`: what a kind version implementing `from` needs mapped. */
	changes(): StepChanges {
		const all = new Set<string>();
		for (let version = this.#from + 1; version <= this.#to; version++) {
			for (const change of this.#step(version).changes) all.add(change);
		}
		return all;
	}

	/**
	 * State member `member`'s value at `top` mapped down to `bottom`: each step's mapping where it changed, the
	 * identity elsewhere; `undefined` when it is missing at `top` or on the way (removed and added again: only each
	 * kind maps it).
	 */
	stateDown(member: string, top: number, bottom: number): Map1 | undefined {
		if (!Object.hasOwn(this.dataAt(top).state, member)) return undefined;
		const maps: Map1[] = [];
		for (let version = top; version > bottom; version--) {
			if (!Object.hasOwn(this.dataAt(version - 1).state, member)) return undefined;
			if (this.#step(version).changes.has(`${member}:state`)) {
				// A changed member's step mapping is a function (checked at the interface's declaration).
				maps.push(this.#step(version).mappings.state![member] as Map1);
			}
		}
		return compose(maps);
	}

	/**
	 * Removed state member `member` mapped from the whole current state: the step that removed it for good maps the
	 * state at its version (each of that version's members mapped down from the current state), then its value is
	 * mapped down to `from`; `"refuse"` where that step refuses; `undefined` where something on the way only each kind
	 * maps.
	 */
	removedState(member: string): ((state: Record<string, unknown>) => unknown) | "refuse" | undefined {
		let removedAt = this.#to;
		while (!Object.hasOwn(this.dataAt(removedAt - 1).state, member)) removedAt--;
		const removal = this.#step(removedAt).mappings.state?.[member];
		if (removal === "refuse") return "refuse";
		const down = this.stateDown(member, removedAt - 1, this.#from);
		const members = Object.keys(this.dataAt(removedAt).state).map(
			(name) => [name, this.stateDown(name, this.#to, removedAt)] as const,
		);
		if (removal === undefined || down === undefined || members.some(([, map]) => map === undefined)) return undefined;
		return (state) => {
			const then: Record<string, unknown> = {};
			// A given member the caller isn't granted is absent from the state: absent at that version too.
			for (const [name, map] of members) if (Object.hasOwn(state, name)) then[name] = map!(state[name] as never);
			return down((removal as Map1)(then as never) as never);
		};
	}

	/**
	 * Method `member`'s mapping for a caller of `from`: its arguments mapped up (in the steps' order) and its result
	 * down (in the reverse order) step by step,
	 * until a step that serves the older version by its own replacement (`call`, then wrapped in the mappings below
	 * it) or refuses it; `undefined` where a step leaves it to each kind (a removed method without a mapping).
	 */
	method(member: string): MethodMapping | undefined {
		const args: Map1[] = [];
		const results: Map1[] = [];
		for (let version = this.#from + 1; version <= this.#to; version++) {
			const step = this.#step(version);
			const removed = !Object.hasOwn(this.dataAt(version).methods, member);
			const changedArgs = step.changes.has(`${member}:args`);
			const changedResult = step.changes.has(`${member}:result`);
			if (!removed && !changedArgs && !changedResult) continue;
			const mapping = step.mappings.methods?.[member];
			if (mapping === undefined) return undefined;
			if (mapping === "refuse") return "refuse";
			if (mapping.call !== undefined) return wrapCall(mapping.call, compose(args), compose(results.toReversed()));
			if (changedArgs) args.push(mapping.args as Map1);
			if (changedResult) results.push(mapping.result as Map1);
		}
		return {
			...(args.length === 0 ? {} : { args: compose(args) }),
			...(results.length === 0 ? {} : { result: compose(results.toReversed()) }),
		};
	}

	/** Event member `member`'s value mapped down to `from` (see `stateDown`); `"refuse"` where a step refuses it. */
	eventDown(member: string): Map1 | "refuse" | undefined {
		const maps: Map1[] = [];
		for (let version = this.#to; version > this.#from; version--) {
			if (!Object.hasOwn(this.dataAt(version - 1).events, member)) return undefined;
			if (!this.#step(version).changes.has(`${member}:event`)) continue;
			const mapping = this.#step(version).mappings.events![member]!;
			if (mapping === "refuse") return "refuse";
			maps.push(mapping as Map1);
		}
		return compose(maps);
	}

	/** The step to `version` (every version after the first has one). */
	#step(version: number) {
		return this.#byVersion.get(version)!.step!;
	}
}

/** `maps` applied in order (the first to the value given): one function. */
function compose(maps: readonly Map1[]): Map1 {
	if (maps.length === 1) return maps[0]!;
	return (value) => maps.reduce<unknown>((at, map) => map(at as never), value) as never;
}

/**
 * A step's replacement `call` serving an older caller: its arguments mapped up to that step's previous version
 * (`up`, applied in order from the caller's), the call, its result mapped down (`down`).
 */
function wrapCall(
	call: (args: never, context: never) => Promise<unknown>,
	up: Map1,
	down: Map1,
): { readonly call: (args: never, context: Context) => Promise<unknown> } {
	return { call: async (args, context) => down((await call(up(args) as never, context as never)) as never) };
}

/**
 * What older version `index` of kind `info` needs mapped of its own members (not the interface's `inherited`): its
 * members changed or removed since, by Chord's rule over the versions after it.
 */
function kindNeeds(info: KindInfo, index: number, inherited: ReadonlySet<string>): ReadonlySet<string> {
	const old = info.versions[index]!.contract;
	const now = info.versions.at(-1)!.contract;
	const changes = new Set(info.versions.slice(index + 1).flatMap(({ changes }) => [...changes]));
	const needs: StepNeeds = stepNeeds(dataOf(old), dataOf(now), changes);
	return new Set(
		[...needs.state.keys(), ...needs.methods.keys(), ...needs.events].filter((member) => !inherited.has(member)),
	);
}

/** A contract's member names as `stepNeeds` reads them (only the names count there). */
function dataOf(contract: KindVersion["contract"]): Pick<InterfaceData, "state" | "methods" | "events"> {
	const { state, methods, events } = memberNames(contract);
	const named = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, true]));
	// `stepNeeds` reads only which names a version has.
	return { state: named(state), methods: named(methods), events: named(events) } as never;
}
