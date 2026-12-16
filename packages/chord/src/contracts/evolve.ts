// Evolution: `evolve(previous, (e) => e...)` appends the next version of a history with structured edits.

import type { CachedData } from "./cached.ts";
import {
	type AdmissionData,
	type Contract,
	type ContractData,
	type ContractShape,
	type CurrentMembers,
	type CurrentTicks,
	contractData,
	createContract,
	type HostKeyed,
	type KeyedSnapshot,
	type Kind,
	type MemberKind,
	type MethodData,
	type NameKind,
	type QueriesData,
	type ShapeOf,
} from "./contract.ts";
import {
	type AmbiguousTicks,
	admissionData,
	type CheckedTick,
	checkKeys,
	checkMembers,
	checkTickNames,
	entriesOf,
	eventSnapshot,
	type GivenBy,
	type GivesAsLiteral,
	type IsUnion,
	keyedSnapshot,
	memberPath,
	readMethod,
	readTick,
	type TickDeclaration,
	type TicksOf,
} from "./declare.ts";
import { materialize } from "./fingerprint.ts";
import type { Change, CurrentStep, Increment, MembersShape, TicksShape } from "./history.ts";
import type { HostKind, KindShape } from "./host-kind.ts";
import { sameTicks } from "./images.ts";
import type { MessageData } from "./message.ts";
import type { OrderedData } from "./ordered.ts";
import type { Params } from "./params.ts";
import { Followed, Method, type Schema } from "./schema.ts";
import { type Snapshot, snapshotArguments, snapshotSchema } from "./snapshot.ts";
import { type DeclaredTick, recordGiven, type VersionTicks, versionTicks } from "./ticks.ts";

/** The names of a version's state members, methods and event members: what a tick may give besides ticks. */
type MemberNamesOf<V extends MembersShape> = keyof V["state"] | keyof V["methods"] | keyof NonNullable<V["events"]>;

/** What a tick edit of a version with members `V` and ticks `T` may name in `gives`. */
type GivableIn<V extends MembersShape, T extends TicksShape> = (MemberNamesOf<V> | keyof T) & string;

/** The edits of both kinds: state, methods and event members. Removing a member removes it from every tick's `gives`. */
interface MemberEditor<K extends Kind, V extends MembersShape, T extends TicksShape, C extends Change> {
	/** Type only: the members after the edits so far. */
	readonly "~members"?: V;
	/** Type only: the ticks after the edits so far. */
	readonly "~ticks"?: T;
	/** Type only: the changes made by the edits so far. */
	readonly "~changes"?: C;
	/**
	 * Changes state member `member`'s schema; `listOf(Row)` or `whileFollowed(schema)` makes it followed, a bare schema
	 * plain (ERNDL-1242: an edit, not a new base; an older consumer's version keeps the member as it was there).
	 */
	state<M extends keyof V["state"] & string, S extends Schema | Followed>(
		member: M,
		schema: S,
	): Editor<K, Put<V, "state", M, S>, T, C | [M, "state"]>;
	addState<const M extends string, S extends Schema | Followed>(
		member: M,
		schema: S,
	): Editor<K, Put<V, "state", M, S>, T, C | [M, "state"]>;
	removeState<M extends keyof V["state"] & string>(member: M): Editor<K, Drop<V, "state", M>, DropGiven<T, M>, C>;
	args<M extends keyof V["methods"] & string, A extends Schema>(
		member: M,
		args: A,
	): Editor<K, Put<V, "methods", M, Method<A, V["methods"][M]["result"]>>, T, C | [M, "args"]>;
	result<M extends keyof V["methods"] & string, R extends Schema>(
		member: M,
		result: R,
	): Editor<K, Put<V, "methods", M, Method<V["methods"][M]["args"], R>>, T, C | [M, "result"]>;
	method<M extends keyof V["methods"] & string, A extends Schema, R extends Schema>(
		member: M,
		args: A,
		result: R,
	): Editor<K, Put<V, "methods", M, Method<A, R>>, T, C | [M, "args" | "result"]>;
	addMethod<const M extends string, A extends Schema, R extends Schema>(
		member: M,
		args: A,
		result: R,
	): Editor<K, Put<V, "methods", M, Method<A, R>>, T, C | [M, "args" | "result"]>;
	removeMethod<M extends keyof V["methods"] & string>(member: M): Editor<K, Drop<V, "methods", M>, DropGiven<T, M>, C>;
	/** Changes event member `member`'s schema (an older consumer gets each value mapped, or is refused). */
	event<M extends EventNames<V> & string, S extends Schema>(
		member: M,
		schema: S,
	): Editor<K, PutEvent<V, M, S>, T, C | [M, "event"]>;
	addEvent<const M extends string, S extends Schema>(
		member: M,
		schema: S,
	): Editor<K, PutEvent<V, M, S>, T, C | [M, "event"]>;
	removeEvent<M extends EventNames<V> & string>(member: M): Editor<K, DropEvent<V, M>, DropGiven<T, M>, C>;
	/**
	 * Adds a group of new members at once, each as `addState`, `addMethod` and `addEvent` would, in that order and typed
	 * as they are: what a member group a kind spreads into a new declaration (a shared text's) is to an existing one.
	 * Other properties of `members` are not read. A new member is given by naming it in a tick edit of the same version.
	 */
	addMembers<const A extends AddedMembers>(members: A): Editor<K, PutMembers<V, A>, T, C | AddedChanges<A>>;
}

