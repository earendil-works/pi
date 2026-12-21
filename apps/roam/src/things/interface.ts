// Interfaces (target §7): what several kinds share, declared once as data.
// An interface is no served object: its Chord contract is declared only to version and fingerprint its members and
// ticks. Its steps record Chord's edits, so a kind moving to that version replays them onto its own contract. Its
// identity is its name, version and fingerprint (not its ticks' rungs, the things layer's live data): copies bundled by
// several importers are compared by it, never by `===`. Data only: contract files import it, on every host.

import {
	type AcceptsTable,
	type Contract,
	evolve,
	type Followed,
	type KindName,
	lit,
	type MessageData,
	type Method,
	method,
	obj,
	type Schema,
	Server,
	str,
	type TickInfo,
	type TickName,
	tickMapping,
	ticksOf,
} from "@earendil-works/pi-roam/v1";
import type { Remote, ThingRemoteContract, ThingRemoteInput } from "../api/v1/shared/plugin.ts";
import { NO_KIND, THING_PARAMS, ThingAdmission, type TickFor } from "./contract.ts";
import {
	type ChordTicks,
	checkTicks,
	chordTicks,
	type EditorOf,
	type Edits,
	type Events,
	type KeepsAdmission,
	type KeepsNameState,
	type LooseVersion,
	type Methods,
	type NameState,
	type Next,
	type States,
	type VersionOfContract,
} from "./declaration.ts";
import { thingsPlugin } from "./plugin.ts";
import { rungTableOf } from "./rung-table.ts";
import { ADMIN_REACH, type AtLeast, mergedRoles, type Reach, type RoleValue, reachOf, rolesOf } from "./rungs.ts";

/** An interface's identity: its name, version and fingerprint (its contract's with whom each tick is for). */
export type InterfaceIdentity = { readonly name: KindName; readonly version: number; readonly fingerprint: string };

/**
 * A tick of an interface version as kinds merge it: its label, whom it is for, the lowest rung that has it (its reach,
 * which every kind implementing the interface keeps), whether that rung is read at the place a thing is opened through
 * (`here`, kept likewise) and what it gives.
 */
export type InterfaceTick = {
	readonly label: MessageData;
	readonly for: TickFor;
	readonly atLeast: Reach;
	readonly here: boolean;
	readonly gives: readonly string[];
};

/**
 * An interface version's declaration as data, what a kind born on that version merges into its own declaration: its
 * state, methods and events (schemas, `Method`s) and its ticks.
 */
export type InterfaceData = {
	readonly state: Readonly<Record<string, Schema | Followed>>;
	readonly methods: Readonly<Record<string, Method>>;
	readonly events: Readonly<Record<string, Schema>>;
	readonly ticks: Readonly<Record<string, InterfaceTick>>;
	/** The plugin roles its ticks' `atLeast` name, with their labels (`rolesOf`): what pages name them by. */
	readonly roles: readonly RoleValue[];
};

/** One of Chord's edits as `evolveInterface` recorded it: the editor method's name and its arguments. */
export type EditOp = readonly [edit: EditName, args: readonly unknown[]];

/**
 * The edits an interface step may make: Chord's member and tick edits of a remote contract. Its params and admission
 * are the things layer's, and keyed members exist only in local contracts.
 */
const EDITS = [
	"state",
	"addState",
	"removeState",
	"args",
	"result",
	"method",
	"addMethod",
	"removeMethod",
	"event",
	"addEvent",
	"removeEvent",
	"addTick",
	"removeTick",
	"renameTick",
	"changeTick",
	"splitTick",
] as const;

/** The name of an edit an interface step may make (see `EDITS`). */
export type EditName = (typeof EDITS)[number];

/** The edits that would change `name` (a method or event of its name Chord refuses: "already declared"). */
const NAME_EDITS: ReadonlySet<EditName> = new Set(["state", "addState", "removeState"]);

/** A down-mapping of a changed method: arguments old to current, results current to old (Chord's `accepts` shape). */
export type MethodMapping =
	| { readonly args?: (old: never) => unknown; readonly result?: (current: never) => unknown; readonly call?: never }
	| { readonly call: (args: never, context: never, current: never) => Promise<unknown> }
	| "refuse";

