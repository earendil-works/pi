// Kinds of things (target §3): `defineThing` declares a kind once, as data. Its members and ticks are one Chord
// contract (`Kind.contract`, decision 172), made here with the things layer's params `{ workspace, thing }`, its host
// address and its admission, plus the `name` every reference has; the things layer keeps its own data beside it
// (`info`: whom each tick is for and the lowest rung that has it, the kind's rung table, the default ticks, who makes
// things of the kind (`makers` and `make`), whether they may be linked into more places, whether a nearer one
// overrides, the make input, the plugin's seeded thing, the interface it implements and its chain of versions). A
// kind implementing an interface (target §7) has the interface's members and ticks merged into its declaration before
// its contract is made, under two tick rules (a plain interface member stays plain; a kind adds nothing to an interface
// tick) and with every inherited name reserved. A kind's next version is `Kind.evolve(editor, data?)`: Chord's `evolve`
// on the contract (its edits recorded, a kind's own refused where they touch its interface's part), with
// `data.implements` its interface's later steps replayed first, the things data carried and overridden. Declaration
// policy Chord can't know (audience and rung over the closure, default ticks against `for`, labels required, reserved names:
// `declaration.ts`, shared with interfaces and workspace kinds; the interface rules: here) is checked in the types and
// at declaration. Data only: kinds' contract files import it, on every host.

import {
	type Brand,
	type Contract,
	type CurrentTicks,
	evolve,
	type KindName,
	type MessageData,
	memberNames,
	obj,
	type Remote,
	type Schema,
	Server,
	type Static,
	type StringSchema,
	str,
	type ThingId,
	type ThingRemoteContract,
	type ThingRemoteInput,
	type TickInfo,
	type TickName,
	tickMapping,
	ticksOf,
	type ViewId,
} from "@earendil-works/p4/v1";
import { THING_PARAMS, ThingAdmission, type TickFor } from "./contract.ts";
import {
	type ChordTicks,
	checkDefaults,
	checkTicks,
	chordTicks,
	type DefaultTicks,
	type EditorOf,
	type Edits,
	type Events,
	type GivenBy,
	type KeepsAdmission,
	type KeepsName,
	type Methods,
	type NameState,
	type Next,
	type States,
	type VersionOfContract,
} from "./declaration.ts";
import {
	atLeastOf,
	changesOf,
	type EditOp,
	forwarding,
	historyOf,
	type InterfaceData,
	type InterfaceIdentity,
	interfaceNames,
	plainMembers,
	reachesOf,
	replay,
	type StepChanges,
	type ThingInterface,
} from "./interface.ts";
import { type RungTable, rungTableOf, type TableTick } from "./rung-table.ts";
import { ADMIN_REACH, type AtLeast, type Reach, RUNGS, type Rung } from "./rungs.ts";
import { checkNextSummary, type SummaryDeclaration } from "./summary.ts";

/**
 * A tick as a kind declares it: its label (required here, optional in Chord), whom it is for (`all` when left out),
 * the lowest rung that has it (Admin's when left out) and the members and ticks it gives (none: a tick that gives no
 * member, granted by its own name).
 */
export type TickDeclaration = {
	readonly label: MessageData;
	readonly for?: TickFor;
	readonly atLeast?: AtLeast;
	readonly gives?: readonly string[];
};

/** Who makes things of a kind (decision 10): people and agents, people only, or only server code. */
export type Makers = "anyone" | "people" | "plugin";

/**
 * Who may make one of a kind or workspace kind (target §3): the lowest rung at the place, and whom it may go to
 * (`people`: a person makes it, an agent asks; `all` when left out).
 */
export type MakeDeclaration = { readonly atLeast: Rung; readonly for?: TickFor };

/** Who may make one, as the things layer reads it (see `MakeDeclaration`): `for` filled in. */
export type Make = { readonly atLeast: Rung; readonly for: TickFor };

