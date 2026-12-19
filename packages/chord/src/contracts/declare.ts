// Declarations: `remote(...)` and `local(...)`, the checks every declared version passes, and the reading of
// untyped declaration input. A member is state, a method, a keyed member (local only) or an event; a remote contract
// declares ticks (D149), which give its members and other ticks.

import { type CachedData, CachedMember } from "./cached.ts";
import type { AdmissionData, HostKeyed, KeyedSnapshot, MembersData, NameKind, QueriesData } from "./contract.ts";
import {
	type Contract,
	createContract,
	type HostAddress,
	type Kind,
	type MemberKind,
	type MethodData,
} from "./contract.ts";
import { fingerprintOf, materialize } from "./fingerprint.ts";
import type { StateDeclaration } from "./history.ts";
import { type Address, type KindShape, kindParams } from "./host-kind.ts";
import { isMessageData, type MessageData } from "./message.ts";
import { checkName } from "./names.ts";
import { type OrderedData, OrderedMember } from "./ordered.ts";
import { type Params, type RequiredFields, readParams } from "./params.ts";
import { EventDeclaration, Followed, KeyedMember, Method, QueriesMember, type Schema, type Static } from "./schema.ts";
import { type Snapshot, snapshotArguments, snapshotSchema } from "./snapshot.ts";
import { type DeclaredTick, recordGiven, versionTicks } from "./ticks.ts";

type StateDeclarations = { readonly [member: string]: StateDeclaration };

type MethodDeclarations = { readonly [member: string]: Method };

type EventDeclarations = { readonly [member: string]: Schema };

/**
 * A tick as a contract declares it (D149): its label, a message the access UI renders (optional in Chord), and the
 * members and ticks it gives, named from `G`; without `gives` it is a tick of its own (a right that is no member).
 */
export type TickDeclaration<G extends string = string> = {
	readonly label?: MessageData;
	readonly gives?: readonly G[];
};

type TickDeclarations = { readonly [tick: string]: TickDeclaration };

/** The ticks of a declaration as a contract's history has them: what each gives (checked by `CheckedTick`). */
export type TicksOf<T extends TickDeclarations> = {
	readonly [K in keyof T]: { readonly gives: readonly GivenBy<T[K]>[] };
};

/** The names tick declaration `D` gives: its `gives` list's, none without one (or with `undefined`). */
export type GivenBy<D> = D extends { readonly gives: readonly (infer G extends string)[] } ? G : never;

/**
 * Ticks `T` checked in the types: each named unlike every member, giving only members (`Members`) and ticks; a union
 * of tick tables is refused (D183).
 */
type CheckedTicks<T, Members> = IsUnion<T> extends true
	? AmbiguousTicks<GivesAsLiteral>
	: {
			readonly [K in keyof T]: K extends keyof Members
				? never
				: CheckedTick<T[K], (keyof Members | keyof T) & string>;
		};

/**
 * What a union of tick tables is checked against (D183): each table may give other members, and a check per table
 * (a mapped type distributes over the union) would accept each; every tick's `gives` is `Hint`, the fix (a type
 * parameter, so TypeScript prints the guidance in the error instead of the alias's name).
 */
export type AmbiguousTicks<Hint extends string> = {
	readonly [tick: string]: { readonly label?: MessageData; readonly gives: Hint };
};

/**
 * Tick declaration `D` checked in the types (D183): a `TickDeclaration` over the names it may give when the types know
 * exactly what it gives (no `gives`, `undefined`, or a literal tuple), else a `gives` that names the fix. An optional or
 * widened `gives` could hold any of its names at runtime, and a provider must return a builder exactly for the members
 * a tick gives.
 */
export type CheckedTick<D, Givable extends string> = GivesKnown<D> extends true
	? TickDeclaration<Givable>
	: { readonly label?: MessageData; readonly gives: GivesAsLiteral };

/**
 * Whether the types know exactly what tick declaration `D` gives: no `gives`, `undefined`, or a literal tuple; never a
 * union of declarations, whose alternatives may give different members.
 */
