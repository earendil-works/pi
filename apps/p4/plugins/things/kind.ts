// Kinds of things (target §3): `defineThing` declares a kind once, as data. Its members and ticks are one Chord
// contract (`Kind.contract`, decision 172), made here with the things layer's params `{ workspace, thing }`, its host
// address and its admission, plus the `name` every reference has; the things layer keeps its own data beside it
// (`info`: whom each tick is for, the default ticks, who makes things of the kind, where they may be linked, how
// several combine, the make input, the plugin's one thing, the interface it implements and its chain of versions). A
// kind implementing an interface (target §7) has the interface's members and ticks merged into its declaration before
// its contract is made, under two tick rules (a plain interface member stays plain; a kind adds nothing to an
// interface tick) and with every inherited name reserved. A kind's next version is `Kind.evolve(editor, data?)`:
// Chord's `evolve` on the contract (its edits recorded, a kind's own refused where they touch its interface's part),
// with `data.implements` its interface's later steps replayed first, the things data carried and overridden.
// Declaration policy Chord can't know (audience over the closure, default ticks against `for`, labels required,
// reserved names) is checked here, in the types and at declaration. Data only: kinds' contract files import it, on
// every host.

import {
	type Contract,
	type CurrentTicks,
	evolve,
	type Followed,
	type Implementation,
	type MessageData,
	type Method,
	memberNames,
	obj,
	remote,
	type Schema,
	Server,
	type Static,
	type StringSchema,
	str,
	type TickName,
	tickMapping,
	ticksOf,
} from "@earendil-works/p4/v1";
import { checkName, checkTicks, THING_PARAMS, ThingAdmission, type TickFor } from "./contract.ts";
import {
	changesOf,
	checkDefaults,
	type EditOp,
	forwarding,
	historyOf,
	type InterfaceData,
	type InterfaceIdentity,
	interfaceNames,
	plainMembers,
	replay,
	type StepChanges,
	type ThingInterface,
} from "./interface.ts";

/**
 * A tick as a kind declares it: its label (required here, optional in Chord), whom it is for (`all` when left out),
 * and the members and ticks it gives (none: a tick that gives no member, granted by its own name).
 */
export type TickDeclaration = {
	readonly label: MessageData;
	readonly for?: TickFor;
	readonly gives?: readonly string[];
};

/** Who makes things of a kind (decision 10): people and agents, people only, or only server code. */
export type Makers = "anyone" | "people" | "plugin";

/** In how many workspaces a thing of a kind may be linked. */
export type Workspaces = "one" | "many";

/** How several things of a kind reaching one workspace combine (decision 75): all apply, or only the nearest. */
export type Stacking = "all" | "nearest";

/**
 * What a new link of a thing of a kind starts with, as tick rows: the ticks of everyone here and of the agents; and
 * what a share's guests get under Read (`guests`, decision 100: ticks that change nothing, never written per link).
 */
export type DefaultTicks<T extends string = string> = {
	readonly everyone?: readonly T[];
	readonly agents?: readonly T[];
	readonly guests?: readonly T[];
};

/** A kind's one thing (target §3): made in Pi when the kind registers, made again if deleted. */
export type OneThingDeclaration<I = unknown> = {
	readonly name: string;
	readonly input: I;
};

/**
 * A kind's data as the things layer reads it from the kind its own plugin registered (`ThingKinds`): never from an
 * importer's copy. Ticks, labels and gives are the contract's (`ticksOf(contract)`); `for` is the things layer's.
 */
export type KindInfo = {
	readonly name: string;
	readonly contract: Contract;
	/** Whom each tick of the contract's current version is for. */
	readonly for: Readonly<Record<string, TickFor>>;
	readonly defaultTicks: DefaultTicks;
	readonly makers: Makers;
	readonly workspaces: Workspaces;
	readonly stacking: Stacking;
	/** The schema of what the make step hands over (an object; `obj({})` when nothing is asked). */
	readonly input: Schema;
	readonly one: OneThingDeclaration | undefined;
	/** The interface it implements at its current version (`undefined`: none, for its whole history). */
	readonly interface: ThingInterface | undefined;
	/**
	 * Its versions from its first: each its real Chord contract handle (what a reference of that version holds) and the
	 * interface identity it implemented (none for a kind that implements none).
	 */
	readonly versions: readonly KindVersion[];
};

