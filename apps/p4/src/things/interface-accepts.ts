// The older versions a kind serves, with their mappings (target §7): one Chord `accepts` table, built once per load
// by `thingServer`. For each older version of a kind implementing an interface, the interface's members changed since
// map through the interface's own down-mappings, composed step by step from the current interface version to the one
// that kind version implemented; the kind supplies exactly the rest: its own members changed since (Chord requires
// them), and what the interface's steps can't compose (a removed method only each kind serves, a member removed and
// added again since). Who maps a name is decided per older version: the interface, where the name was an interface
// member at that version's interface version and is still one now or gone from the kind; the kind otherwise (a name
// its own then and the interface's now, or the interface's then and its own now). A version is served when its table
// is complete: the kind gave it (Chord checks it whole), or the interface's mappings cover everything it needs.
// Kind-only intermediate versions included: an old version maps directly to the current one. Pure: no host, no
// registry.

import { type Context, memberNames } from "@earendil-works/p4/v1";
import type { ServedBinding } from "./contract.server.ts";
import {
	historyOf,
	type InterfaceData,
	type MemberSections,
	type MethodMapping,
	type StepChanges,
	type StepMappings,
	type StepNeeds,
	stepNeeds,
	type ThingInterface,
} from "./interface.ts";
import type { KindInfo, KindVersion } from "./kind.ts";

/** A kind's own mappings for its older versions, by version: Chord's `accepts` shape (state, methods, events). */
export type OwnAccepts = { readonly [version: number]: StepMappings | undefined };