type GivesKnown<D> = IsUnion<D> extends true
	? false
	: "gives" extends keyof D
		? D extends { readonly gives: infer L extends readonly string[] }
			? Known<L>
			: D extends { readonly gives?: undefined }
				? true
				: false
		: true;

/**
 * Whether list type `L` says exactly which names it holds: a tuple each of whose slots is one name, or a list of none;
 * not a union of tuples, nor a slot that may be one of several names (`[choose(flag)] as const`).
 */
type Known<L extends readonly string[]> = IsUnion<L> extends true
	? false
	: number extends L["length"]
		? [L[number]] extends [never]
			? true
			: false
		: true extends { [K in keyof L]: IsUnion<L[K]> }[number]
			? false
			: true;

/** Whether `T` is a union of two or more types, also when one alternative is assignable to another. */
export type IsUnion<T> = true extends Alternatives<T> ? true : false;

/** For each alternative of `T`, whether `T` holds more than it: `true` for some alternative of every union. */
type Alternatives<T, All = T> = [T] extends [never]
	? false
	: T extends unknown
		? [All] extends [T]
			? false
			: true
		: never;

/** What a `gives` the types cannot read is told (D183). */
export type GivesAsLiteral =
	"declare gives as a literal tuple: inline, as const, or as const satisfies TickDeclaration<...>";

type LocalMembers<M extends { readonly [member: string]: LocalMember }> = {
	// A followed member is told apart first: its declaration wraps a schema as `event(...)`'s does.
	state: {
		[K in keyof M as M[K] extends Followed ? K : M[K] extends Marker ? never : K]: M[K] extends Followed
			? M[K]
			: Exclude<M[K], Marker>;
	};
	methods: { [K in keyof M as M[K] extends Method ? K : never]: Extract<M[K], Method> };
	keyed: { [K in keyof M as M[K] extends KeyedMember ? K : never]: SchemaOf<M[K]> };
	// An ordered member's declaration wraps a schema as `event(...)`'s does: told apart first, as a followed one.
	events: {
		[K in keyof M as M[K] extends Followed | OrderedMember
			? never
			: M[K] extends EventDeclaration
				? K
				: never]: EventSchemaOf<M[K]>;
	};
	queries: { [K in keyof M as M[K] extends QueriesMember ? K : never]: Extract<M[K], QueriesMember> };
	ordered: { [K in keyof M as M[K] extends OrderedMember ? K : never]: Extract<M[K], OrderedMember> };
	cached: { [K in keyof M as M[K] extends CachedMember ? K : never]: Extract<M[K], CachedMember> };
};

/**
 * A local contract's member: a state schema (possibly `listOf`/`whileFollowed`), `method(...)`, `keyed(schema)`,
 * `event(schema)`, `queries(...)`, `ordered(...)` or `cached(...)`.
 */
type LocalMember = Schema | Followed | Marker;

/** The local members that are no state schema. */
type Marker = Method | KeyedMember | EventDeclaration | QueriesMember | OrderedMember | CachedMember;

type EventSchemaOf<M> = M extends EventDeclaration<infer S> ? S : never;

type SchemaOf<M> = M extends KeyedMember<infer S, infer K> ? (K extends KindShape ? HostKeyed<S, K> : S) : never;

/**
 * D11, D149: a name is one member or one tick of a remote contract, never two; state and event members are schemas
 * (keyed, `queries` and `event(...)` members are only in local contracts).
 */
type Distinct<D, Others> = { [M in keyof D]: M extends keyof Others ? never : D[M] };

/**
 * Declares a remote contract: one shape for every caller (slice 15 §1). Its state, methods and events, and its `ticks`
 * (D149): what an admission may grant, each giving members and other ticks; a member some tick gives exists for a
 * caller only if a granted tick gives it, a member no tick gives is there for everyone admitted. Optionally its
 * `admission`: the schema of the data its provider reads about a caller before the factory runs.
 */
export function remote<
	const N extends string,
	const P extends Params,
	const V extends number,
	const S extends StateDeclarations = Record<never, never>,
	const M extends MethodDeclarations = Record<never, never>,
	const E extends EventDeclarations = Record<never, never>,
	const T extends TickDeclarations = Record<never, never>,
	A extends Schema = never,