/** A kind's seeded thing (target §3): made in Pi when the kind registers and none exists, fixed there. */
export type SeedDeclaration<I = unknown> = {
	readonly name: string;
	readonly input: I;
};

/**
 * A kind's data as the things layer reads it from the kind its own plugin registered (`ThingKinds`): never from an
 * importer's copy. Ticks, labels and gives are the contract's (`ticksOf(contract)`); `for` is the things layer's.
 */
export type KindInfo = {
	readonly name: KindName;
	readonly contract: Contract;
	/** Whom each tick of the contract's current version is for. */
	readonly for: Readonly<Record<string, TickFor>>;
	/** The reach of each tick of the contract's current version: the lowest rung that has it, the plugin roles too. */
	readonly atLeast: Readonly<Record<string, Reach>>;
	/** Its rung table (`rung-table.ts`), computed once with the kind. */
	readonly table: RungTable;
	readonly defaultTicks: DefaultTicks;
	readonly makers: Makers;
	/** Who may make one (`undefined`: only its plugin's server code). */
	readonly make: Make | undefined;
	/** Whether a thing of it can be linked into more places than the one it was made in. */
	readonly linkable: boolean;
	/** Whether a nearer one overrides those above, one per place. */
	readonly override: boolean;
	/** The schema of what the make step hands over (an object; `obj({})` when nothing is asked). */
	readonly input: Schema;
	readonly seed: SeedDeclaration | undefined;
	/**
	 * The ids of its views, in order (the first is its default): what its `thingPage` registers, exactly (target §5).
	 * Page data, not versioned: every version keeps them.
	 */
	readonly views: readonly string[];
	/** The interface it implements at its current version (`undefined`: none, for its whole history). */
	readonly interface: ThingInterface | undefined;
	/** Its rows' summary (target §14; `undefined`: none). */
	readonly summary: SummaryDeclaration | undefined;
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
 * The things layer's data a kind's next version may change (`Kind.evolve`'s `data`): `for`, `atLeast` and the default
 * ticks typed by the next version's own tick names `T` (an interface's come with the interface, refused at declaration
 * too), a new make input `I` (its type the next kind's).
 */
export type KindData<T extends string = string, I extends Schema = Schema> = {
	readonly for?: { readonly [K in T]?: TickFor };
	readonly atLeast?: { readonly [K in T]?: AtLeast };
	readonly defaultTicks?: DefaultTicks<T>;
	readonly makers?: Makers;
	readonly make?: MakeDeclaration;
	readonly linkable?: boolean;
	readonly override?: boolean;
	readonly input?: I;
	readonly seed?: SeedDeclaration;
	/** A new summary: a higher version with `migrate` (`summary.ts`), or the one before. */
	readonly summary?: SummaryDeclaration;
};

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
			? [Exclude<keyof Inherited<F>["events"], keyof NonNullable<NonNullable<E["~members"]>["events"]>>] extends [
					never,
				]
				? [Exclude<keyof Inherited<F>["ticks"], keyof NonNullable<E["~ticks"]>>] extends [never]
					? SameGives<Inherited<F>["ticks"], NonNullable<E["~ticks"]>>
					: InterfaceRefused
				: InterfaceRefused
			: InterfaceRefused
		: InterfaceRefused;

/**
 * Whether ticks `After` give what interface ticks `Inherited` give, each (a label-only `changeTick` leaves no trace in
 * Chord's types: refused at declaration only).
 */
type SameGives<Inherited, After> = {
	[K in keyof Inherited]: K extends keyof After
		? [GivesOf<Inherited[K]>] extends [GivesOf<After[K]>]
			? [GivesOf<After[K]>] extends [GivesOf<Inherited[K]>]
				? never
				: K
			: K
		: K;
}[keyof Inherited] extends never
	? unknown
	: InterfaceRefused;

/** What tick `T` gives. */
type GivesOf<T> = T extends { readonly gives: readonly (infer G)[] } ? G : never;

/** What a kind's own edit of its interface's part lacks (see `KeepsInterface`). */
type InterfaceRefused = {
	readonly "~interface": "a kind's own edits never touch its interface's part: its implements step changes it";
};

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

/**
 * The edits of a kind (contract `C`, interface `F`) stepping to interface contract `IC`: what its own edit starts from.
 */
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
 * A kind: its name, its Chord contract `C`, its data, the interface `F` it implements (`undefined`: none, as
 * `defineThing` types a kind implementing none; the default `unknown` stands for any, as consumers take a kind), and
 * how to make its next version.
 */
export type ThingKind<C extends Contract = Contract, I = unknown, F = unknown, W extends ViewIds = ViewIds> = {
	/** What it is, beside an interface where a helper takes either (`thingHarness`). */
	readonly kind: "thing";
	readonly name: KindName;
	readonly contract: C;
	readonly info: KindInfo;
	/** The input's type (type only: absent at runtime). */
	readonly "~input"?: I;
	/** The interface it implements (type only: `info.interface` at runtime). */
	readonly "~interface"?: F;
	/** Its view ids, in order (type only: `info.views` at runtime), which type its `thingPage` and `ThingPart`. */
	readonly "~views"?: W;
	/**
	 * The kind's next version: its contract `evolve(contract, edit)` (member and tick edits; `name` kept, its
	 * interface's part untouched), its things data carried over and overridden by `data` (typed by the next version's
	 * ticks; a new `input` is the next kind's input type), checked as a declaration is.
	 */
	evolve<E extends Edits, const In extends Schema = never>(
		edit: (editor: EditorOf<C>) => E & KeepsName<C, E> & KeepsInterface<F, E> & KeepsAdmission<E>,
		data?: KindData<Exclude<TickName<Next<C, E>>, keyof Inherited<F>["ticks"]>, In> & {
			readonly implements?: undefined;
		},
	): ThingKind<Next<C, E>, [In] extends [never] ? I : Static<In>, F, W>;
	/**
	 * The kind's next version implementing `implements`, a later version of its interface: the interface's steps
	 * applied to its contract first (Chord's own edits, as the interface recorded them), then the kind's own `edit`, in
	 * one version; the interface's ticks with their audiences and default ticks come with it.
	 */
	evolve<IC extends Contract, E extends Edits, const In extends Schema = never>(
		edit: (
			editor: EditorOf<Next<C, StepEdits<C, F, IC>>>,
		) => E & KeepsName<C, E> & KeepsInterface<ThingInterface<IC>, E> & KeepsAdmission<E>,
		data: KindData<Exclude<TickName<Next<C, E>>, keyof Inherited<ThingInterface<IC>>["ticks"]>, In> & {
			readonly implements: ThingInterface<IC> & LaterOf<F, IC>;
		},
	): ThingKind<
		Next<C, WithChanges<E, InterfaceChanges<F, IC>>>,
		[In] extends [never] ? I : Static<In>,
		ThingInterface<IC>,
		W
	>;
};

/** A kind's view ids, in order. */
export type ViewIds = readonly ViewId[];

/**
 * The id of a thing of kind or interface `K` (`IdOf<typeof NotesKind>`): a `ThingId` that also carries `K`'s name, and
 * for a kind the name of the interface it implements, so it passes where its interface's id belongs and nowhere a
 * thing of another kind's does. Generic code (lists, ticks) keeps `ThingId`; `idOf(Kind, row)` narrows a mixed row.
 * For one kind or interface: a union's is `IdOfEither` (written as `IdOf`, it would be an id of all of them).
 */
export type IdOf<K extends { readonly contract: Contract; readonly "~interface"?: unknown }> = ThingId &
	Brand<string, K["contract"]["name"]> &
	InterfaceBrandOf<NonNullable<K["~interface"]>>;

/**
 * The id of a thing of one of the kinds or interfaces `K` (a union): each arm's `IdOf`, never an id of all of them.
 * A type of its own, not `IdOf` distributed: a distributed `IdOf` prints its brand's private tag in every declaration
 * that names one kind's id.
 */
export type IdOfEither<K extends { readonly contract: Contract; readonly "~interface"?: unknown }> = K extends unknown
	? IdOf<K>
	: never;

/**
 * The brand of interface `F`'s things, a brand of its own beside the kind's so it holds whatever the kind's name is (a
 * kind named by a pattern, `providers.${string}`, would otherwise absorb the interface's name); none for a kind
 * implementing none (`F` is `never` then, which would otherwise infer the constraint `Contract` and its name `string`,
 * a brand every thing id passes).
 */
type InterfaceBrandOf<F> = [F] extends [never]
	? unknown
	: F extends { readonly contract: infer IC extends Contract }
		? Brand<string, IC["name"]>
		: unknown;

/**
 * Row `row`'s thing as a thing of `Kind` (a kind, or an interface: `row.implements` names it), else `undefined`: how
 * generic code (a list's row, an answer) gets an `IdOf<typeof Kind>` from a thing it read with its kind.
 */
export function idOf<K extends Pick<AnyKind, "name" | "contract" | "~input"> | ThingInterface>(
	Kind: K,
	row: { readonly thing: ThingId; readonly kind: KindName; readonly implements?: KindName },
): IdOfEither<K> | undefined {
	// The row's kind (or its kind's interface) is `Kind`: its thing is one of `Kind`'s, the brand made here.
	return row.kind === Kind.name || row.implements === Kind.name ? (row.thing as IdOfEither<K>) : undefined;
}

/**
 * A kind as the host helpers and the holding take it: its name, contract, data and input's type. Not `ThingKind`
 * itself: its `evolve` is typed by its own contract and interface, which `ThingKind<Contract>` can't stand for.
 */
export type AnyKind = Pick<ThingKind, "kind" | "name" | "contract" | "info" | "~input" | "~views">;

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
> = ThingRemoteInput<N, V, WithName<S>, M, E, T>;

/** The contract `defineThing` makes. */
export type ThingContract<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = ThingRemoteContract<N, V, WithName<S>, M, E, T>;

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
> = ThingRemoteInput<N, V, S, M, E, T>;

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
	W extends ViewIds = readonly [],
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
		readonly [K in keyof T]: { readonly label: MessageData; readonly for?: TickFor; readonly atLeast?: AtLeast };
	} & PlainStaysPlain<T, PlainOf<F>>;
	readonly defaultTicks?: DefaultTicks<keyof T & string>;
	readonly makers?: Makers;
	/** Who may make one (left out: only its plugin's server code). */
	readonly make?: MakeDeclaration;
	/** Whether a thing of it can be linked into more places than the one it was made in (`true` when left out). */
	readonly linkable?: boolean;
	/** Whether a nearer one overrides those above, one per place (`false` when left out). */
	readonly override?: boolean;
	readonly input?: I;
	readonly seed?: SeedDeclaration<Static<I>>;
	/** Its rows' summary (`defineSummary`, target §14), shown to anyone who sees a row of it. */
	readonly summary?: SummaryDeclaration;
	/** Its view ids, in order (the first is its default): its `thingPage` registers exactly these. None by default. */
	readonly views?: W;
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
 * Declares kind `name` (`<plugin>.<kind>`, made by `plugin(...).thing` with Chord's `remote`, which `/v1` doesn't
 * export): the interface it implements (none by default: then never), its members (`state`, `methods`, `events`; `name`
 * is on every reference and may not be declared), its `ticks` (each a label, whom it is for, and what it gives: members
 * and other ticks, the interface's too, and the lowest rung that has it), its default ticks (of its own ticks: the
 * interface's come with it), who makes its things (`makers`: `plugin` by default; `make`: none by default), whether
 * one may be linked into more places (`linkable`, `true`), whether a nearer one overrides (`override`, `false`), the
 * make step's input (`obj({})`) and the plugin's seeded thing. An interface's members and ticks are merged into the
 * kind's contract.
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
	const W extends ViewIds = readonly [],
>(
	name: N,
	declaration: Declaration<N, V, S, M, E, T, I, F, W>,
	remote: Remote,
): ThingKind<MergedContract<N, V, S, M, E, T, F>, Static<I>, F, W> {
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
		// A kind's name is made here, for `plugin(...).thing` (and by `defineWorkspace`, `defineInterface`, `kindName`).
		name: name as string as KindName,
		contract,
		for: forOf(ticks, {}),
		atLeast: {
			...reachesOf(name, atLeastOf(own)),
			...(face === undefined
				? {}
				: Object.fromEntries(Object.entries(face.data.ticks).map(([t, d]) => [t, d.atLeast]))),
		},
		defaultTicks: mergedDefaults(face?.data, declaration.defaultTicks ?? {}),
		makers: declaration.makers ?? "plugin",
		make: makeOf(declaration.make, name),
		linkable: declaration.linkable ?? true,
		override: declaration.override ?? false,
		input: declaration.input ?? obj({}),
		seed: declaration.seed,
		views: declaration.views ?? NO_VIEWS,
		interface: face,
		summary: declaration.summary,
		versions: [{ contract, implements: face?.identity, changes: NO_CHANGES }],
	});
}