/**
 * One version of a kind: its contract handle, the interface version it implemented, and what it changed from the
 * version before (Chord's changes, `<member>:<side>`, its interface step's and its own edits'; none for its first).
 */
export type KindVersion = {
	readonly contract: Contract;
	readonly implements: InterfaceIdentity | undefined;
	readonly changes: StepChanges;
};

/**
 * The things layer's data a kind's next version may change (`Kind.evolve`'s `data`): `for` and the default ticks
 * typed by the next version's tick names `T` (the kind's own: an interface's come with the interface), a new make input
 * `I` (its type the next kind's).
 */
export type KindData<T extends string = string, I extends Schema = Schema> = {
	readonly for?: { readonly [K in T]?: TickFor };
	readonly defaultTicks?: DefaultTicks<T>;
	readonly makers?: Makers;
	readonly workspaces?: Workspaces;
	readonly stacking?: Stacking;
	readonly input?: I;
	readonly one?: OneThingDeclaration;
};

/** What Chord's `evolve` edits return, its constraint (`Edited` is Chord's own, unexported). */
export type Edits = ReturnType<Parameters<typeof evolve>[1]>;

/** The editor Chord's `evolve` hands an edit of contract `C`. */
export type EditorOf<C extends Contract> = Parameters<Parameters<typeof evolve<C, Edits>>[1]>[0];

/** The contract `Kind.evolve` makes of contract `C` with edits `E`. */
export type Next<C extends Contract, E extends Edits> = ReturnType<typeof evolve<C, E>>;

/**
 * What edits `E` of contract `C` must keep: where `C` has the `name` every reference has (a `defineThing` kind's),
 * it stays a string state member no tick gives and no method or event shadows; an edit that breaks it
 * makes this a property the edit's result lacks, so the call is refused in the types. A contract without (`Workspace`,
 * whose name is its `info`'s) keeps no such member.
 */
export type KeepsName<C extends Contract, E extends Edits> = "name" extends keyof Implementation<C>
	? NonNullable<E["~members"]> extends { readonly state: { readonly name: StringSchema } }
		? "name" extends
				| GivenBy<NonNullable<E["~ticks"]>>
				| keyof NonNullable<E["~members"]>["methods"]
				| keyof NonNullable<NonNullable<E["~members"]>["events"]>
			? NameRefused
			: unknown
		: NameRefused
	: unknown;

/** The names the ticks `T` give. */
type GivenBy<T> = { [K in keyof T]: T[K] extends { readonly gives: readonly (infer G)[] } ? G : never }[keyof T];

/** What an edit of `name` lacks (see `KeepsName`). */
type NameRefused = { readonly "~name": "`name` is on every reference: no edit removes, changes or gives it" };

/** The members of contract `C`'s current version. */
type MembersOf<C extends Contract> = NonNullable<EditorOf<C>["~members"]>;

/**
 * What a kind implementing interface `F` inherits, typed: the interface version's state (without `name`, which every
 * kind has), methods, events and ticks; nothing for a kind that implements none.
 */
type Inherited<F> = F extends ThingInterface<infer IC>
	? {
			readonly state: Omit<MembersOf<IC>["state"], "name">;
			readonly methods: MembersOf<IC>["methods"];
			readonly events: NonNullable<MembersOf<IC>["events"]>;
			readonly ticks: CurrentTicks<IC>;
		}
	: {
			readonly state: Record<never, never>;
			readonly methods: Record<never, never>;
			readonly events: Record<never, never>;
			readonly ticks: Record<never, never>;
		};

/** The names interface `F` declares: its members and ticks, which a kind implementing it never reuses. */
type InheritedNames<F> =
	| keyof Inherited<F>["state"]
	| keyof Inherited<F>["methods"]
	| keyof Inherited<F>["events"]
	| keyof Inherited<F>["ticks"];

/** The plain members of interface `F`: those no tick of it gives. */
type PlainOf<F> = Exclude<
	keyof Inherited<F>["state"] | keyof Inherited<F>["methods"] | keyof Inherited<F>["events"],
	GivenBy<Inherited<F>["ticks"]>
>;

/** Interface `F`'s ticks as state members, so a kind's own ticks may give them and may not reuse their names. */
type TicksAsMembers<F> = { readonly [K in keyof Inherited<F>["ticks"]]: StringSchema };