>(
	name: N,
	declaration: {
		readonly version: V;
		readonly params: P & NoInfer<RequiredFields<P>>;
		/** The address of the host serving an object for these params; never part of the fingerprint. */
		readonly hostAddress: (params: { [F in keyof P]: Static<P[F]> }) => Address;
		/**
		 * The schema of the data the type's admission hands its factory besides `granted` (an `obj(...)`): small, about
		 * the caller (a mode, a role). Never part of the fingerprint, never validated at runtime.
		 */
		readonly admission?: A;
		readonly state?: S & NoInfer<Distinct<S, M & E & T>>;
		readonly methods?: M & NoInfer<Distinct<M, S & E & T>>;
		readonly events?: E & NoInfer<Distinct<E, S & M & T>>;
		/**
		 * What an admission may grant: per tick its `label` (a message, `messages.message("tickWrite")` of the plugin's
		 * `defineMessages`, which the access UI renders in the viewer's language; never part of the fingerprint) and
		 * `gives`, the members and ticks it gives (none: a tick of its own).
		 */
		readonly ticks?: T & NoInfer<CheckedTicks<T, S & M & E>>;
	},
): Contract<
	{
		kind: "remote";
		name: N;
		params: P;
		history: [{ version: `${V}`; members: { state: S; methods: M; events: E }; ticks: TicksOf<T>; changes: never }];
	} & ([A] extends [never] ? unknown : { admission: A })
> {
	// Declaration policy: JavaScript callers reach every check below.
	checkName(name, "A contract name");
	checkKeys(declaration, REMOTE_KEYS, name);
	const { hostAddress } = declaration;
	if (typeof hostAddress !== "function") throw new Error(`${name}.hostAddress: expected a function of the params`);
	const { members, followed } = readRemoteMembers(declaration, name);
	const ticks = new Map(
		entriesOf(declaration.ticks ?? {}, `${name}.ticks`).map(
			([tick, value]) => [tick, readTick(value, `${name}.ticks.${tick}`)] as const,
		),
	);
	const { admission } = declaration;
	const admitted = admission === undefined ? undefined : admissionData(admission, `${name}.admission`);
	// The host address gets the checked params of this contract.
	const base = { kind: "remote", name, hostAddress: hostAddress as HostAddress, admission: admitted } as const;
	return declare(base, declaration, members, followed, ticks);
}

const REMOTE_KEYS = ["version", "params", "hostAddress", "admission", "state", "methods", "events", "ticks"];

/**
 * One tick's declaration (declaration policy): `label` absent or a message as data, `gives` absent or a list of names,
 * each once; `gives` sorted (the normal form's order).
 */
export function readTick(value: unknown, path: string): DeclaredTick {
	checkKeys(value, ["label", "gives"], path);
	const { label, gives } = value as { readonly label?: unknown; readonly gives?: unknown };
	if (label !== undefined && !isMessageData(label)) {
		throw new Error(`${path}.label: expected a message ({ namespace, key, params })`);
	}
	if (gives === undefined) return { label, gives: NO_NAMES };
	if (!Array.isArray(gives) || gives.some((name) => typeof name !== "string")) {
		throw new Error(`${path}.gives: expected a list of member and tick names`);
	}
	const names: string[] = [...gives].sort();
	for (let index = 1; index < names.length; index++) {
		if (names[index] === names[index - 1]) throw new Error(`${path}.gives: "${names[index]}" is named twice`);
	}
	return { label, gives: names };
}

const NO_NAMES: readonly string[] = [];