/** A group of new members (`addMembers`): state members, methods and event members, by name. */
type AddedMembers = {
	readonly state?: { readonly [member: string]: Schema | Followed };
	readonly methods?: { readonly [member: string]: Method };
	readonly events?: { readonly [member: string]: Schema };
};

/** The names of side `S` of the added members `A`. */
type AddedNames<A extends AddedMembers, S extends keyof AddedMembers> = keyof NonNullable<A[S]> & string;

/** The members with the added members `A` put on each side. */
type PutMembers<V extends MembersShape, A extends AddedMembers> = {
	[S in keyof V | "events"]: S extends "state" | "methods"
		? {
				[M in keyof V[S] | AddedNames<A, S>]: M extends AddedNames<A, S>
					? NonNullable<A[S]>[M]
					: V[S][M & keyof V[S]];
			}
		: S extends "events"
			? {
					[M in keyof NonNullable<V["events"]> | AddedNames<A, "events">]: M extends AddedNames<A, "events">
						? NonNullable<A["events"]>[M]
						: NonNullable<V["events"]>[M & keyof NonNullable<V["events"]>];
				}
			: V[S & keyof V];
};

/** The changes the added members `A` make: each as its single add records them. */
type AddedChanges<A extends AddedMembers> =
	| { [M in AddedNames<A, "state">]: [M, "state"] }[AddedNames<A, "state">]
	| { [M in AddedNames<A, "methods">]: [M, "args" | "result"] }[AddedNames<A, "methods">]
	| { [M in AddedNames<A, "events">]: [M, "event"] }[AddedNames<A, "events">];

/**
 * Edits of a remote contract: the member edits, its admission, and its ticks (D149). Tick edits compose in order;
 * whether a member is given by some tick never changes across a history (a new base), checked at the end of the version.
 */
interface RemoteEditor<V extends MembersShape, T extends TicksShape, C extends Change>
	extends MemberEditor<"remote", V, T, C> {
	/**
	 * Replaces the schema of the admission's data (slice 14 §2.5), or gives the contract one: the last edit of a
	 * version. The wire fingerprint is untouched; a reload rehearses the new factory only with a value of an equal
	 * admission schema.
	 */
	admission<S extends Schema>(schema: S): Edited<V, T, C> & { readonly "~admission"?: S };
	/**
	 * Adds tick `tick`, giving the members and ticks of `gives` (none: a tick of its own; a list the types know exactly,
	 * D183).
	 */
	addTick<const N extends string, const D extends TickDeclaration<GivableIn<V, T>>>(
		tick: N,
		declaration: D & NoInfer<CheckedTick<D, GivableIn<V, T>>>,
	): RemoteEditor<V, PutTick<T, N, GivenBy<D>>, C>;
	/** Removes tick `tick`: data naming it at an older version counts for nothing (`tickMapping` maps it to none). */
	removeTick<N extends keyof T & string>(tick: N): RemoteEditor<V, DropGiven<Omit<T, N>, N>, C>;
	/** Renames tick `from` to `to` (the same label and gives); ticks that gave `from` give `to`. */
	renameTick<F extends keyof T & string, const To extends string>(
		from: F,
		to: To,
	): RemoteEditor<V, RenameTick<T, F, To>, C>;
	/** Changes tick `tick`'s label (a message) without changing what it gives (a change with `gives` is the next one). */
	changeTick<N extends keyof T & string>(
		tick: N,
		change: { readonly label: MessageData; readonly gives?: undefined },
	): RemoteEditor<V, T, C>;
	/** Changes what tick `tick` gives, and optionally its label (a declared label is replaced, never dropped). */
	changeTick<
		N extends keyof T & string,
		const D extends { readonly label?: MessageData; readonly gives: readonly GivableIn<V, T>[] },
	>(tick: N, change: D & NoInfer<CheckedTick<D, GivableIn<V, T>>>): RemoteEditor<V, PutTick<T, N, GivenBy<D>>, C>;
	/**
	 * Splits tick `from` into the new ticks of `targets` (at least two, named unlike every member and tick): data naming
	 * `from` at an older version names all of them (`tickMapping`), and ticks that gave `from` give all of them. A target
	 * gives members, the other ticks and its sibling targets.
	 */
	splitTick<F extends keyof T & string, const S extends { readonly [tick: string]: TickDeclaration }>(
		from: F,
		targets: S & NoInfer<SplitTargets<S, Exclude<GivableIn<V, T>, F>, GivableIn<V, T>>>,
	): RemoteEditor<V, SplitTick<T, F, S>, C>;
}