/** `X` with every name of `Names` refused (`never`): a kind's own member reusing an inherited name fails to compile. */
type Unshared<X, Names> = { readonly [K in keyof X]: K extends Names ? never : X[K] };

/**
 * Kind ticks `T` checked against interface `F`'s plain members `P`: a tick naming one is refused (it would make the
 * member given, absent from every consumer's reference without that tick).
 */
type PlainStaysPlain<T, P> = {
	readonly [K in keyof T]: T[K] extends { readonly gives: readonly (infer G)[] }
		? [G & P] extends [never]
			? unknown
			: PlainRefused
		: unknown;
};

/** What a kind tick giving a plain interface member lacks (see `PlainStaysPlain`). */
type PlainRefused = { readonly "~plain": "a plain interface member stays plain: no kind tick gives it" };

/**
 * What a kind's own edits `E` keep of interface `F`'s part: every inherited member and tick still there, and no edit
 * changing an inherited member (only `Kind.evolve`'s `implements` step changes them); else refused in the types.
 */
type KeepsInterface<F, E extends Edits> = [F] extends [undefined]
	? unknown
	: [Extract<NonNullable<E["~changes"]>, readonly [InheritedNames<F>, string]>] extends [never]
		? [
				Exclude<
					keyof Inherited<F>["state"] | keyof Inherited<F>["methods"],
					keyof NonNullable<E["~members"]>["state"] | keyof NonNullable<E["~members"]>["methods"]
				>,
			] extends [never]
			? [Exclude<keyof Inherited<F>["ticks"], keyof NonNullable<E["~ticks"]>>] extends [never]
				? unknown
				: InterfaceRefused
			: InterfaceRefused
		: InterfaceRefused;

/** What a kind's own edit of its interface's part lacks (see `KeepsInterface`). */
type InterfaceRefused = {
	readonly "~interface": "a kind's own edits never touch its interface's part: its implements step changes it";
};

/** The last step of contract `C`'s history. */
type LastStep<C extends Contract> = NonNullable<C["~shape"]>["history"] extends readonly [...unknown[], infer L]
	? L
	: never;

/** The current version of contract `C`, as Chord's history writes it (a text). */
type VersionOfContract<C extends Contract> = LastStep<C> extends { readonly version: infer V } ? V : never;

/** The version of interface `F`'s contract (see `VersionOfContract`). */
type VersionOf<F> = F extends ThingInterface<infer IC> ? VersionOfContract<IC> : never;

/** The changes of history `H`'s steps after version `V`. */
type ChangesAfter<H, V, Seen extends boolean = false> = H extends readonly [infer First, ...infer Rest]
	? Seen extends true
		? (First extends { readonly changes: infer C } ? C : never) | ChangesAfter<Rest, V, true>
		: ChangesAfter<Rest, V, First extends { readonly version: V } ? true : false>
	: never;

/** The changes interface contract `IC` made since interface `F`'s version: what a kind's implements step changes. */
type InterfaceChanges<F, IC extends Contract> = ChangesAfter<NonNullable<IC["~shape"]>["history"], VersionOf<F>>;

/** The edits of a kind (contract `C`, interface `F`) stepping to interface contract `IC`: what its own edit starts from. */
type StepEdits<C extends Contract, F, IC extends Contract> = {
	readonly "~members": {
		readonly state: Omit<MembersOf<C>["state"], keyof Inherited<F>["state"]> & Omit<MembersOf<IC>["state"], "name">;
		readonly methods: Omit<MembersOf<C>["methods"], keyof Inherited<F>["methods"]> & MembersOf<IC>["methods"];
		readonly events: Omit<NonNullable<MembersOf<C>["events"]>, keyof Inherited<F>["events"]> &
			NonNullable<MembersOf<IC>["events"]>;
	};
	readonly "~ticks": Omit<CurrentTicks<C>, keyof Inherited<F>["ticks"]> & CurrentTicks<IC>;
	readonly "~changes": InterfaceChanges<F, IC>;
};

/** Edits `E` with the interface step's changes `X` too: the version's changes as Chord records them. */
type WithChanges<E extends Edits, X> = {
	readonly "~members"?: NonNullable<E["~members"]>;
	readonly "~ticks"?: NonNullable<E["~ticks"]>;
	readonly "~changes"?: NonNullable<E["~changes"]> | X;
};