/** A remote declaration's members as snapshots, and which state members are followed. */
function readRemoteMembers(
	declaration: { readonly state?: unknown; readonly methods?: unknown; readonly events?: unknown },
	name: string,
): { readonly members: MembersData; readonly followed: ReadonlySet<string> } {
	const followed = new Set<string>();
	const state = entriesOf(declaration.state ?? {}, `${name}.state`).map(([member, value]) => {
		const path = `${name}.state.${member}`;
		const schema = unfollowed(value, member, followed);
		if (schema instanceof Method) throw new Error(`${path}: a method belongs in methods`);
		if (schema instanceof KeyedMember) throw new Error(`${path}: keyed members are only in local contracts`);
		if (schema instanceof EventDeclaration) throw new Error(`${path}: an event belongs in events`);
		if (schema instanceof QueriesMember) throw new Error(`${path}: queries members are only in local contracts`);
		if (schema instanceof OrderedMember) throw new Error(`${path}: ordered members are only in local contracts`);
		if (schema instanceof CachedMember) throw new Error(`${path}: cached members are only in local contracts`);
		return [member, snapshotSchema(schema, path)] as const;
	});
	const methods = entriesOf(declaration.methods ?? {}, `${name}.methods`).map(([member, method]) => {
		if (!(method instanceof Method)) throw new Error(`${name}.methods.${member}: expected method(...)`);
		return [member, readMethod(method, `${name}.methods.${member}`)] as const;
	});
	const events = entriesOf(declaration.events ?? {}, `${name}.events`).map(([member, schema]) => {
		if (
			schema instanceof Method ||
			schema instanceof KeyedMember ||
			schema instanceof EventDeclaration ||
			schema instanceof OrderedMember ||
			schema instanceof CachedMember
		) {
			throw new Error(`${name}.events.${member}: expected the schema of the event's values`);
		}
		return [member, eventSnapshot(schema, `${name}.events.${member}`)] as const;
	});
	const members = {
		state: new Map(state),
		methods: new Map(methods),
		keyed: new Map(),
		events: new Map(events),
		queries: new Map(),
		ordered: new Map(),
		cached: new Map(),
	};
	return { members, followed };
}

/** A state member's schema without its `listOf`/`whileFollowed` mark, which `followed` records. */
function unfollowed(value: unknown, member: string, followed: Set<string>): unknown {
	if (!(value instanceof Followed)) return value;
	followed.add(member);
	return value.schema;
}

/**
 * An admission schema as a snapshot, with its fingerprint. Declaration policy: JSON only (no `bytes()` leaf), an
 * object whose fields are the admitted data (`granted` is Chord's, slice 15 §1.2).
 */
export function admissionData(schema: unknown, path: string): AdmissionData {
	const snapshot = snapshotSchema(schema, path);
	if (snapshot.bytes) throw new Error(`${path}: an admission's value is JSON only (no bytes())`);
	// A schema's normal form is an object of keywords.
	const normal = snapshot.normal as {
		readonly type?: unknown;
		readonly properties?: { readonly [field: string]: unknown };
	};
	if (normal.type !== "object") throw new Error(`${path}: an admission's data is an obj(...)`);
	if (normal.properties !== undefined && Object.hasOwn(normal.properties, "granted")) {
		throw new Error(`${path}: "granted" is Chord's: the admitted data has no field of that name`);
	}
	return { schema: snapshot, fingerprint: fingerprintOf(snapshot.normal) };
}

/**
 * Declares a local contract: one flat map of members, where a schema is state, `method(...)` a method,
 * `keyed(schema)` a keyed state member, `event(schema)` an event member, `queries(...)` named queries,
 * `ordered(...)` an ordered member and `cached(...)` the owner's caches (ERNDL-1354).
 */
export function local<
	const N extends string,
	const P extends Params,
	const V extends number,
	const M extends { readonly [member: string]: LocalMember },