/** What an editor says of its edits in the types: the members and ticks after them and the changes they made. */
type Edited<V extends MembersShape, T extends TicksShape, C extends Change> = {
	readonly "~members"?: V;
	readonly "~ticks"?: T;
	readonly "~changes"?: C;
};

/** Edits of a local contract: the member edits, and keyed members. */
interface LocalEditor<V extends MembersShape, T extends TicksShape, C extends Change>
	extends MemberEditor<"local", V, T, C> {
	/**
	 * Changes keyed member `member`'s schema, keyed by string or by addresses of `key` (slice 7b: an older consumer reads
	 * each key mapped, or is refused; a changed key kind only refused).
	 */
	keyed<M extends KeyedNames<V> & string, S extends Schema>(
		member: M,
		schema: S,
	): LocalEditor<PutKeyed<V, M, S>, T, C | [M, "keyed"]>;
	keyed<M extends KeyedNames<V> & string, S extends Schema, N extends string, P extends Params>(
		member: M,
		schema: S,
		key: HostKind<N, P>,
	): LocalEditor<PutKeyed<V, M, HostKeyed<S, HostKind<N, P>>>, T, C | [M, "keyed"]>;
	addKeyed<const M extends string, S extends Schema>(
		member: M,
		schema: S,
	): LocalEditor<PutKeyed<V, M, S>, T, C | [M, "keyed"]>;
	addKeyed<const M extends string, S extends Schema, N extends string, P extends Params>(
		member: M,
		schema: S,
		key: HostKind<N, P>,
	): LocalEditor<PutKeyed<V, M, HostKeyed<S, HostKind<N, P>>>, T, C | [M, "keyed"]>;
	removeKeyed<M extends KeyedNames<V> & string>(member: M): LocalEditor<DropKeyed<V, M>, T, C>;
}

/** The ticks with tick `N` set to give `G`. */
type PutTick<T extends TicksShape, N extends string, G> = {
	readonly [K in keyof T | N]: K extends N ? { readonly gives: readonly G[] } : T[K & keyof T];
};

/** The ticks without `M` in any `gives` (a removed member or tick). */
type DropGiven<T extends TicksShape, M> = {
	readonly [K in keyof T]: { readonly gives: readonly Exclude<T[K]["gives"][number], M>[] };
};

/** `G`, with `From` replaced by `To`. */
type Swap<G, From, To> = G extends From ? To : G;

/** The ticks with tick `F` renamed to `To`, in every `gives` too. */
type RenameTick<T extends TicksShape, F extends string, To extends string> = {
	readonly [K in keyof T as K extends F ? To : K]: { readonly gives: readonly Swap<T[K]["gives"][number], F, To>[] };
};

/**
 * Split targets `S` checked in the types: each named unlike the names `Taken`, giving only names of `Givable` and its
 * sibling targets; a union of target tables is refused (D183).
 */