/**
 * The mappings of one interface step, from its version down to the previous one, in the shape of Chord's `accepts`:
 * a changed state member's value current to old, a removed one's from the whole state (or `"refuse"`); a changed
 * method's arguments old to current and result current to old, or its replacement `call`, or `"refuse"`; a removed
 * method's replacement or `"refuse"`, left out where the interface's owner can't write it (each kind supplies it); a
 * changed event's value current to old, or `"refuse"`.
 */
export type StepMappings = {
	readonly state?: Readonly<Record<string, ((current: never) => unknown) | "refuse">>;
	readonly methods?: Readonly<Record<string, MethodMapping>>;
	readonly events?: Readonly<Record<string, ((current: never) => unknown) | "refuse">>;
};

/** What one step changed, by member: Chord's changes (`<member>:<side>`), as `evolve` records them. */
export type StepChanges = ReadonlySet<string>;

/**
 * The step from an interface's previous version: that version, the step's recorded edits, what they changed, and its
 * mappings.
 */
export type InterfaceStep = {
	readonly previous: ThingInterface;
	readonly ops: readonly EditOp[];
	readonly changes: StepChanges;
	readonly mappings: StepMappings;
};

/**
 * An interface version: its name, version, identity, its Chord contract `C` (declared, never served), its declaration
 * data, and the step from the version before (none for its first version).
 */
export type ThingInterface<C extends Contract = Contract> = {
	/** What it is, beside a kind where a helper takes either (`thingHarness`). */
	readonly kind: "interface";
	readonly name: KindName;
	readonly version: number;
	readonly identity: InterfaceIdentity;
	readonly contract: C;
	readonly data: InterfaceData;
	readonly step: InterfaceStep | undefined;
};

/**
 * An interface's tick as declared: its label, whom it is for (`all` when left out), the lowest rung that has it
 * (Admin's when left out), whether that rung is read at the place a thing is opened through (`here`: `false` when left
 * out; a here tick gives no member) and what it gives.
 */
export type InterfaceTickDeclaration = {
	readonly label: MessageData;
	readonly for?: TickFor;
	readonly atLeast?: AtLeast;
	readonly here?: boolean;
	readonly gives?: readonly string[];
};

/** The contract `defineInterface` declares: the things layer's params, admission and `name`, never served. */
export type InterfaceContract<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = ThingRemoteContract<N, V, S & NameState, M, E, T>;

/** `remote`'s checked input for an interface of these members (the types read `gives` exactly). */
type InterfaceInput<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = ThingRemoteInput<N, V, S, M, E, T>;

/** An interface's declaration: its members and its ticks `T` (each with its label, audience and rung). */
export type InterfaceDeclaration<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = {
	readonly version: V;
	readonly state?: S & { readonly name?: never };
	readonly methods?: InterfaceInput<N, V, S & NameState, M, E, T>["methods"];
	readonly events?: InterfaceInput<N, V, S & NameState, M, E, T>["events"];
	readonly ticks: NonNullable<InterfaceInput<N, V, S, M, E, T>["ticks"]> & {
		readonly [K in keyof T]: {
			readonly label: MessageData;
			readonly for?: TickFor;
			readonly atLeast?: AtLeast;
			readonly here?: boolean;
		};
	};
};

/**
 * Declares interface `name` (`<plugin>.<name>`, made by `plugin(...).interface` with Chord's `remote`, which `/v1`
 * doesn't export): its members (`state`, `methods`, `events`; `name` is on every reference and may not be declared),
 * and its `ticks` (each a label, whom it is for, the lowest rung that has it, whether that rung is read at the place a
 * thing is opened through, what it gives). Keyed, `queries` and
 * ordered members are refused: they exist only in local contracts, and a kind's contract is remote.
 */
export function defineInterface<
	const N extends string,
	const V extends number,
	const T extends ChordTicks,
	const S extends States = Record<never, never>,
	const M extends Methods = Record<never, never>,
	const E extends Events = Record<never, never>,