/** A kind's views when it declares none. */
const NO_VIEWS: ViewIds = [];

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
	checkOwnTickData(name, data, declaration);
}

/**
 * Refuses default ticks, a `for` or an `atLeast` naming a tick of interface `data`: its default ticks, audiences and
 * rungs come with it, on every version (`defineThing`, `Kind.evolve`).
 */
function checkOwnTickData(
	name: string,
	data: InterfaceData,
	{
		defaultTicks,
		for: forOf,
		atLeast,
	}: { readonly defaultTicks?: DefaultTicks; readonly for?: object; readonly atLeast?: object },
): void {
	for (const tick of Object.values(defaultTicks ?? {}).flat()) {
		if (Object.hasOwn(data.ticks, tick)) {
			throw new Error(`${name}.defaultTicks: "${tick}" is its interface's tick: its default ticks come with it`);
		}
	}
	for (const tick of Object.keys(forOf ?? {})) {
		if (Object.hasOwn(data.ticks, tick)) {
			throw new Error(`${name}.for: "${tick}" is its interface's tick: whom it is for comes with it`);
		}
	}
	for (const tick of Object.keys(atLeast ?? {})) {
		if (Object.hasOwn(data.ticks, tick)) {
			throw new Error(`${name}.atLeast: "${tick}" is its interface's tick: its rung comes with it`);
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

/**
 * The kind of `contract` with `data` and its rung table, checked against the declaration policy; how its next version
 * is made.
 */
export function kindOf<C extends Contract, I, F = undefined, W extends ViewIds = ViewIds>(
	contract: C,
	data: Omit<KindInfo, "table">,
): ThingKind<C, I, F, W> {
	checkKind(data);
	const info: KindInfo = { ...data, table: rungTableOf(tableTicksOf(data)) };
	return {
		kind: "thing",
		name: info.name,
		contract,
		info,
		// One implementation for both overloads: the types of each are checked at its call.
		evolve: ((edit: (editor: object) => object, data: KindData & { readonly implements?: ThingInterface } = {}) =>
			kindOf(...nextVersion(contract, info, edit, data))) as ThingKind<C, I, F, W>["evolve"],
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
): [Contract, Omit<KindInfo, "table">] {
	const { implements: target, ...rest } = data;
	const from = info.interface;
	const steps = target === undefined ? [] : stepsTo(info, target);
	const face = target ?? from;
	if (face !== undefined) checkOwnTickData(info.name, face.data, rest);
	if (rest.summary !== undefined) checkNextSummary(info.name, info.summary, rest.summary);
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
	// The first tick rule on the next version: Chord refuses giving a member that was plain before (a new base), so
	// this catches a member the implements step adds plain, given by the kind's own edit in that version.
	if (face !== undefined) {
		checkPlain(
			info.name,
			face.data,
			ticksOf(next).map(({ name, gives }) => [name, { gives }]),
		);
	}
	const own = ownDefaults(info.defaultTicks, from?.data);
	const images = tickMapping(next, contract.version);
	const carriedFor = carried(info.for, images);
	const carriedReach = carried(info.atLeast, images);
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
			atLeast: reachOfTicks(ticksOf(next), {
				...carriedReach,
				...reachesOf(info.name, rest.atLeast ?? {}),
				...(face === undefined
					? {}
					: Object.fromEntries(Object.entries(face.data.ticks).map(([t, d]) => [t, d.atLeast]))),
			}),
			defaultTicks: mergedDefaults(face?.data, rest.defaultTicks ?? own),
			make: rest.make === undefined ? info.make : makeOf(rest.make, info.name),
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
	// Every version after the kind's (not its first) was made by `evolveInterface`, with its step.
	for (let at = target; at.version > from.version; at = at.step!.previous) steps.unshift(at.step!.ops);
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
 * The `for` or reach of each tick of the previous version, under its names in the next (`images`: `tickMapping` of the
 * next contract at the previous version): kept, renamed, or given to each target of a split; a removed one is dropped.
 */
function carried<T>(
	previous: Readonly<Record<string, T>>,
	images: ReadonlyMap<string, readonly string[]> | undefined,
): Record<string, T> {
	const next: Record<string, T> = {};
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

/** Each tick of `ticks` with its reach in `known`, else Admin's (a tick a next version adds without `atLeast`). */
function reachOfTicks(
	ticks: readonly TickInfo[],
	known: { readonly [tick: string]: Reach | undefined },
): Readonly<Record<string, Reach>> {
	return Object.fromEntries(ticks.map(({ name }) => [name, known[name] ?? ADMIN_REACH]));
}

/** `make` as the things layer reads it (`for` filled in); throws for an `atLeast` that is no rung (`name`'s). */
export function makeOf(make: MakeDeclaration | undefined, name: string): Make | undefined {
	if (make === undefined) return undefined;
	// Declaration policy JavaScript callers reach: `make.atLeast` is one rung, never a list.
	if (!RUNGS.includes(make.atLeast))
		throw new Error(`${name}.make: atLeast ${JSON.stringify(make.atLeast)} is no rung`);
	return { atLeast: make.atLeast, for: make.for ?? "all" };
}

/**
 * Declaration policy the types state but JavaScript callers can skip, and what Chord can't know (target §3): the
 * ticks' labels, names, audiences and rungs (`checkTicks`), and a party's default ticks are ticks for that party
 * (`everyone` and `guests`: people; `agents`: agents).
 */
export function checkKind(info: Omit<KindInfo, "table">): void {
	// Every tick `checkTicks` asks about is one of the contract's, each with its reach (`atLeast` in `defineThing`).
	checkTicks(
		info.name,
		ticksOf(info.contract),
		(tick) => tickFor(info, tick),
		(tick) => info.atLeast[tick]!,
	);
	checkDefaults(info.name, info.defaultTicks, (tick) => tickFor(info, tick));
}

/** Kind `info`'s ticks as its rung table is built from: each with its `for`, reach and the ticks it gives. */
export function tableTicksOf(info: Omit<KindInfo, "table">): TableTick[] {
	// Each of the contract's ticks has its `for` and reach (`forOf`, `atLeast` in `defineThing` and `Kind.evolve`).
	return ticksOf(info.contract).map(({ name, gives }) => ({
		name,
		for: info.for[name]!,
		atLeast: info.atLeast[name]!,
		gives,
	}));
}

/**
 * Whom `tick` of kind `info` is for; `undefined`: the kind's current version has no such tick (`for` names each of its
 * ticks and nothing else: `forOf` in `defineThing` and `Kind.evolve`).
 */
export function tickFor(info: Pick<KindInfo, "for">, tick: string): TickFor | undefined {
	return Object.hasOwn(info.for, tick) ? info.for[tick] : undefined;
}