/**
 * Interface contract `IC` as a later version of interface `F`: the same interface (its name), and a version after
 * `F`'s; else a property the call lacks.
 */
type LaterOf<F, IC extends Contract> = F extends ThingInterface<infer FC>
	? IC["name"] extends FC["name"]
		? VersionOf<F> extends VersionOfContract<IC>
			? NotLater
			: VersionOf<F> extends VersionsOf<IC>
				? unknown
				: NotLater
		: NotLater
	: NotLater;

/** Every version of contract `C`'s history, as Chord's history writes them (texts). */
type VersionsOf<C extends Contract> = NonNullable<C["~shape"]>["history"][number] extends {
	readonly version: infer V;
}
	? V
	: never;

/** What an `implements` step to another interface or an earlier version lacks (see `LaterOf`). */
type NotLater = {
	readonly "~implements": "evolve replays its interface's steps: implements names a later version of the same interface";
};

/**
 * A kind: its name, its Chord contract `C`, its data, the interface `F` it implements (`undefined`: none), and how to
 * make its next version.
 */
export type ThingKind<C extends Contract = Contract, I = unknown, F = undefined> = {
	readonly name: string;
	readonly contract: C;
	readonly info: KindInfo;
	/** The input's type (type only: absent at runtime). */
	readonly "~input"?: I;
	/** The interface it implements (type only: `info.interface` at runtime). */
	readonly "~interface"?: F;
	/**
	 * The kind's next version: its contract `evolve(contract, edit)` (member and tick edits; `name` kept, its interface's
	 * part untouched), its things data carried over and overridden by `data` (typed by the next version's ticks; a new
	 * `input` is the next kind's input type), checked as a declaration is.
	 */
	evolve<E extends Edits, const In extends Schema = never>(
		edit: (editor: EditorOf<C>) => E & KeepsName<C, E> & KeepsInterface<F, E>,
		data?: KindData<TickName<Next<C, E>>, In> & { readonly implements?: undefined },
	): ThingKind<Next<C, E>, [In] extends [never] ? I : Static<In>, F>;
	/**
	 * The kind's next version implementing `implements`, a later version of its interface: the interface's steps
	 * applied to its contract first (Chord's own edits, as the interface recorded them), then the kind's own `edit`, in
	 * one version; the interface's ticks with their audiences and default ticks come with it.
	 */
	evolve<IC extends Contract, E extends Edits, const In extends Schema = never>(
		edit: (
			editor: EditorOf<Next<C, StepEdits<C, F, IC>>>,
		) => E & KeepsName<C, E> & KeepsInterface<ThingInterface<IC>, E>,
		data: KindData<TickName<Next<C, E>>, In> & { readonly implements: ThingInterface<IC> & LaterOf<F, IC> },
	): ThingKind<
		Next<C, WithChanges<E, InterfaceChanges<F, IC>>>,
		[In] extends [never] ? I : Static<In>,
		ThingInterface<IC>
	>;
};

/**
 * A kind as the host helpers and the holding take it: its name, contract, data and input's type. Not `ThingKind`
 * itself: its `evolve` is typed by its own contract and interface, which `ThingKind<Contract>` can't stand for.
 */
export type AnyKind = Pick<ThingKind, "name" | "contract" | "info" | "~input">;

/** State members: schemas, `listOf`/`whileFollowed` ones followed only while watched (ERNDL-1242). */
export type States = { readonly [member: string]: Schema | Followed };
/** Event members: the schemas of their values. */
export type Events = { readonly [member: string]: Schema };
export type Methods = { readonly [member: string]: Method };
/** Chord's tick declarations, without the things layer's `for`. */
export type ChordTicks = {
	readonly [tick: string]: { readonly label?: MessageData; readonly gives?: readonly string[] };
};

/** Every reference's `name`: a string state member no tick gives, served from the admission's answer. */
type NameState = { readonly name: StringSchema };

/** The state a kind's contract has: its own, and `name`. */
type WithName<S extends States> = S & NameState;

/**
 * The checked ticks `remote` takes for a kind of these members (the types read `gives` exactly; a generic wrapper
 * passes them through a `const` type parameter typed as `remote`'s checked input).
 */
type RemoteInput<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = Parameters<typeof remote<N, typeof THING_PARAMS, V, WithName<S>, M, E, T, typeof ThingAdmission>>[1];