>(
	name: N,
	declaration: InterfaceDeclaration<N, V, S, M, E, T>,
	remote: Remote,
): ThingInterface<InterfaceContract<N, V, S, M, E, T>> {
	// Declaration policy JavaScript callers can skip (the types refuse it): `name` is the things layer's.
	if (Object.hasOwn(declaration.state ?? {}, "name"))
		throw new Error(`${name}: "name" is on every reference, not declared`);
	const ticks: Readonly<Record<string, InterfaceTickDeclaration>> = declaration.ticks;
	const contract = remote<N, typeof THING_PARAMS, V, S & NameState, M, E, T, typeof ThingAdmission>(name, {
		version: declaration.version,
		params: THING_PARAMS,
		hostAddress: () => Server(),
		admission: ThingAdmission,
		// `S` and `name` spread into one object: TypeScript can't check a spread against `remote`'s mapped input type.
		state: { ...declaration.state, name: str() } as InterfaceInput<N, V, S & NameState, M, E, T>["state"],
		methods: declaration.methods,
		events: declaration.events,
		// The declared ticks without `for`, as `remote` checked them in the declaration's type.
		ticks: chordTicks(ticks) as NonNullable<InterfaceInput<N, V, S & NameState, M, E, T>["ticks"]>,
	});
	const forOf = Object.fromEntries(Object.entries(ticks).map(([tick, { for: of }]) => [tick, of ?? "all"]));
	const data: InterfaceData = {
		state: declaration.state ?? {},
		methods: declaration.methods ?? {},
		events: declaration.events ?? {},
		ticks: ticksData(contract, forOf, reachesOf(name, atLeastOf(ticks)), hereOf(ticks)),
		roles: rolesOf(Object.values(atLeastOf(ticks))),
	};
	return interfaceOf(contract, data, undefined);
}

/** Each declared tick's `here` (`undefined`: not read at the place opened through). */
export function hereOf(ticks: { readonly [tick: string]: { readonly here?: boolean } }): Record<string, boolean> {
	return Object.fromEntries(Object.entries(ticks).map(([tick, { here }]) => [tick, here ?? false]));
}

/** Each declared tick's `atLeast` (`undefined`: Admin's). */
export function atLeastOf(ticks: {
	readonly [tick: string]: { readonly atLeast?: AtLeast };
}): Record<string, AtLeast | undefined> {
	return Object.fromEntries(Object.entries(ticks).map(([tick, { atLeast }]) => [tick, atLeast]));
}

/** The reach of each tick of `atLeast` (each tick's declared `atLeast`; `what` names the interface or kind). */
export function reachesOf(
	what: string,
	atLeast: { readonly [tick: string]: AtLeast | undefined },
): Record<string, Reach> {
	return Object.fromEntries(
		Object.entries(atLeast).map(([tick, declared]) => [tick, reachOf(declared, `${what}.ticks.${tick}`)]),
	);
}

/**
 * What an interface's next version may change of the things layer's data: `for`, `atLeast` and `here` of its ticks.
 */
export type InterfaceStepData<T extends string = string> = {
	readonly for?: { readonly [K in T]?: TickFor };
	readonly atLeast?: { readonly [K in T]?: AtLeast };
	readonly here?: { readonly [K in T]?: boolean };
};

/**
 * The mappings of interface contract `C`'s next version with edits `E`, keyed by `C`'s version (the one before):
 * Chord's `accepts` of the next contract at that version (its rules: which members need one, each typed by both
 * versions' schemas), a removed method's replacement optional (left out where only each kind can serve it); the
 * version's table required when it needs any mapping.
 */
export type StepMappingsOf<C extends Contract, E extends Edits> = StepTable<
	VersionOfContract<C> & PropertyKey,
	LooseVersion<
		NonNullable<AcceptsTable<Next<C, E>>[VersionOfContract<C> & keyof AcceptsTable<Next<C, E>>]>,
		Exclude<keyof MembersOf<C>["methods"], keyof MembersOf<Next<C, E>>["methods"]>
	>
>;

