// Kinds of things (target §3): `defineThing` declares a kind once, as data. Its members and ticks are one Chord
// contract (`Kind.contract`, decision 172), made here with the things layer's params `{ workspace, thing }`, its host
// address and its admission, plus the `name` every reference has; the things layer keeps its own data beside it
// (`info`: whom each tick is for, the default ticks, who makes things of the kind, where they may be linked, how
// several combine, the make input, the plugin's one thing). A kind's next version is `Kind.evolve(editor, data?)`:
// Chord's `evolve` on the contract, the things data carried and overridden. Declaration policy Chord can't know
// (audience over the closure, default ticks against `for`, labels required, reserved names) is checked here, in the
// types and at declaration. Data only: kinds' contract files import it, on every host.

import {
	type Contract,
	evolve,
	type Followed,
	type Implementation,
	type MessageData,
	type Method,
	memberNames,
	obj,
	oneOf,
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
import { RESERVED, THING_PARAMS, ThingAdmission } from "./contract.ts";

/** Whom a tick can be given: the agents (the agents party, one session's agents), people, or both. */
export const TickFor = oneOf("agents", "people", "all");

/** Whom a tick can be given (see `TickFor`). */
export type TickFor = Static<typeof TickFor>;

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

/**
 * A kind's one thing (target §3): made in Pi when the kind registers, made again if deleted; a family's names its
 * family member (this device).
 */
export type OneThingDeclaration<I = unknown> = {
	readonly name: string;
	readonly input: I;
	readonly familyMember?: string;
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
	/**
	 * Its family members: a `defineThing` kind has one, named as the kind (target §7); a family's come from its
	 * plugins' contributions (`family.ts`).
	 */
	readonly family: "one" | "many";
};

/**
 * The things layer's data a kind's next version may change (`Kind.evolve`'s `data`): `for` and the default ticks
 * typed by the next version's tick names `T`, a new make input `I` (its type the next kind's).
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
 * What edits `E` of contract `C` must keep: where `C` has the `name` every reference has (a `defineThing` kind's,
 * a family's), it stays a string state member no tick gives and no method or event shadows; an edit that breaks it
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

/** A kind: its name, its Chord contract, its data, and how to make its next version. */
export type ThingKind<C extends Contract = Contract, I = unknown> = {
	readonly name: string;
	readonly contract: C;
	readonly info: KindInfo;
	/** The input's type (type only: absent at runtime). */
	readonly "~input"?: I;
	/**
	 * The kind's next version: its contract `evolve(contract, edit)` (member and tick edits; `name` kept),
	 * its things data carried over and overridden by `data` (typed by the next version's ticks; a new `input` is the
	 * next kind's input type), checked as a declaration is.
	 */
	evolve<E extends Edits, const In extends Schema = never>(
		edit: (editor: EditorOf<C>) => E & KeepsName<C, E>,
		data?: KindData<TickName<Next<C, E>>, In>,
	): ThingKind<Next<C, E>, [In] extends [never] ? I : Static<In>>;
};

/**
 * A kind as the host helpers and the holding take it, a family's too: its name, contract, data and input's type. Not
 * `ThingKind` itself: a family's kind narrows `evolve` (its next version is a family again), which
 * `ThingKind<Contract>` can't stand for.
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

/** A kind's declaration, with its ticks `T` (the default ticks name them). */
export type Declaration<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
	I extends Schema,
> = {
	readonly version: V;
	readonly state?: S & { readonly name?: never };
	readonly methods?: RemoteInput<N, V, S, M, E, T>["methods"];
	readonly events?: RemoteInput<N, V, S, M, E, T>["events"];
	readonly ticks: NonNullable<DeclaredInput<N, V, S, M, E, T>["ticks"]> & {
		readonly [K in keyof T]: { readonly label: MessageData; readonly for?: TickFor };
	};
	readonly defaultTicks?: DefaultTicks<keyof T & string>;
	readonly makers?: Makers;
	readonly workspaces?: Workspaces;
	readonly stacking?: Stacking;
	readonly input?: I;
	readonly one?: OneThingDeclaration<Static<I>>;
};

/**
 * Declares kind `name` (`<plugin>.<kind>`): its members (`state`, `methods`, `events`; `name` is on every reference
 * and may not be declared), its `ticks` (each a label, whom it is for, and what it gives: members and other ticks),
 * its default ticks, who makes its things (`plugin` by default), in how many workspaces one may be linked (`many`),
 * how several combine (`all`), the make step's input (`obj({})`) and the plugin's one thing.
 */
export function defineThing<
	const N extends string,
	const V extends number,
	const T extends ChordTicks,
	const S extends States = Record<never, never>,
	const M extends Methods = Record<never, never>,
	const E extends Events = Record<never, never>,
	const I extends Schema = ReturnType<typeof obj<Record<never, never>>>,
>(name: N, declaration: Declaration<N, V, S, M, E, T, I>): ThingKind<ThingContract<N, V, S, M, E, T>, Static<I>> {
	return declareKind<N, V, T, S, M, E, I>(name, declaration, "one");
}

/** A kind of `family` sort as `defineThing` and `defineThingFamily` declare it: its contract and its data. */
export function declareKind<
	const N extends string,
	const V extends number,
	const T extends ChordTicks,
	const S extends States,
	const M extends Methods,
	const E extends Events,
	const I extends Schema,
>(
	name: N,
	declaration: Declaration<N, V, S, M, E, T, I>,
	family: KindInfo["family"],
): ThingKind<ThingContract<N, V, S, M, E, T>, Static<I>> {
	checkName(name, "a kind's name");
	// Declaration policy JavaScript callers can skip (the types refuse it): `name` is the things layer's, on every
	// reference.
	if (Object.hasOwn(declaration.state ?? {}, "name"))
		throw new Error(`${name}: "name" is on every reference, not declared`);
	const ticks: Readonly<Record<string, TickDeclaration>> = declaration.ticks;
	const contract = remote<N, typeof THING_PARAMS, V, WithName<S>, M, E, T, typeof ThingAdmission>(name, {
		version: declaration.version,
		params: THING_PARAMS,
		hostAddress: () => Server(),
		admission: ThingAdmission,
		// `name` added to the declared state (made here, not at the module's top: `/v1` is still loading while this
		// module's top level runs when it is imported first). The methods', events' and ticks' types keep their names
		// apart from it.
		state: { ...declaration.state, name: str() } as RemoteInput<N, V, S, M, E, T>["state"],
		methods: declaration.methods,
		events: declaration.events,
		// Chord's declaration takes each tick's label and gives; `for` is the things layer's.
		ticks: chordTicks(ticks) as NonNullable<RemoteInput<N, V, S, M, E, T>["ticks"]>,
	});
	return kindOf(contract, {
		name,
		contract,
		for: forOf(ticks, {}),
		defaultTicks: declaration.defaultTicks ?? {},
		makers: declaration.makers ?? "plugin",
		workspaces: declaration.workspaces ?? "many",
		stacking: declaration.stacking ?? "all",
		input: declaration.input ?? obj({}),
		one: declaration.one,
		family,
	});
}

/** The kind of `contract` with `info`, checked against the declaration policy; how its next version is made. */
export function kindOf<C extends Contract, I>(contract: C, info: KindInfo): ThingKind<C, I> {
	checkKind(info);
	return {
		name: info.name,
		contract,
		info,
		evolve<E extends Edits, const In extends Schema = never>(
			edit: (editor: EditorOf<C>) => E & KeepsName<C, E>,
			data: KindData<TickName<Next<C, E>>, In> = {},
		): ThingKind<Next<C, E>, [In] extends [never] ? I : Static<In>> {
			const next = evolve<C, E>(contract, edit);
			// The final contract keeps `name` where it had it; a retype is the types' to refuse (`KeepsName`), a tick
			// giving it `checkKind`'s, a method or event of its name Chord's ("already declared").
			if (memberNames(contract).state.includes("name") && !memberNames(next).state.includes("name")) {
				throw new Error(`${info.name}: "name" is on every reference: no edit removes it`);
			}
			return kindOf(next, {
				...info,
				...data,
				contract: next,
				for: forOf(Object.fromEntries(ticksOf(next).map(({ name }) => [name, {}])), {
					...carried(info.for, tickMapping(next, contract.version)),
					...data.for,
				}),
			});
		},
	};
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
 * contract's ticks give no `name`; every tick has a label and no reserved name; a tick gives only ticks whose `for`
 * covers its own (audience over Chord's closure: a people tick no agents-only tick, an `all` tick only `all` ones); a
 * party's default ticks are ticks for that party (`everyone` and `guests`: people; `agents`: agents); names hold no `/`
 * or `@`.
 */
export function checkKind(info: KindInfo): void {
	const ticks = ticksOf(info.contract);
	for (const { name, label, gives } of ticks) {
		checkName(name, `${info.name}: a tick's name`);
		if (label === undefined) throw new Error(`${info.name}.ticks.${name}: a tick needs a label`);
		if (gives.includes("name"))
			throw new Error(`${info.name}.ticks.${name}: "name" is on every reference, no tick gives it`);
		// Each of the contract's ticks has its `for` (`forOf`).
		const own = tickFor(info, name)!;
		for (const given of gives) {
			const of = tickFor(info, given);
			// A member given, not a tick: no audience of its own.
			if (of === undefined) continue;
			if (!covers(of, own)) {
				throw new Error(`${info.name}.ticks.${name}: gives "${given}", which is not for ${own}`);
			}
		}
	}
	const audiences = [
		["everyone", info.defaultTicks.everyone, "people"],
		["agents", info.defaultTicks.agents, "agents"],
		["guests", info.defaultTicks.guests, "people"],
	] as const;
	for (const [party, named, audience] of audiences) {
		for (const tick of named ?? []) {
			const of = tickFor(info, tick);
			if (of === undefined || !covers(of, audience)) {
				throw new Error(`${info.name}.defaultTicks.${party}: "${tick}" is no tick for ${party}`);
			}
		}
	}
}

/**
 * Whom `tick` of kind `info` is for; `undefined`: the kind's current version has no such tick (`for` names each of its
 * ticks and nothing else: `forOf` in `declareKind` and `Kind.evolve`).
 */
export function tickFor(info: KindInfo, tick: string): TickFor | undefined {
	return Object.hasOwn(info.for, tick) ? info.for[tick] : undefined;
}

/** Whether a tick for `given` may be given by (or to) one for `by`: `all` covers both audiences. */
export function covers(given: TickFor, by: TickFor | "people" | "agents"): boolean {
	return given === "all" || given === by;
}

/** Refuses a name with a `/` (Make ticks read `@make:<kind>/<familyMember>`) or the reserved `@`. */
export function checkName(name: string, what: string): void {
	if (name.includes("/") || name.includes(RESERVED)) throw new Error(`${what} "${name}" may hold no "/" or "@"`);
}