/** The contract `defineThing` makes. */
export type ThingContract<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = ReturnType<typeof remote<N, typeof THING_PARAMS, V, WithName<S>, M, E, T, typeof ThingAdmission>>;

/**
 * What a declaration's ticks are checked against: `remote`'s input for the declared members alone, so `name` (added to
 * the contract) is a member no tick may give: a tick giving it names a member the kind lacks.
 */
type DeclaredInput<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = Parameters<typeof remote<N, typeof THING_PARAMS, V, S, M, E, T, typeof ThingAdmission>>[1];

/**
 * A kind's declaration, with its ticks `T` (the default ticks name them) and the interface `F` it implements: its own
 * members and ticks never reuse an inherited name, and its ticks may give the interface's ticks and given members,
 * never a plain one.
 */
export type Declaration<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
	I extends Schema,
	F = undefined,
> = {
	readonly implements?: F;
	readonly version: V;
	readonly state?: S & { readonly name?: never } & Unshared<S, InheritedNames<F>>;
	readonly methods?: RemoteInput<N, V, S, M, E, T>["methods"] & Unshared<M, InheritedNames<F>>;
	readonly events?: RemoteInput<N, V, S, M, E, T>["events"] & Unshared<E, InheritedNames<F>>;
	readonly ticks: NonNullable<
		DeclaredInput<
			N,
			V,
			S & Inherited<F>["state"] & TicksAsMembers<F>,
			M & Inherited<F>["methods"],
			E & Inherited<F>["events"],
			T
		>["ticks"]
	> & {
		readonly [K in keyof T]: { readonly label: MessageData; readonly for?: TickFor };
	} & PlainStaysPlain<T, PlainOf<F>>;
	readonly defaultTicks?: DefaultTicks<keyof T & string>;
	readonly makers?: Makers;
	readonly workspaces?: Workspaces;
	readonly stacking?: Stacking;
	readonly input?: I;
	readonly one?: OneThingDeclaration<Static<I>>;
};

/** The contract of a kind declared with these members and ticks, implementing `F` (its members and ticks merged in). */
export type MergedContract<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
	F,
> = ThingContract<
	N,
	V,
	S & Inherited<F>["state"],
	M & Inherited<F>["methods"],
	E & Inherited<F>["events"],
	T & Inherited<F>["ticks"]
>;

/**
 * Declares kind `name` (`<plugin>.<kind>`): the interface it implements (none by default: then never), its members
 * (`state`, `methods`, `events`; `name` is on every reference and may not be declared), its `ticks` (each a label,
 * whom it is for, and what it gives: members and other ticks, the interface's too), its default ticks (of its own
 * ticks: the interface's come with it), who makes its things (`plugin` by default), in how many workspaces one may be
 * linked (`many`), how several combine (`all`), the make step's input (`obj({})`) and the plugin's one thing. An
 * interface's members and ticks are merged into the kind's contract.
 */
export function defineThing<
	const N extends string,
	const V extends number,
	const T extends ChordTicks,
	const S extends States = Record<never, never>,
	const M extends Methods = Record<never, never>,
	const E extends Events = Record<never, never>,
	const I extends Schema = ReturnType<typeof obj<Record<never, never>>>,
	const F extends ThingInterface | undefined = undefined,
>(
	name: N,
	declaration: Declaration<N, V, S, M, E, T, I, F>,
): ThingKind<MergedContract<N, V, S, M, E, T, F>, Static<I>, F> {
	checkName(name, "a kind's name");
	// Declaration policy JavaScript callers can skip (the types refuse it): `name` is the things layer's, on every
	// reference.
	if (Object.hasOwn(declaration.state ?? {}, "name"))
		throw new Error(`${name}: "name" is on every reference, not declared`);
	const face: ThingInterface | undefined = declaration.implements;
	const own: Readonly<Record<string, TickDeclaration>> = declaration.ticks;
	if (face !== undefined) checkImplements(name, face.data, declaration, own);
	const ticks = face === undefined ? own : { ...face.data.ticks, ...own };
	// The merged declaration, made before `remote()`: a contract is never read back. `name` added to the state here,
	// not at the module's top (`/v1` is still loading while this module's top level runs when it is imported first).
	const state = { ...face?.data.state, ...declaration.state, name: str() };
	const methods = face === undefined ? declaration.methods : { ...face.data.methods, ...declaration.methods };
	const events = face === undefined ? declaration.events : { ...face.data.events, ...declaration.events };
	// The checked types are the declaration's: its own members and ticks, the interface's merged in.
	const contract = remote(name, {
		version: declaration.version,
		params: THING_PARAMS,
		hostAddress: () => Server(),
		admission: ThingAdmission,
		state,
		methods,
		events,
		// Chord's declaration takes each tick's label and gives; `for` is the things layer's.
		ticks: chordTicks(ticks),
	} as never) as MergedContract<N, V, S, M, E, T, F>;
	return kindOf(contract, {
		name,
		contract,
		for: forOf(ticks, {}),
		defaultTicks: mergedDefaults(face?.data, declaration.defaultTicks ?? {}),
		makers: declaration.makers ?? "plugin",
		workspaces: declaration.workspaces ?? "many",
		stacking: declaration.stacking ?? "all",
		input: declaration.input ?? obj({}),
		one: declaration.one,
		interface: face,
		versions: [{ contract, implements: face?.identity, changes: NO_CHANGES }],
	});
}