/** The one version's mappings `T` under key `K`: optional when they need nothing. */
type StepTable<K extends PropertyKey, T> = Record<never, never> extends T
	? { readonly [V in K]?: T }
	: { readonly [V in K]: T };

/**
 * What mappings `M` that don't fit `S` (an interface step's, `StepMappingsOf`) make the step's edit lack: a value of
 * another type, or a version, section or member `S` doesn't have.
 */
type MappingsFit<M, S> = M extends S
	? [ExtraKeys<M, S>] extends [never]
		? unknown
		: MappingsRefused<S>
	: MappingsRefused<S>;

/** What a misfit of mappings lacks (see `MappingsFit`): the mappings the step takes. */
type MappingsRefused<S> = { readonly "~mappings": S };

/** The versions, sections and members of mappings `M` that `S` doesn't have. */
type ExtraKeys<M, S> = {
	// A version key written as a number names the version's text key.
	[V in keyof M]: `${V & (string | number)}` extends infer K extends keyof S
		? {
				[Sec in keyof M[V]]: Sec extends keyof NonNullable<S[K]>
					? Exclude<keyof M[V][Sec], keyof NonNullable<NonNullable<S[K]>[Sec]>>
					: Sec;
			}[keyof M[V]]
		: V;
}[keyof M];

/** The members of contract `C`'s current version. */
type MembersOf<C extends Contract> = NonNullable<EditorOf<C>["~members"]>;

/**
 * Interface `previous`'s next version: Chord's member and tick edits `edit` on its contract (recorded, so a kind moving
 * to it replays them), `mappings` from it down to `previous`, keyed by `previous`'s version (Chord's `accepts` shape:
 * exactly the members the step changed or removed, a removed method's left out where only each kind can serve it;
 * older versions compose through each step's), and `data`: `for` of new or renamed ticks (a renamed or split tick
 * keeps its own when left out), `atLeast` of new ticks and `here` (a tick keeps its own when left out).
 */
export function evolveInterface<C extends Contract, E extends Edits, const M extends object = Record<never, never>>(
	previous: ThingInterface<C>,
	// The mappings `M` are inferred as written and checked here against Chord's `accepts` of the step (`MappingsFit`),
	// once `E` is inferred from the edit. Typing the `mappings` parameter by `E` instead (which would give its lambdas a
	// contextual type, as Chord's `accepts` has for a declared contract) makes TypeScript fix `E` to its constraint
	// before the edit's result is known: the editor's types are lost. So a mapping's parameter is annotated.
	edit: (editor: EditorOf<C>) => E & KeepsNameState<E> & KeepsAdmission<E> & MappingsFit<M, StepMappingsOf<C, E>>,
	mappings: M = {} as M,
	data: InterfaceStepData<TickName<Next<C, E>>> = {},
): ThingInterface<Next<C, E>> {
	const ops: EditOp[] = [];
	const contract = evolve<C, E>(previous.contract, (editor) => {
		const recorder = forwarding(editor, (edit, args) => {
			// `name` is the things layer's on every reference (a string, served from the admission): no step edits it.
			if (args[0] === "name" && NAME_EDITS.has(edit)) {
				throw new Error(
					`${previous.name} v${previous.version + 1}: "name" is on every reference: no edit changes it`,
				);
			}
			ops.push([edit, args]);
		});
		// Chord's own rule for an edit: it returns the editor it was given (here the recorder), so nothing is lost.
		if (edit(recorder as EditorOf<C>) !== recorder) {
			throw new Error(
				`${previous.name} v${previous.version + 1}: evolveInterface must return the editor it was given`,
			);
		}
		return editor as unknown as E;
	});
	const members = applyMembers(previous.data, ops);
	const changes = changesOf(ops);
	const what = `${previous.name} v${contract.version}`;
	// Declaration policy JavaScript callers reach (the types take only the version before).
	for (const key of Object.keys(mappings)) {
		if (key !== String(previous.version)) throw new Error(`${what} mappings[${key}]: maps only the version before`);
	}
	// The typed table read as data: its one key is the previous version (checked above), its shape checked below.
	const step = (mappings as { readonly [version: number]: StepMappings })[previous.version] ?? {};
	checkStepMappings(previous, members, changes, step, what);
	const images = tickMapping(contract, previous.version);
	const forOf: Record<string, TickFor> = {};
	const reach: Record<string, Reach> = {};
	const here: Record<string, boolean> = {};
	for (const [tick, { for: of, atLeast, here: read }] of Object.entries(previous.data.ticks)) {
		for (const image of images?.get(tick) ?? []) {
			forOf[image] = of;
			reach[image] = atLeast;
			here[image] = read;
		}
	}
	const next: InterfaceData = {
		...members,
		ticks: ticksData(
			contract,
			{ ...forOf, ...data.for },
			{ ...reach, ...reachesOf(what, data.atLeast ?? {}) },
			{ ...here, ...data.here },
		),
		roles: mergedRoles(previous.data.roles, rolesOf(Object.values(data.atLeast ?? {}))),
	};
	return interfaceOf(contract, next, { previous, ops, changes, mappings: step });
}