/** A version's mappings as Chord takes them (`accepts[version]`). */
export type VersionMappings = {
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
		if (face === undefined) {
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

/** The versions `bindable` (`kindAccepts`') as the server registers them for holders to select from: each its handle. */
export function servedOf(bindable: readonly KindVersion[]): readonly ServedBinding[] {
	return bindable.map(({ contract, implements: face }) => ({
		version: contract.version,
		fingerprint: contract.fingerprint,
		implements: face,
		contract,
	}));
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
	// A kind implementing an interface now implemented it on every version (it never adopts one: `Kind.evolve`).
	const composed = composeInterface(face, version.implements!.version, memberSet(sectionsOf(info.contract)));
	const kindOnly = kindNeeds(info, index, composed.owned);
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
	// Every section the kind wrote kept as written (an unknown one reaches Chord's check at the load, as a plain
	// kind's).
	return {
		...mine,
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
 * The interface part of an older kind version implementing `face`'s version `from` (the kind's current members are
 * `kindNow`): the names the interface maps for that version (`owned`: an interface member at `from`, and one now or
 * absent from the kind now), the mappings composed for each of them that needs one (`table`), and the ones only each
 * kind can map (`left`).
 */
function composeInterface(
	face: ThingInterface,
	from: number,
	kindNow: ReadonlySet<string>,
): {
	readonly table: {
		state: Record<string, unknown>;
		methods: Record<string, unknown>;
		events: Record<string, unknown>;
	};
	readonly left: ReadonlySet<Left>;
	readonly owned: ReadonlySet<string>;
} {
	const chain = new Chain(face, from);
	const ifaceNow = memberSet(face.data);
	const owned = new Set(
		[...memberSet(chain.dataAt(from))].filter((member) => ifaceNow.has(member) || !kindNow.has(member)),
	);
	const needs = stepNeeds(chain.dataAt(from), face.data, chain.changes());
	const table = {
		state: {} as Record<string, unknown>,
		methods: {} as Record<string, unknown>,
		events: {} as Record<string, unknown>,
	};
	const left = new Set<Left>();
	for (const [member, need] of needs.state) {
		if (!owned.has(member)) continue;
		const mapping = need === "changed" ? chain.stateDown(member, face.version, from) : chain.removedState(member);
		if (mapping === undefined) left.add({ section: "state", name: member });
		else table.state[member] = mapping;
	}
	for (const [member] of needs.methods) {
		if (!owned.has(member)) continue;
		const mapping = chain.method(member);
		if (mapping === undefined) left.add({ section: "methods", name: member });
		else table.methods[member] = mapping;
	}
	for (const member of needs.events) {
		if (!owned.has(member)) continue;
		const mapping = chain.eventDown(member);
		if (mapping === undefined) left.add({ section: "events", name: member });
		else table.events[member] = mapping;
	}
	return { table, left, owned };
}

/** The member names of `sections` (interface data, or a contract's names), one set. */
function memberSet(sections: MemberSections): ReadonlySet<string> {
	return new Set([...Object.keys(sections.state), ...Object.keys(sections.methods), ...Object.keys(sections.events)]);
}

/** A value mapping, current to old (or old to current, for a method's arguments). */
type Map1 = (value: never) => unknown;

/** A mapping from the whole current state (as a caller is granted it) to one member's older value. */
type WholeState = (state: Record<string, unknown>) => unknown;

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
	 * Removed state member `member`'s value at `from`, from the whole current state (as a caller is granted it, taken as
	 * the interface's: its members and `name`): the state mapped down step by step, each step once (a member at both
	 * versions through its step's mapping where the step changed it, one the step removed through its removal's mapping
	 * of that version's state, `name` carried); a current member the caller isn't granted stays absent. `"refuse"` where
	 * a step on the way refuses; `undefined` where one leaves it to each kind (a removal without a mapping).
	 */
	removedState(member: string): WholeState | "refuse" | undefined {
		// What each version's state must hold for the value at `from`: the member there; above a step that removed one
		// of them, that version's whole state (a removal's mapping reads it); else the same members.
		const needed = new Map<number, ReadonlySet<string>>([[this.#from, new Set([member])]]);
		for (let version = this.#from + 1; version <= this.#to; version++) {
			const below = needed.get(version - 1)!;
			const state = this.dataAt(version).state;
			const removes = [...below].some((name) => !Object.hasOwn(state, name));
			needed.set(version, removes ? new Set(Object.keys(state)) : below);
		}
		// Each step down from the current state: one transform per step, built once, run once per call.
		const steps: ((state: Record<string, unknown>) => Record<string, unknown>)[] = [];
		for (let version = this.#to; version > this.#from; version--) {
			const step = this.#step(version);
			const kept = this.dataAt(version).state;
			const members: [string, (state: Record<string, unknown>) => unknown, boolean][] = [];
			for (const name of needed.get(version - 1)!) {
				if (Object.hasOwn(kept, name)) {
					// A member at both versions: its step's mapping where the step changed it; absent stays absent.
					const map = step.changes.has(`${name}:state`) ? (step.mappings.state![name] as Map1) : undefined;
					members.push([name, (state) => (map === undefined ? state[name] : map(state[name] as never)), true]);
					continue;
				}
				const removal = step.mappings.state?.[name];
				if (removal === undefined || removal === "refuse") return removal;
				members.push([name, (state) => (removal as Map1)(state as never), false]);
			}
			steps.push((state) => {
				// `name` is on every version's state: carried down as it is.
				const then: Record<string, unknown> = Object.hasOwn(state, "name") ? { name: state.name } : {};
				for (const [name, value, kept] of members)
					if (!kept || Object.hasOwn(state, name)) then[name] = value(state);
				return then;
			});
		}
		// The current state as the interface's: its members and `name`, as granted (a kind's own members are no step's).
		const current = [...Object.keys(this.dataAt(this.#to).state), "name"];
		const project = (state: Record<string, unknown>) =>
			Object.fromEntries(current.flatMap((name) => (Object.hasOwn(state, name) ? [[name, state[name]]] : [])));
		return (state) => steps.reduce((at, step) => step(at), project(state))[member];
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
 * (`up`, applied in order from the caller's), the call with the object's current members (as Chord hands them), its
 * result mapped down (`down`).
 */
function wrapCall(
	call: (args: never, context: never, current: never) => Promise<unknown>,
	up: Map1,
	down: Map1,
): { readonly call: (args: never, context: Context, current: never) => Promise<unknown> } {
	return {
		call: async (args, context, current) => down((await call(up(args) as never, context as never, current)) as never),
	};
}

/**
 * What older version `index` of kind `info` needs mapped by the kind (every name but those its interface maps for that
 * version, `owned`): its members changed or removed since, by Chord's rule over the versions after it.
 */
function kindNeeds(info: KindInfo, index: number, owned: ReadonlySet<string>): ReadonlySet<string> {
	const old = info.versions[index]!.contract;
	const now = info.versions.at(-1)!.contract;
	const changes = new Set(info.versions.slice(index + 1).flatMap(({ changes }) => [...changes]));
	const needs: StepNeeds = stepNeeds(sectionsOf(old), sectionsOf(now), changes);
	return new Set(
		[...needs.state.keys(), ...needs.methods.keys(), ...needs.events].filter((member) => !owned.has(member)),
	);
}

/** A contract's member names by section, as `stepNeeds` reads them. */
function sectionsOf(contract: KindVersion["contract"]): MemberSections {
	const { state, methods, events } = memberNames(contract);
	const named = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, name]));
	return { state: named(state), methods: named(methods), events: named(events) };
}