/** A first version's changes: none. */
const NO_CHANGES: StepChanges = new Set();

/** No names: what a kind that implements no interface inherits. */
const NO_NAMES: ReadonlySet<string> = new Set();

/**
 * The merge rules a kind implementing an interface of `data` keeps (beyond what the types say, for JavaScript callers
 * and for what they can't): no own member or tick reuses an inherited name, no own tick gives a plain interface member
 * (it would make the member given, absent from every consumer without that tick), and the kind's default ticks name
 * only its own ticks (the interface's default ticks are the kind's for the interface's ticks).
 */
function checkImplements(
	name: string,
	data: InterfaceData,
	declaration: {
		readonly state?: object;
		readonly methods?: object;
		readonly events?: object;
		readonly defaultTicks?: DefaultTicks;
	},
	ticks: Readonly<Record<string, TickDeclaration>>,
): void {
	const inherited = interfaceNames(data);
	const own = [
		...Object.keys(declaration.state ?? {}),
		...Object.keys(declaration.methods ?? {}),
		...Object.keys(declaration.events ?? {}),
		...Object.keys(ticks),
	];
	for (const reused of own.filter((named) => inherited.has(named))) {
		throw new Error(`${name}: "${reused}" is its interface's, not declared again`);
	}
	checkPlain(name, data, Object.entries(ticks));
	for (const tick of Object.values(declaration.defaultTicks ?? {}).flat()) {
		if (Object.hasOwn(data.ticks, tick)) {
			throw new Error(`${name}.defaultTicks: "${tick}" is its interface's tick: its default ticks come with it`);
		}
	}
}

/** Refuses an own tick of `ticks` giving a plain member of interface `data` (the first tick rule, target §7). */
function checkPlain(
	name: string,
	data: InterfaceData,
	ticks: readonly (readonly [string, { readonly gives?: readonly string[] }])[],
): void {
	const plain = plainMembers(data);
	for (const [tick, { gives }] of ticks) {
		if (Object.hasOwn(data.ticks, tick)) continue;
		for (const given of gives ?? []) {
			if (plain.has(given)) {
				throw new Error(`${name}.ticks.${tick}: gives "${given}", a plain member of its interface: it stays plain`);
			}
		}
	}
}

/**
 * A kind's default ticks: its interface's (of `data`, none without one) for the interface's ticks, then its own
 * `own` for its own ticks, per party.
 */
function mergedDefaults(data: InterfaceData | undefined, own: DefaultTicks): DefaultTicks {
	if (data === undefined) return own;
	const merged = (from: readonly string[] | undefined, mine: readonly string[] | undefined) =>
		from === undefined && mine === undefined ? undefined : [...(from ?? []), ...(mine ?? [])];
	const inherited = data.defaultTicks;
	const result: { -readonly [P in keyof DefaultTicks]: DefaultTicks[P] } = {};
	const everyone = merged(inherited.everyone, own.everyone);
	const agents = merged(inherited.agents, own.agents);
	const guests = merged(inherited.guests, own.guests);
	if (everyone !== undefined) result.everyone = everyone;
	if (agents !== undefined) result.agents = agents;
	if (guests !== undefined) result.guests = guests;
	return result;
}