/**
 * An interface version of `contract` with `data`, after `previous` by `step`: its declaration policy checked (the
 * ticks' labels and audiences, its rungs closed), its identity computed once.
 */
function interfaceOf<C extends Contract>(
	contract: C,
	data: InterfaceData,
	step: InterfaceStep | undefined,
): ThingInterface<C> {
	// An interface's name is made here, from its contract's.
	const name = contract.name as KindName;
	const what = `${name} v${contract.version}`;
	const tickFor = (tick: string) => (Object.hasOwn(data.ticks, tick) ? data.ticks[tick]!.for : undefined);
	checkTicks(what, ticksOf(contract), tickFor);
	// The rung policy (a rung's ticks closed) is the rung table's: built here only to check it.
	rungTableOf(
		Object.entries(data.ticks).map(([name, tick]) => ({ name, ...tick })),
		what,
	);
	return {
		kind: "interface",
		name,
		version: contract.version,
		identity: { name, version: contract.version, fingerprint: identityFingerprint(contract, data) },
		contract,
		data,
		step,
	};
}

/**
 * The identity fingerprint of interface `contract` with `data`: Chord's fingerprint of a local declaration holding the
 * contract's fingerprint (its members and ticks with what they give, in Chord's normal form) and whom each tick is for,
 * so two copies of one wire shape whose ticks' audiences differ are two identities. Labels and each tick's `atLeast`
 * and `here` are left out: a consumer relies on none of them (a rung, and where it is read, are the things layer's
 * live data, read from the kind its plugin registered).
 */
function identityFingerprint(contract: Contract, data: InterfaceData): string {
	const audiences = Object.fromEntries(Object.entries(data.ticks).map(([tick, { for: of }]) => [tick, lit(of)]));
	return thingsPlugin.local("interface-identity", {
		version: 1,
		params: {},
		members: { contract: lit(contract.fingerprint), audiences: obj(audiences) },
	}).fingerprint;
}

/**
 * `contract`'s ticks as kinds merge them: each with its label, `for` (`forOf`), reach (`reach`, Admin's when absent),
 * `here` (`false` when absent) and what it gives.
 */
function ticksData(
	contract: Contract,
	forOf: { readonly [tick: string]: TickFor | undefined },
	reach: { readonly [tick: string]: Reach | undefined },
	here: { readonly [tick: string]: boolean | undefined },
): InterfaceData["ticks"] {
	return Object.fromEntries(
		ticksOf(contract).map(({ name, label, gives }: TickInfo) => [
			name,
			{
				// Every interface tick has a label (`checkTicks`, run on the version right after).
				label: label as MessageData,
				for: forOf[name] ?? "all",
				atLeast: reach[name] ?? ADMIN_REACH,
				here: here[name] ?? false,
				gives,
			},
		]),
	);
}

/**
 * An editor forwarding each edit an interface step or a kind may make to Chord's `editor` (which checks and versions
 * it), after `before` saw it (it records it, or refuses it by throwing); it returns itself, as Chord's does. Chord's
 * `addMembers` (a group of new members) is forwarded as the single adds it stands for, in its order, so what is
 * recorded, replayed and mapped knows only single edits. Anything but those edits is no function of it.
 */