type SplitTargets<S, Givable extends string, Taken> = IsUnion<S> extends true
	? AmbiguousTicks<GivesAsLiteral>
	: { readonly [K in keyof S]: K extends Taken ? never : CheckedTick<S[K], Givable | (keyof S & string)> };

/** The ticks with tick `F` split into the ticks of `S`: every `gives` naming `F` names all of them. */
type SplitTick<T extends TicksShape, F extends string, S extends { readonly [tick: string]: TickDeclaration }> = {
	readonly [K in Exclude<keyof T, F>]: { readonly gives: readonly Swap<T[K]["gives"][number], F, keyof S & string>[] };
} & TicksOf<S>;

/** The event member names. */
type EventNames<V extends MembersShape> = keyof NonNullable<V["events"]>;

/** The members with event member `M` set to `T`. */
type PutEvent<V extends MembersShape, M extends string, T> = {
	[S in keyof V | "events"]: S extends "events"
		? { [K in keyof NonNullable<V["events"]> | M]: K extends M ? T : NonNullable<V["events"]>[K] }
		: V[S & keyof V];
};

/** The members without event member `M`. */
type DropEvent<V extends MembersShape, M extends string> = {
	[S in keyof V]: S extends "events" ? Omit<NonNullable<V["events"]>, M> : V[S];
};

/** The keyed member names. */
type KeyedNames<V extends MembersShape> = keyof NonNullable<V["keyed"]>;

/** The members with keyed member `M` set to `T`. */
type PutKeyed<V extends MembersShape, M extends string, T> = {
	[S in keyof V | "keyed"]: S extends "keyed"
		? { [K in keyof NonNullable<V["keyed"]> | M]: K extends M ? T : NonNullable<V["keyed"]>[K] }
		: V[S & keyof V];
};

/** The members without keyed member `M`. */
type DropKeyed<V extends MembersShape, M extends string> = {
	[S in keyof V]: S extends "keyed" ? Omit<NonNullable<V["keyed"]>, M> : V[S];
};

type Editor<K extends Kind, V extends MembersShape, T extends TicksShape, C extends Change> = K extends "remote"
	? RemoteEditor<V, T, C>
	: LocalEditor<V, T, C>;

type EditorOf<C extends Contract> = Editor<ShapeOf<C>["kind"], CurrentMembers<C>, CurrentTicks<C>, never>;

/** The members with member `M` of `Side` set to `T`. */
type Put<V extends MembersShape, Side extends EditedSide, M extends string, T> = {
	[S in keyof V]: S extends Side ? { [K in keyof V[S] | M]: K extends M ? T : V[S][K] } : V[S];
};

/** The members without member `M` of `Side`. */
type Drop<V extends MembersShape, Side extends EditedSide, M extends string> = {
	[S in keyof V]: S extends Side ? Omit<V[S], M> : V[S];
};

/** The sides `Put` and `Drop` edit (keyed and event members have their own). */
type EditedSide = "state" | "methods";

type Evolved<S extends ContractShape, E extends Edited<MembersShape, TicksShape, Change>> = {
	kind: S["kind"];
	name: S["name"];
	params: S["params"];
	history: [
		...S["history"],
		{
			version: Increment<CurrentStep<S["history"]>["version"]>;
			members: NonNullable<E["~members"]>;
			ticks: NonNullable<E["~ticks"]>;
			changes: NonNullable<E["~changes"]>;
		},
	];
} & ("~admission" extends keyof E
	? { admission: NonNullable<E["~admission"]> }
	: S extends { readonly admission: infer A extends Schema }
		? { admission: A }
		: unknown);

/**
 * Appends the next version (`previous.version + 1`) with the edits `edit` makes; `edit` must return the editor it was
 * given. Params, and whether a member is given by some tick, never change: a change to either is a new history base
 * (slice 15 §1.1, D153).
 */
export function evolve<C extends Contract, E extends Edited<MembersShape, TicksShape, Change>>(
	previous: C,
	edit: (editor: EditorOf<C>) => E,
): Contract<Evolved<ShapeOf<C>, E>> {
	const draft = new Draft(contractData(previous));
	// The editor interfaces track the edits in the types; at runtime every edit returns the same editor.
	editWith(draft as unknown as EditorOf<C>, edit, `${draft.path}: evolve`);
	return createContract(draft.next());
}

/**
 * Runs `edit` on `editor` (contracts' and tables' rule): an edit returning anything but the editor it was given throws
 * (`what` names the call).
 */