/** The kind's own default ticks of `merged` (its interface of `data` contributed the rest). */
function ownDefaults(merged: DefaultTicks, data: InterfaceData | undefined): DefaultTicks {
	if (data === undefined) return merged;
	const own = (ticks: readonly string[] | undefined) => ticks?.filter((tick) => !Object.hasOwn(data.ticks, tick));
	return { everyone: own(merged.everyone), agents: own(merged.agents), guests: own(merged.guests) };
}

/** The kind of `contract` with `info`, checked against the declaration policy; how its next version is made. */
export function kindOf<C extends Contract, I, F = undefined>(contract: C, info: KindInfo): ThingKind<C, I, F> {
	checkKind(info);
	return {
		name: info.name,
		contract,
		info,
		// One implementation for both overloads: the types of each are checked at its call.
		evolve: ((edit: (editor: object) => object, data: KindData & { readonly implements?: ThingInterface } = {}) =>
			kindOf(...nextVersion(contract, info, edit, data))) as ThingKind<C, I, F>["evolve"],
	};
}

/**
 * The next version of a kind of `contract` and `info`: its interface's steps up to `data.implements` replayed onto its
 * contract (Chord's edits as the interface recorded them), then `edit` (the kind's own, refused where it touches the
 * interface's part), in one Chord version; its data carried over and overridden by `data`, `for` and the default ticks
 * of the interface's ticks the interface's.
 */
function nextVersion(
	contract: Contract,
	info: KindInfo,
	edit: (editor: object) => object,
	data: KindData & { readonly implements?: ThingInterface },
): [Contract, KindInfo] {
	const { implements: target, ...rest } = data;
	const from = info.interface;
	const steps = target === undefined ? [] : stepsTo(info, target);
	const face = target ?? from;
	// Every edit of the version, recorded: what it changed decides the mappings an older version needs.
	const ops: EditOp[] = steps.flat();
	const next = evolve(contract, (editor: object) => {
		replay(editor, ops);
		const inherited = face === undefined ? NO_NAMES : interfaceNames(face.data);
		const forwarded = forwarding(editor, (edit, args) => {
			const named = args[0] as string;
			// A kind's own edits never touch its interface's part: only its implements step (replayed above) does.
			if (inherited.has(named)) {
				throw new Error(
					`${info.name}: "${named}" is its interface's: only an implements step changes it (${edit})`,
				);
			}
			ops.push([edit, args]);
		});
		if (edit(forwarded) !== forwarded) throw new Error(`${info.name}: evolve must return the editor it was given`);
		return editor as never;
	});
	// The final contract keeps `name` where it had it; a retype is the types' to refuse (`KeepsName`), a tick giving it
	// `checkKind`'s, a method or event of its name Chord's ("already declared").
	if (memberNames(contract).state.includes("name") && !memberNames(next).state.includes("name")) {
		throw new Error(`${info.name}: "name" is on every reference: no edit removes it`);
	}
	if (face !== undefined)
		checkPlain(
			info.name,
			face.data,
			ticksOf(next).map(({ name, gives }) => [name, { gives }]),
		);
	const own = ownDefaults(info.defaultTicks, from?.data);
	const carriedFor = carried(info.for, tickMapping(next, contract.version));
	return [
		next,
		{
			...info,
			...rest,
			contract: next,
			for: forOf(Object.fromEntries(ticksOf(next).map(({ name }) => [name, {}])), {
				...carriedFor,
				...rest.for,
				...(face === undefined
					? {}
					: Object.fromEntries(Object.entries(face.data.ticks).map(([t, d]) => [t, d.for]))),
			}),
			defaultTicks: mergedDefaults(face?.data, rest.defaultTicks ?? own),
			interface: face,
			versions: [...info.versions, { contract: next, implements: face?.identity, changes: changesOf(ops) }],
		},
	];
}

/**
 * The recorded edits of each interface step after the kind's (`info`) interface version up to `target`, which
 * `Kind.evolve` replays: refused when there are none to replay (the kind implements none, `target` is another
 * interface or not a later version: a kind taking another interface is a new kind) and when a step adds a name the
 * kind's own members or ticks hold (the kind renames its own in an earlier version).
 */