export function forwarding(editor: object, before: (edit: EditName, args: readonly unknown[]) => void): object {
	// Chord's editor: its edits are methods by these names; each returns the editor (one object per draft).
	const target = editor as Record<EditName, (...args: unknown[]) => unknown>;
	const forwarded: Record<string, (...args: unknown[]) => unknown> = {};
	for (const edit of EDITS) {
		forwarded[edit] = (...args: unknown[]) => {
			before(edit, args);
			target[edit](...args);
			return forwarded;
		};
	}
	// Chord's editor types the group (`addMembers`' argument): state schemas, methods and event schemas by name.
	forwarded.addMembers = (members) => {
		const group = members as MemberGroup;
		for (const [member, schema] of Object.entries(group.state ?? {})) forwarded.addState!(member, schema);
		for (const [member, { args, result }] of Object.entries(group.methods ?? {}))
			forwarded.addMethod!(member, args, result);
		for (const [member, schema] of Object.entries(group.events ?? {})) forwarded.addEvent!(member, schema);
		return forwarded;
	};
	return forwarded;
}

/** A group of new members as Chord's `addMembers` takes it (its other properties are not read). */
type MemberGroup = {
	readonly state?: Readonly<Record<string, Schema | Followed>>;
	readonly methods?: Readonly<Record<string, Method>>;
	readonly events?: Readonly<Record<string, Schema>>;
};

/** Applies the recorded `ops` to Chord's `editor` (a kind's contract's): the interface step replayed there. */
export function replay(editor: object, ops: readonly EditOp[]): void {
	// Chord's editor (see `forwarding`).
	const target = editor as Record<EditName, (...args: readonly unknown[]) => unknown>;
	for (const [edit, args] of ops) target[edit](...args);
}

/** The members of `data` after the member edits of `ops` (tick edits are read back from Chord: `ticksOf`). */
function applyMembers(
	data: InterfaceData,
	ops: readonly EditOp[],
): Pick<InterfaceData, "state" | "methods" | "events"> {
	const state = { ...data.state };
	const methods = { ...data.methods };
	const events = { ...data.events };
	for (const [edit, args] of ops) {
		// Chord checked each edit as it recorded it: the names exist (or are new) and the schemas are schemas.
		const member = args[0] as string;
		switch (edit) {
			case "state":
			case "addState":
				state[member] = args[1] as Schema | Followed;
				break;
			case "removeState":
				delete state[member];
				break;
			case "args":
				methods[member] = method(args[1] as Schema, methods[member]!.result);
				break;
			case "result":
				methods[member] = method(methods[member]!.args, args[1] as Schema);
				break;
			case "method":
			case "addMethod":
				methods[member] = method(args[1] as Schema, args[2] as Schema);
				break;
			case "removeMethod":
				delete methods[member];
				break;
			case "event":
			case "addEvent":
				events[member] = args[1] as Schema;
				break;
			case "removeEvent":
				delete events[member];
				break;
		}
	}
	return { state, methods, events };
}

/** What `ops` changed, as Chord records it: `<member>:state`, `:args`, `:result`, `:event` (an addition too). */
export function changesOf(ops: readonly EditOp[]): StepChanges {
	const changes = new Set<string>();
	for (const [edit, args] of ops) {
		const member = args[0] as string;
		switch (edit) {
			case "state":
			case "addState":
				changes.add(`${member}:state`);
				break;
			case "args":
				changes.add(`${member}:args`);
				break;
			case "result":
				changes.add(`${member}:result`);
				break;
			case "method":
			case "addMethod":
				changes.add(`${member}:args`).add(`${member}:result`);
				break;
			case "event":
			case "addEvent":
				changes.add(`${member}:event`);
				break;
		}
	}
	return changes;
}

/** What a step requires a mapping for (Chord's rule, by edit and never by schema comparison). */
export type StepNeeds = {
	readonly state: ReadonlyMap<string, "changed" | "removed">;
	readonly methods: ReadonlyMap<
		string,
		{ readonly kind: "removed" } | { readonly kind: "changed"; readonly args: boolean; readonly result: boolean }
	>;
	readonly events: ReadonlySet<string>;
};