>(
	name: N,
	declaration: { readonly version: V; readonly params: P & NoInfer<RequiredFields<P>>; readonly members: M },
): Contract<{
	kind: "local";
	name: N;
	params: P;
	history: [{ version: `${V}`; members: LocalMembers<M>; ticks: Record<never, never>; changes: never }];
}> {
	// Declaration policy: JavaScript callers reach every check below.
	checkName(name, "A contract name");
	checkKeys(declaration, ["version", "params", "members"], name);
	const state = new Map<string, Snapshot>();
	const methods = new Map<string, MethodData>();
	const keyed = new Map<string, KeyedSnapshot>();
	const events = new Map<string, Snapshot>();
	const queries = new Map<string, QueriesData>();
	const ordered = new Map<string, OrderedData>();
	const cached = new Map<string, CachedData>();
	const followed = new Set<string>();
	for (const [member, value] of entriesOf(declaration.members, `${name}.members`)) {
		const path = `${name}.members.${member}`;
		if (value instanceof Method) methods.set(member, readMethod(value, path));
		else if (value instanceof QueriesMember) queries.set(member, readQueries(value, path));
		else if (value instanceof KeyedMember) keyed.set(member, keyedSnapshot(value.schema, value.key, path));
		else if (value instanceof EventDeclaration) events.set(member, eventSnapshot(value.schema, path));
		else if (value instanceof OrderedMember) ordered.set(member, value.data);
		else if (value instanceof CachedMember) cached.set(member, value.facts.data);
		else state.set(member, snapshotSchema(unfollowed(value, member, followed), path));
	}
	const base = { kind: "local", name, hostAddress: undefined, admission: undefined } as const;
	const members = { state, methods, keyed, events, queries, ordered, cached };
	return declare(base, declaration, members, followed, NO_TICKS);
}

const NO_TICKS: ReadonlyMap<string, DeclaredTick> = new Map();

/** An event member's snapshot: JSON only (declaration policy: no `bytes()` leaf, events travel as JSON parts). */
export function eventSnapshot(schema: unknown, path: string): Snapshot {
	const snapshot = snapshotSchema(schema, path);
	if (snapshot.bytes) throw new Error(`${path}: an event's values are JSON only (no bytes())`);
	return snapshot;
}

/**
 * A keyed member's snapshot: its schema's and, keyed by a host kind, the kind (declaration policy: a declared one, its
 * name in the member's normal form).
 */
export function keyedSnapshot(schema: unknown, key: KindShape | undefined, path: string): KeyedSnapshot {
	const snapshot = snapshotSchema(schema, path);
	if (key === undefined) return snapshot;
	kindParams(key);
	// Read through: the snapshot's walk runs at its first read.
	return {
		get schema() {
			return snapshot.schema;
		},
		get normal() {
			return snapshot.normal;
		},
		get bytes() {
			return snapshot.bytes;
		},
		key,
	};
}

/** A `queries` member as snapshots: its items' schema, and each named query's arguments, closed. */
function readQueries(member: QueriesMember, path: string): QueriesData {
	const args = entriesOf(member.args, `${path}.args`).map(
		([query, schema]) => [query, queryArguments(schema, `${path}.args.${query}`)] as const,
	);
	return { item: snapshotSchema(member.item, `${path}.item`), args: new Map(args) };
}

/**
 * A named query's argument schema (a contract's or a private query's): closed, and JSON only (declaration policy: no
 * `bytes()` leaf). Readers with equal arguments share one read, told apart by the arguments' canonical JSON, which
 * writes bytes as an object of their indexes.
 */
export function queryArguments(schema: unknown, path: string): Snapshot {
	const snapshot = snapshotArguments(schema, path);
	if (snapshot.bytes) throw new Error(`${path}: a query's arguments are JSON only (no bytes())`);
	return snapshot;
}

/** One method declaration as snapshots; its arguments must be closed (checked at their first read). */
export function readMethod(method: Method, path: string): MethodData {
	return {
		args: snapshotArguments(method.args, `${path}.args`),
		result: snapshotSchema(method.result, `${path}.result`),
	};
}

/** The parts of a contract's data its declaration reads before its members. */
type Base = {
	readonly kind: Kind;
	readonly name: string;
	readonly hostAddress: HostAddress | undefined;
	readonly admission: AdmissionData | undefined;
};

const NO_GIVEN: ReadonlyMap<string, boolean> = new Map();

function declare<C extends Contract>(
	base: Base,
	declaration: { readonly version: number; readonly params: unknown },
	members: MembersData,
	followed: ReadonlySet<string>,
	declared: ReadonlyMap<string, DeclaredTick>,
): C {
	const { kind, name } = base;
	const { version } = declaration;
	if (!Number.isSafeInteger(version) || version < 1) throw new Error(`${name}.version: expected a positive integer`);
	const kinds = new Map<string, NameKind>();
	checkMembers(members, kinds, (member, memberKind) => memberPath(name, kind, member, memberKind));
	checkTickNames(declared.keys(), kinds, (tick) => `${name}.ticks.${tick}`);
	const params = readParams(entriesOf(declaration.params, `${name}.params`), `${name}.params`);
	const ticks = versionTicks(declared, members, `${name}.ticks`);
	const versions = [materialize(kind, params, version, members, followed, ticks, [])];
	// A local contract has no ticks: nothing is given, nothing to record.
	const given = kind === "local" ? NO_GIVEN : recordGiven(NO_GIVEN, members, ticks.grantable, name);
	return createContract({ ...base, params, versions, kinds, given });
}