function stepsTo(info: KindInfo, target: ThingInterface): readonly (readonly EditOp[])[] {
	const from = info.interface;
	if (from === undefined) {
		throw new Error(`${info.name}: implements no interface, so evolve has no interface steps to replay`);
	}
	if (target.name !== from.name) {
		throw new Error(
			`${info.name} implements ${from.name}; evolve replays its steps only: use a new kind name to implement ${target.name}`,
		);
	}
	if (target.version <= from.version) {
		throw new Error(`${info.name}: implements ${target.name} v${target.version}, not after v${from.version}`);
	}
	checkLineage(info, target);
	const inherited = interfaceNames(from.data);
	const own = new Set(
		[...ticksOf(info.contract).map(({ name }) => name), ...Object.values(memberNames(info.contract)).flat()].filter(
			(named) => named !== "name" && !inherited.has(named),
		),
	);
	const steps: (readonly EditOp[])[] = [];
	for (let at: ThingInterface | undefined = target; at !== undefined && at.version > from.version; at = at.previous) {
		// Every version after the first was made by `evolveInterface`, with its step.
		steps.unshift(at.step!.ops);
	}
	for (const added of interfaceNames(target.data)) {
		if (own.has(added)) {
			throw new Error(
				`${info.name}: ${target.name} v${target.version} adds "${added}", a name of its own: rename its own first`,
			);
		}
	}
	return steps;
}

/**
 * Refuses `target` unless its history holds every interface version kind `info`'s versions implemented, each the same
 * identity (its fingerprint): `Kind.evolve` replays `target`'s steps and its older versions are served through
 * `target`'s mappings, which must be the ones those versions were built against. Copies bundled by several importers
 * are compared by identity, never by `===`.
 */
function checkLineage(info: KindInfo, target: ThingInterface): void {
	const history = new Map(historyOf(target).map((version) => [version.version, version.identity]));
	for (const { contract, implements: adopted } of info.versions) {
		// Every version of a kind implementing an interface implemented one: its interface is its versions' throughout.
		const known = history.get(adopted!.version);
		if (known?.fingerprint !== adopted!.fingerprint) {
			throw new Error(
				`${info.name}: its version ${contract.version} implemented ${adopted!.name} v${adopted!.version}, ` +
					`which ${target.name} v${target.version}'s history ${known === undefined ? "lacks" : "declares otherwise"}`,
			);
		}
	}
}

/**
 * The `for` of each tick of the previous version, under its names in the next (`images`: `tickMapping` of the next
 * contract at the previous version): kept, renamed, or given to each target of a split; a removed one is dropped.
 */
function carried(
	previous: Readonly<Record<string, TickFor>>,
	images: ReadonlyMap<string, readonly string[]> | undefined,
): Record<string, TickFor> {
	const next: Record<string, TickFor> = {};
	for (const [tick, of] of Object.entries(previous)) for (const image of images?.get(tick) ?? [tick]) next[image] = of;
	return next;
}

/** Each tick's `for`: as declared in `ticks`, else as `known` says, else `all`. */
function forOf(
	ticks: Readonly<Record<string, { readonly for?: TickFor }>>,
	known: { readonly [tick: string]: TickFor | undefined },
): Readonly<Record<string, TickFor>> {
	return Object.fromEntries(Object.entries(ticks).map(([tick, { for: of }]) => [tick, of ?? known[tick] ?? "all"]));
}

/** `ticks` as Chord's declaration takes them: each tick's label and gives. */
function chordTicks(ticks: Readonly<Record<string, TickDeclaration>>): ChordTicks {
	return Object.fromEntries(
		Object.entries(ticks).map(([tick, { label, gives }]) => [
			tick,
			gives === undefined ? { label } : { label, gives },
		]),
	);
}

/**
 * Declaration policy the types state but JavaScript callers can skip, and what Chord can't know (target §3): the
 * ticks' labels, names and audiences (`checkTicks`), and a party's default ticks are ticks for that party
 * (`everyone` and `guests`: people; `agents`: agents).
 */
export function checkKind(info: KindInfo): void {
	checkTicks(info.name, ticksOf(info.contract), (tick) => tickFor(info, tick));
	checkDefaults(info.name, info.defaultTicks, (tick) => tickFor(info, tick));
}

/**
 * Whom `tick` of kind `info` is for; `undefined`: the kind's current version has no such tick (`for` names each of its
 * ticks and nothing else: `forOf` in `defineThing` and `Kind.evolve`).
 */
export function tickFor(info: KindInfo, tick: string): TickFor | undefined {
	return Object.hasOwn(info.for, tick) ? info.for[tick] : undefined;
}