export function editWith<E>(editor: E, edit: (editor: E) => unknown, what: string): void {
	if (edit(editor) !== editor) throw new Error(`${what} must return the editor it was given`);
}

/** The next version under construction, and the editor of both kinds. Every edit is checked as it is made. */
class Draft {
	readonly kind: Kind;
	readonly path: string;
	readonly #data: ContractData;
	readonly #version: number;
	/**
	 * Its members; `queries`, ordered and `cached` members are carried over as they are: no edit changes one yet (slice
	 * 14's carry-over, ERNDL-1318).
	 */
	readonly #members: {
		readonly state: Map<string, Snapshot>;
		readonly methods: Map<string, MethodData>;
		readonly keyed: Map<string, KeyedSnapshot>;
		readonly events: Map<string, Snapshot>;
		readonly queries: ReadonlyMap<string, QueriesData>;
		readonly ordered: ReadonlyMap<string, OrderedData>;
		readonly cached: ReadonlyMap<string, CachedData>;
	};
	/** Its ticks as declared (a remote contract's). */
	readonly #ticks: Map<string, DeclaredTick>;
	/** The previous version's ticks mapped to the draft's, edit by edit (the version's `tickStep`). */
	readonly #images: Map<string, readonly string[]>;
	readonly #followed: Set<string>;
	readonly #kinds: Map<string, NameKind>;
	readonly #changes: Change[] = [];
	/** The admission of the next version: the previous one's unless `admission(schema)` replaced it. */
	#admission: AdmissionData | undefined;

	constructor(data: ContractData) {
		const current = data.versions.at(-1)!;
		const { state, methods, keyed, events, queries, ordered, cached } = current.members;
		this.kind = data.kind;
		this.#data = data;
		this.#version = current.version + 1;
		this.path = `${data.name} v${this.#version}`;
		this.#members = {
			state: new Map(state),
			methods: new Map(methods),
			keyed: new Map(keyed),
			events: new Map(events),
			queries,
			ordered,
			cached,
		};
		this.#ticks = new Map(current.ticks.map(({ name, label, gives }) => [name, { label, gives }]));
		this.#images = new Map(sameTicks(current.ticks));
		this.#followed = new Set(current.followed);
		this.#kinds = new Map(data.kinds);
		this.#admission = data.admission;
	}

	admission(schema: Schema): object {
		if (this.kind === "local") throw new Error(`${this.path}.admission: only a remote contract has an admission`);
		this.#admission = admissionData(schema, `${this.path}.admission`);
		return this;
	}

	state(member: string, schema: Schema | Followed): object {
		if (!this.#members.state.has(member)) throw new Error(`${this.#path(member, "state")}: no such state member`);
		return this.#putState(member, schema);
	}

	addState(member: string, schema: Schema | Followed): object {
		this.#refuseDeclared(member, this.#path(member, "state"));
		return this.#putState(member, schema);
	}

	removeState(member: string): object {
		if (!this.#members.state.delete(member)) throw new Error(`${this.#path(member, "state")}: no such state member`);
		this.#followed.delete(member);
		return this.#ungiven(member);
	}

	args(member: string, args: Schema): object {
		return this.#changeMethod(member, args, undefined);
	}

	result(member: string, result: Schema): object {
		return this.#changeMethod(member, undefined, result);
	}

	method(member: string, args: Schema, result: Schema): object {
		return this.#changeMethod(member, args, result);
	}

	addMethod(member: string, args: Schema, result: Schema): object {
		const path = this.#path(member, "method");
		this.#refuseDeclared(member, path);
		this.#members.methods.set(member, readMethod(new Method(args, result), path));
		this.#changes.push([member, "args"], [member, "result"]);
		return this.#checked();
	}

	removeMethod(member: string): object {
		if (!this.#members.methods.delete(member)) throw new Error(`${this.path}: no method "${member}"`);
		return this.#ungiven(member);
	}

	keyed(member: string, schema: Schema, key?: KindShape): object {
		if (!this.#members.keyed.has(member)) throw new Error(`${this.#path(member, "keyed")}: no such keyed member`);
		return this.#putKeyed(member, schema, key);
	}

	addKeyed(member: string, schema: Schema, key?: KindShape): object {
		this.#refuseDeclared(member, this.#path(member, "keyed"));
		return this.#putKeyed(member, schema, key);
	}

	removeKeyed(member: string): object {
		if (!this.#members.keyed.delete(member)) throw new Error(`${this.#path(member, "keyed")}: no such keyed member`);
		return this;
	}

	event(member: string, schema: Schema): object {
		if (!this.#members.events.has(member)) throw new Error(`${this.#path(member, "event")}: no such event member`);
		return this.#putEvent(member, schema);
	}

	addEvent(member: string, schema: Schema): object {
		this.#refuseDeclared(member, this.#path(member, "event"));
		return this.#putEvent(member, schema);
	}

	removeEvent(member: string): object {
		if (!this.#members.events.delete(member)) throw new Error(`${this.#path(member, "event")}: no such event member`);
		return this.#ungiven(member);
	}

	addMembers(members: AddedMembers): object {
		for (const [member, schema] of Object.entries(members.state ?? {})) this.addState(member, schema);
		for (const [member, method] of Object.entries(members.methods ?? {}))
			this.addMethod(member, method.args, method.result);
		for (const [member, schema] of Object.entries(members.events ?? {})) this.addEvent(member, schema);
		return this;
	}

	addTick(tick: string, declaration: unknown): object {
		const path = this.#tickPath(tick);
		this.#newTick(tick, path);
		this.#ticks.set(tick, readTick(declaration, path));
		return this;
	}

	removeTick(tick: string): object {
		this.#tick(tick);
		this.#ticks.delete(tick);
		return this.#replaceTick(tick, NO_NAMES);
	}

	renameTick(from: string, to: string): object {
		const declared = this.#tick(from);
		this.#newTick(to, this.#tickPath(to));
		this.#ticks.delete(from);
		this.#ticks.set(to, declared);
		return this.#replaceTick(from, [to]);
	}

	changeTick(tick: string, change: unknown): object {
		const declared = this.#tick(tick);
		const path = this.#tickPath(tick);
		checkKeys(change, ["label", "gives"], path);
		const { label, gives } = change as { readonly label?: unknown; readonly gives?: unknown };
		// Only an omitted field keeps its value; a supplied one is read as a declaration's (`null` is refused).
		const changed = {
			label: label === undefined ? declared.label : label,
			gives: gives === undefined ? declared.gives : gives,
		};
		this.#ticks.set(tick, readTick(changed, path));
		return this;
	}

	splitTick(from: string, targets: unknown): object {
		this.#tick(from);
		const declared = entriesOf(targets, `${this.#tickPath(from)}: splitTick's targets`);
		if (declared.length < 2) {
			throw new Error(`${this.#tickPath(from)}: a split names at least two new ticks (one is renameTick)`);
		}
		// The targets first: one named like `from` is refused as declared (new names only).
		for (const [tick, declaration] of declared) {
			const path = this.#tickPath(tick);
			this.#newTick(tick, path);
			this.#ticks.set(tick, readTick(declaration, path));
		}
		this.#ticks.delete(from);
		return this.#replaceTick(
			from,
			declared.map(([tick]) => tick),
		);
	}

	/**
	 * The contract data with this version appended: its ticks checked against its members (names, cycles), whether
	 * each member is given unchanged across the history (a remote contract's; a local one has no ticks), and the step
	 * from the previous version's ticks (none when the edits changed no tick name: older images then carry over as they
	 * are).
	 */
	next(): ContractData {
		const { kind, params, versions } = this.#data;
		const declared = versionTicks(this.#ticks, this.#members, `${this.path}.ticks`);
		const given =
			kind === "local"
				? this.#data.given
				: recordGiven(this.#data.given, this.#members, declared.grantable, this.path);
		const ticks = this.#namesKept(declared) ? declared : { ...declared, step: this.#images };
		const version = materialize(kind, params, this.#version, this.#members, this.#followed, ticks, this.#changes);
		return { ...this.#data, versions: [...versions, version], kinds: this.#kinds, admission: this.#admission, given };
	}

	/** Whether the draft keeps the previous version's tick names: none added, removed, renamed or split. */
	#namesKept({ ticks }: VersionTicks): boolean {
		if (ticks.length !== this.#images.size) return false;
		for (const [tick, now] of this.#images) if (now.length !== 1 || now[0] !== tick) return false;
		return true;
	}

	/** The declared tick `tick`; one the draft lacks is refused. */
	#tick(tick: string): DeclaredTick {
		if (this.kind === "local") throw new Error(`${this.path}: only a remote contract has ticks`);
		const declared = this.#ticks.get(tick);
		if (declared === undefined) throw new Error(`${this.#tickPath(tick)}: no such tick`);
		return declared;
	}

	/** Refuses `tick` as a new tick's name: a local contract's, one declared now, a member's (ever) or a reserved one. */
	#newTick(tick: string, path: string): void {
		if (this.kind === "local") throw new Error(`${this.path}: only a remote contract has ticks`);
		this.#refuseDeclared(tick, path);
		checkTickNames([tick], this.#kinds, () => path);
	}

	/** `tick` is gone or became `now`: every `gives` naming it names `now`, and so do the previous ticks' images. */
	#replaceTick(tick: string, now: readonly string[]): object {
		for (const [name, declared] of this.#ticks) {
			if (!declared.gives.includes(tick)) continue;
			// A set: a name `now` holds may be given already (a JavaScript caller named it before it was a tick).
			const gives = [...new Set([...declared.gives.filter((given) => given !== tick), ...now])].sort();
			this.#ticks.set(name, { label: declared.label, gives });
		}
		for (const [old, images] of this.#images) {
			if (images.includes(tick))
				this.#images.set(
					old,
					images.flatMap((image) => (image === tick ? now : [image])),
				);
		}
		return this;
	}

	/** Removed member `member` leaves every tick's `gives`. */
	#ungiven(member: string): object {
		for (const [name, declared] of this.#ticks) {
			if (declared.gives.includes(member)) {
				this.#ticks.set(name, { label: declared.label, gives: declared.gives.filter((given) => given !== member) });
			}
		}
		return this;
	}

	/** Sets state member `member`'s schema, followed when `declared` is `listOf`/`whileFollowed` (else plain). */
	#putState(member: string, declared: Schema | Followed): object {
		const schema = declared instanceof Followed ? declared.schema : declared;
		if (declared instanceof Followed) this.#followed.add(member);
		else this.#followed.delete(member);
		this.#members.state.set(member, snapshotSchema(schema, this.#path(member, "state")));
		this.#changes.push([member, "state"]);
		return this.#checked();
	}

	#putEvent(member: string, schema: Schema): object {
		this.#members.events.set(member, eventSnapshot(schema, this.#path(member, "event")));
		this.#changes.push([member, "event"]);
		return this.#checked();
	}

	#putKeyed(member: string, schema: Schema, key: KindShape | undefined): object {
		if (this.kind === "remote")
			throw new Error(`${this.#path(member, "keyed")}: keyed members are only in local contracts`);
		this.#members.keyed.set(member, keyedSnapshot(schema, key, this.#path(member, "keyed")));
		this.#changes.push([member, "keyed"]);
		return this.#checked();
	}

	/** Changes the given sides of a method. */
	#changeMethod(member: string, args: Schema | undefined, result: Schema | undefined): object {
		const old = this.#members.methods.get(member);
		if (old === undefined) throw new Error(`${this.path}: no method "${member}"`);
		const path = this.#path(member, "method");
		const newArgs = args === undefined ? undefined : snapshotArguments(args, `${path}.args`);
		const newResult = result === undefined ? undefined : snapshotSchema(result, `${path}.result`);
		this.#members.methods.set(member, { args: newArgs ?? old.args, result: newResult ?? old.result });
		if (newArgs !== undefined) this.#changes.push([member, "args"]);
		if (newResult !== undefined) this.#changes.push([member, "result"]);
		return this.#checked();
	}

	/** Refuses `name` for a new member or tick when a member or tick of the draft has it. */
	#refuseDeclared(name: string, path: string): void {
		const declared = Object.values(this.#members);
		if (declared.some((members) => members.has(name)) || this.#ticks.has(name)) {
			throw new Error(`${path}: already declared`);
		}
	}

	#path(member: string, kind: MemberKind): string {
		return memberPath(this.path, this.kind, member, kind);
	}

	#tickPath(tick: string): string {
		return `${this.path}.ticks.${tick}`;
	}

	/** A member's kind never changes, also not after a removal, and a name is a member or a tick (D149). */
	#checked(): object {
		checkMembers(this.#members, this.#kinds, (member, kind) => this.#path(member, kind));
		return this;
	}
}

const NO_NAMES: readonly string[] = [];