/** Records a version's tick names in `kinds`: a name is a member or a tick across the whole history (D149). */
export function checkTickNames(
	ticks: Iterable<string>,
	kinds: Map<string, NameKind>,
	path: (tick: string) => string,
): void {
	for (const tick of ticks) recordKind(kinds, tick, "tick", path(tick));
}

/** Checks a version's members: a name keeps one kind across the kinds of members and the whole history (`kinds`). */
export function checkMembers(
	{ state, methods, keyed, events, queries, ordered, cached }: MembersData,
	kinds: Map<string, NameKind>,
	path: (member: string, kind: MemberKind) => string,
): void {
	const seen = new Set<string>();
	const record = (member: string, kind: MemberKind): void => {
		if (seen.has(member)) throw new Error(`${path(member, kind)}: "${member}" is declared twice`);
		seen.add(member);
		recordKind(kinds, member, kind, path(member, kind));
	};
	for (const member of queries.keys()) record(member, "queries");
	for (const member of ordered.keys()) record(member, "ordered");
	for (const member of cached.keys()) record(member, "cached");
	for (const member of state.keys()) record(member, "state");
	for (const member of keyed.keys()) record(member, "keyed");
	for (const member of events.keys()) record(member, "event");
	for (const member of methods.keys()) record(member, "method");
}

function recordKind(kinds: Map<string, NameKind>, name: string, kind: NameKind, path: string): void {
	if (RESERVED_MEMBERS.has(name)) throw new Error(`${path}: "${name}" is reserved: a reference has it`);
	const known = kinds.get(name);
	if (known !== undefined && known !== kind) {
		const rule =
			known === "tick" || kind === "tick" ? "a name is a member or a tick, never both" : "its kind never changes";
		throw new Error(`${path}: "${name}" is ${describeKind(known)}; ${rule}`);
	}
	kinds.set(name, kind);
}

/** A name's kind in errors: "a tick", "a state member", "an event member". */
function describeKind(kind: NameKind): string {
	if (kind === "tick") return "a tick";
	return `${kind === "event" || kind === "ordered" ? "an" : "a"} ${kind} member`;
}

/**
 * Names a reference has itself (`release`, `granted`, and `state` and `retry` with failures), and `then`, which would
 * make an awaited reference thenable: refused as member and tick names.
 */
const RESERVED_MEMBERS: ReadonlySet<string> = new Set(["then", "release", "granted", "state", "retry"]);

/** The path of a member in errors: `notes.methods.add`, `game.events.paddle`, `info.members.clear`. */
export function memberPath(base: string, kind: Kind, member: string, memberKind: MemberKind): string {
	if (kind === "local") return `${base}.members.${member}`;
	return `${base}.${SECTIONS[memberKind]}.${member}`;
}

/** The section of a remote contract a member of each kind is declared in (keyed members: only local contracts). */
const SECTIONS: { readonly [K in MemberKind]: string } = {
	state: "state",
	method: "methods",
	keyed: "state",
	event: "events",
	queries: "state",
	ordered: "state",
	cached: "state",
};

/** Refuses a non-object and unknown keys. */
export function checkKeys(source: unknown, allowed: readonly string[], path: string): void {
	for (const [key] of entriesOf(source, path)) {
		if (!allowed.includes(key)) throw new Error(`${path}: unknown key "${key}"`);
	}
}

/** The entries of an object; anything else is refused. */
export function entriesOf(source: unknown, path: string): [string, unknown][] {
	if (typeof source !== "object" || source === null || Array.isArray(source)) {
		throw new Error(`${path}: expected an object`);
	}
	return Object.entries(source);
}