/** A version's member names by section, what `stepNeeds` reads of it (interface data, or a contract's names). */
export type MemberSections = {
	readonly state: Readonly<Record<string, unknown>>;
	readonly methods: Readonly<Record<string, unknown>>;
	readonly events: Readonly<Record<string, unknown>>;
};

/** What a step from members `before` to `after` with `changes` requires a mapping for (see `StepNeeds`). */
export function stepNeeds(before: MemberSections, after: MemberSections, changes: StepChanges): StepNeeds {
	const state = new Map<string, "changed" | "removed">();
	const methods = new Map<
		string,
		{ readonly kind: "removed" } | { readonly kind: "changed"; readonly args: boolean; readonly result: boolean }
	>();
	const events = new Set<string>();
	for (const member of Object.keys(before.state)) {
		if (!Object.hasOwn(after.state, member)) state.set(member, "removed");
		else if (changes.has(`${member}:state`)) state.set(member, "changed");
	}
	for (const member of Object.keys(before.methods)) {
		const args = changes.has(`${member}:args`);
		const result = changes.has(`${member}:result`);
		if (!Object.hasOwn(after.methods, member)) methods.set(member, { kind: "removed" });
		else if (args || result) methods.set(member, { kind: "changed", args, result });
	}
	// A removed event needs no mapping: an older consumer receives none of it.
	for (const member of Object.keys(before.events)) {
		if (Object.hasOwn(after.events, member) && changes.has(`${member}:event`)) events.add(member);
	}
	return { state, methods, events };
}

/**
 * Checks a step's `mappings` against what it needs (Chord's `checkAccepts` rules, which a provider runs at its load;
 * an interface is no provider, so they are checked here at its declaration): exactly the members needing one, each of
 * the right shape; only a removed method's may be left out (each kind implementing it then supplies it).
 */
function checkStepMappings(
	previous: ThingInterface,
	after: Pick<InterfaceData, "state" | "methods" | "events">,
	changes: StepChanges,
	mappings: StepMappings,
	what: string,
): void {
	const needs = stepNeeds(previous.data, after, changes);
	const path = `${what} mappings[${previous.version}]`;
	// Declaration policy: JavaScript callers reach every check below.
	for (const key of Object.keys(mappings)) {
		if (key !== "state" && key !== "methods" && key !== "events") throw new Error(`${path}.${key}: unknown section`);
	}
	exactly(mappings.state, needs.state, `${path}.state`, (mapping, need, at) => {
		if (typeof mapping === "function" || (need === "removed" && mapping === "refuse")) return;
		throw new Error(`${at}: expected ${need === "removed" ? 'a function or "refuse"' : "a function"}`);
	});
	exactly(
		mappings.events,
		new Map([...needs.events].map((member) => [member, "changed"])),
		`${path}.events`,
		(mapping, _need, at) => {
			if (typeof mapping !== "function" && mapping !== "refuse")
				throw new Error(`${at}: expected a function or "refuse"`);
		},
	);
	const methods = mappings.methods ?? {};
	for (const key of Object.keys(methods)) {
		if (!needs.methods.has(key)) throw new Error(`${path}.methods.${key}: unnecessary mapping`);
	}
	for (const [member, need] of needs.methods) {
		const mapping = methods[member];
		const at = `${path}.methods.${member}`;
		if (mapping === undefined) {
			if (need.kind === "removed") continue;
			throw new Error(`${at}: missing mapping`);
		}
		checkMethodMapping(mapping, need, at);
	}
}

/** Exactly the members `needs` names in `section`, each checked by `check`; absent only when nothing is needed. */
function exactly<N>(
	section: Readonly<Record<string, unknown>> | undefined,
	needs: ReadonlyMap<string, N>,
	path: string,
	check: (mapping: unknown, need: N, path: string) => void,
): void {
	const given = section ?? {};
	for (const key of Object.keys(given)) if (!needs.has(key)) throw new Error(`${path}.${key}: unnecessary mapping`);
	for (const [key, need] of needs) {
		if (!Object.hasOwn(given, key)) throw new Error(`${path}.${key}: missing mapping`);
		check(given[key], need, `${path}.${key}`);
	}
}

/** A method's mapping: `"refuse"`, a replacement `{ call }`, or (changed) exactly the changed sides' functions. */
function checkMethodMapping(
	mapping: unknown,
	need: StepNeeds["methods"] extends ReadonlyMap<string, infer N> ? N : never,
	path: string,
): void {
	if (mapping === "refuse") return;
	if (typeof mapping !== "object" || mapping === null) throw new Error(`${path}: expected a mapping or "refuse"`);
	for (const key of Object.keys(mapping)) {
		if (key !== "args" && key !== "result" && key !== "call") throw new Error(`${path}.${key}: unknown mapping`);
	}
	const { args, result, call } = mapping as {
		readonly args?: unknown;
		readonly result?: unknown;
		readonly call?: unknown;
	};
	if (call !== undefined || need.kind === "removed") {
		if (typeof call !== "function" || args !== undefined || result !== undefined) {
			throw new Error(`${path}: expected { call } or "refuse"`);
		}
		return;
	}
	for (const [side, needed, fn] of [
		["args", need.args, args],
		["result", need.result, result],
	] as const) {
		if (!needed && fn !== undefined) throw new Error(`${path}.${side}: unnecessary mapping`);
		if (needed && typeof fn !== "function") throw new Error(`${path}.${side}: missing mapping`);
	}
}

/** Every version of `face` from its first, in order. */
export function historyOf(face: ThingInterface): readonly ThingInterface[] {
	const versions: ThingInterface[] = [];
	for (let at: ThingInterface | undefined = face; at !== undefined; at = at.step?.previous) versions.unshift(at);
	return versions;
}

/**
 * Whether `history` (an interface owner's, every version's identity; `undefined`: no owner installed) declares the
 * version of identity `face` (a kind's or a consumer's copy) otherwise: that version with another fingerprint. A
 * version the history lacks contradicts nothing (an owner older than the copy).
 */
export function contradicts(face: InterfaceIdentity, history: readonly InterfaceIdentity[] | undefined): boolean {
	const declared = history?.find(({ version }) => version === face.version);
	return declared !== undefined && declared.fingerprint !== face.fingerprint;
}

/** The interfaces' owners as registered, by name, each with its history (the `ThingInterfaces` registry's value). */
export type OwnerHistories = ReadonlyMap<
	KindName,
	{ readonly value: { readonly versions: readonly InterfaceIdentity[] } }
>;

/**
 * The interface a kind implementing `face` (`undefined`: none) is listed as implementing, with `owners` installed: its
 * name, or `""` for none and for a copy its installed owner declares otherwise. The one answer the kinds' view, the
 * answers and the interface's Make offers give.
 */
export function implementedName(face: ThingInterface | undefined, owners: OwnerHistories): KindName {
	if (face === undefined) return NO_KIND;
	return contradicts(face.identity, owners.get(face.name)?.value.versions) ? NO_KIND : face.name;
}

/** The names `data` declares: its members and its ticks (a kind implementing it reuses none of them). */
export function interfaceNames(data: InterfaceData): ReadonlySet<string> {
	return new Set([
		...Object.keys(data.state),
		...Object.keys(data.methods),
		...Object.keys(data.events),
		...Object.keys(data.ticks),
	]);
}

/** The plain members of `data`: those no tick of it gives (they stay plain in every kind implementing it). */
export function plainMembers(data: InterfaceData): ReadonlySet<string> {
	const given = new Set(Object.values(data.ticks).flatMap(({ gives }) => gives));
	return new Set(
		[...Object.keys(data.state), ...Object.keys(data.methods), ...Object.keys(data.events)].filter(
			(member) => !given.has(member),
		),
	);
}

/** Whether `a` and `b` are one interface identity: the same name, version and fingerprint. */
export function sameIdentity(a: InterfaceIdentity, b: InterfaceIdentity): boolean {
	return a.name === b.name && a.version === b.version && a.fingerprint === b.fingerprint;
}
