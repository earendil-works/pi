// Staging (slice 7b §2; per plugin, decision "Per plugin at startup and reload"): each plugin's setup runs into a table of
// its own (the types it serves with their providers, the registries it serves, its facet contributions) with `load`'s
// checks, merged into the staged table beside the live one, where a type or registry another plugin serves already
// fails the plugin; and an object's new factory run against a recording `self`, which keeps what the factory declares
// (documents, tables, jobs, contributions, requests with their contract versions) and activates, binds and opens
// nothing, so a reload decides which plugins keep their old code before its commit, and a restart knows the requests
// its successor will make (its readiness).
// `load` stages its facets the same way and publishes them.

import type { Context } from "../context/index.ts";
import type { Contract, ParamsOf } from "../contracts/index.ts";
import { contractData, currentVersion, fingerprintOf, type QueriesData, ticksNormal } from "../contracts/internal.ts";
import type { Principal } from "../data/index.ts";
import { bindProvider, checkParams } from "../data/internal.ts";
import type { AnyDefinition } from "../documents/internal.ts";
import type { JobDefinition } from "../jobs/index.ts";
import { NO_ITEMS } from "../lists.ts";
import type { Registry, RegistryProvider } from "../registries/index.ts";
import { checkProvider, type RegistryValueSource } from "../registries/internal.ts";
import type { DeclaredSpec } from "../store/cache.ts";
import { CommitFeed } from "../store/cache-commit.ts";
import { checkExposedOnce } from "../store/column-set.ts";
import { checkLiveQuery } from "../store/live-query.ts";
import type { Query } from "../store/query.ts";
import { tableSqlName } from "../store/sql.ts";
import type { ChordStore } from "../store/store.ts";
import type { TableDefinition } from "../store/table.ts";
import type { Watchable } from "../watch.ts";
import { type AdmitSelf, type AdmittedValue, refuseAdmittedJob } from "./admission.ts";
import type { StoreSelf } from "./attempt.ts";
import { checkCached } from "./cached-member.ts";
import { AttemptCaches } from "./cached-table.ts";
import { type Facet, type FacetContribution, type ServedEntry, setUp } from "./facet.ts";
import { followedOver } from "./follow-over.ts";
import { checkListRule, followedMemberNode, listNode, type ReadNode } from "./member-reads.ts";
import { grantedImplementation, notOwnOrdered, reexposedOrdered } from "./members.ts";
import type { ChordObject, LocalContract, RemoteContract, Served, ServedAdmission } from "./object.ts";
import { notWritable } from "./ordered-source.ts";
import type { Presence } from "./presence.ts";
import {
	firstOf,
	listName,
	namedBuilders,
	namedQueryExpected,
	oneSource,
	ownOrderedRefused,
	pagesOf,
	tableExpected,
	undeclaredTable,
} from "./read-declarations.ts";
import { retrySource } from "./retry-on.ts";

/** A plugin's facet as `load` and `reload` take it: its name (its folder's path in its root) and its facet. */
export type PluginFacet<P extends Principal = Principal> = { readonly name: string; readonly facet: Facet<P> };

/** A registry a staged plugin serves: the defining plugin, the token and its provider. */
export type StagedRegistry = {
	readonly plugin: string;
	readonly registry: Registry<unknown, unknown>;
	readonly provider: RegistryProvider<unknown, unknown>;
};

/** One plugin's setup, run and checked: what it serves and contributes, nothing published yet. */
export type StagedPlugin = {
	readonly name: string;
	/** The served types by name, each with its plugin, factory, provider (its `accepts` checked) and `linger`. */
	readonly types: ReadonlyMap<string, Served>;
	/** The served registries by name. */
	readonly registries: ReadonlyMap<string, StagedRegistry>;
	/** The facet contributions, in the setup's order. */
	readonly contributions: readonly FacetContribution[];
};

/** A plugin set's staged plugins, merged: what they serve, by name, and each plugin's own table. */
export type Staged = {
	readonly types: Map<string, Served>;
	readonly registries: Map<string, StagedRegistry>;
	readonly plugins: Map<string, StagedPlugin>;
};

/** What staging needs of its host: whom it acts as, where it lives, and its presence lists and keys for setups. */
export type StagingHost = {
	readonly principal: Principal | undefined;
	readonly address: unknown;
	references<C extends Contract>(Type: C): Watchable<readonly Presence<C, Principal>[]>;
	principalKey(principal: Principal, context: Context): string;
};

/** One segment of a plugin's name: a folder's name of letters, digits, `.`, `_` and `-`. */
const NAME_SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Whether `name` is a valid plugin name: a plugin folder's path inside its root (`notes`, `acme-suite/polls`), its
 * segments `/`-separated, each of letters, digits, `.`, `_` and `-` but `.` and `..`, the first one perhaps a scope
 * (`@acme/polls`, as npm installs it) (the plugins component checks it too).
 */
export function isPluginName(name: string): boolean {
	return name.split("/").every((segment, index) => {
		const bare = index === 0 && segment.startsWith("@") ? segment.slice(1) : segment;
		return NAME_SEGMENT.test(bare) && bare !== "." && bare !== "..";
	});
}

/**
 * Throws for the first plugin of `facets` whose name is no plugin name: a programming error, so `load` and
 * `reload` throw before they change anything (decision "Mistakes that wait are reported at once" (d)).
 */
export function checkPluginNames(facets: readonly { readonly name: string }[]): void {
	for (const { name } of facets) if (!isPluginName(name)) throw new Error(`"${name}" is not a valid plugin name`);
}

/** A staged table with nothing in it. */
export function emptyStaged(): Staged {
	return { types: new Map(), registries: new Map(), plugins: new Map() };
}

/**
 * Runs one plugin's setup (its name checked by `checkPluginNames` before) and checks what it declared: a type or
 * registry it serves twice, a remote type on a host without a principal or address, every provider's `accepts`
 * (`checkAccepts`) and every registry provider's shape. Throws the first error, naming the plugin.
 */
export function stagePlugin<P extends Principal>({ name, facet }: PluginFacet<P>, host: StagingHost): StagedPlugin {
	// The host's presence lists are typed for its `P`.
	const references = host.references as <C extends Contract>(Type: C) => Watchable<readonly Presence<C, P>[]>;
	const types = new Map<string, Served>();
	const registries = new Map<string, StagedRegistry>();
	try {
		const { served, contributions } = setUp<P>(name, facet, { references, principalKey: host.principalKey });
		for (const entry of served) stageEntry(name, entry, types, registries, host);
		return { name, types, registries, contributions };
	} catch (error) {
		throw named(error, `plugin "${name}"`);
	}
}

/**
 * Merges `plugin` into `staged`; a type or registry another plugin serves there already refuses it (its error
 * returned, nothing merged).
 */
export function addStaged(staged: Staged, plugin: StagedPlugin): Error | undefined {
	for (const name of plugin.types.keys()) {
		const other = staged.types.get(name);
		if (other !== undefined)
			return new Error(`plugin "${plugin.name}": ${name} is served twice (plugin "${other.plugin}")`);
	}
	for (const name of plugin.registries.keys()) {
		const other = staged.registries.get(name);
		if (other !== undefined) {
			return new Error(`plugin "${plugin.name}": registry ${name} is served twice (plugin "${other.plugin}")`);
		}
	}
	for (const [name, served] of plugin.types) staged.types.set(name, served);
	for (const [name, registry] of plugin.registries) staged.registries.set(name, registry);
	staged.plugins.set(plugin.name, plugin);
	return undefined;
}

/** Stages one served entry of `plugin` into its tables: a registry's provider, or a type as `Served`. */
function stageEntry(
	plugin: string,
	entry: ServedEntry,
	types: Map<string, Served>,
	registries: Map<string, StagedRegistry>,
	host: StagingHost,
): void {
	if (entry.kind === "registry") {
		const { registry, provider } = entry;
		if (registries.has(registry.name)) throw new Error(`registry ${registry.name} is served twice`);
		checkProvider(registry.name, provider);
		registries.set(registry.name, { plugin, registry, provider });
		return;
	}
	const { contract, factory, options } = entry;
	if (types.has(contract.name)) throw new Error(`${contract.name} is served twice`);
	// A client serves only local types (§3): a remote object is owned by a principal of the host serving it.
	if (contract.kind === "remote" && host.principal === undefined) {
		throw new Error(`${contract.name}: a host without a principal serves only local types`);
	}
	// A remote object lives on the host its `hostAddress` names: only a host with an address can be that host.
	if (contract.kind === "remote" && host.address === undefined) {
		throw new Error(`${contract.name}: a host without an address serves only local types`);
	}
	const provider = bindProvider(contract, options.accepts ?? {});
	const common = { plugin, provider, linger: options.linger ?? 0, traced: options.untraced !== true };
	const admission = servedAdmission(contract, options.admit);
	// The contract's kind decides the factory's signature and the contract's shape.
	const served: Served =
		contract.kind === "local"
			? {
					...common,
					kind: "local",
					contract: contract as LocalContract,
					factory: factory as Extract<Served, { kind: "local" }>["factory"],
					hostLifetime: contractData(contract).params.fields.length === 0,
				}
			: {
					...common,
					kind: "remote",
					contract: contract as RemoteContract,
					factory: factory as Extract<Served, { kind: "remote" }>["factory"],
					admission,
				};
	types.set(contract.name, served);
}

/**
 * A served type's admission (slice 14 §2.1, D149; declaration policy): a remote contract that declares an `admission`
 * or any tick is served with `admit`, and only such a contract is; anything else refuses the plugin. Its fingerprint
 * covers the admission's schema and the ticks with what they give (what an admitted value expands to): what staging
 * compares.
 */
function servedAdmission(contract: Contract, admit: unknown): ServedAdmission | undefined {
	const declared = contractData(contract).admission;
	const { ticks } = currentVersion(contract);
	const takes = declared !== undefined || ticks.length > 0;
	if (!takes && admit === undefined) return undefined;
	const { name } = contract;
	if (contract.kind === "local") throw new Error(`${name}: only a remote type takes an admission (admit)`);
	if (!takes) throw new Error(`${name}: admit needs an admission or ticks in the contract`);
	if (typeof admit !== "function") {
		throw new Error(`${name}: its contract takes an admission (its admission or ticks): serve it with admit`);
	}
	const fingerprint = fingerprintOf({ admission: declared?.fingerprint ?? null, ticks: ticksNormal(ticks) });
	// Plugin code: what it returns is checked when an attempt runs it.
	return { admit: admit as ServedAdmission["admit"], fingerprint };
}

/** What a recorded factory declared: what a reload's fate and checks need, nothing activated. */
export type Recorded = {
	readonly documents: readonly AnyDefinition[];
	readonly tables: readonly TableDefinition[];
	readonly jobs: readonly JobDefinition<unknown, unknown, unknown>[];
	readonly contributions: readonly Registry<unknown, unknown>[];
	/** Its requests: the types it gets (`self.get`, with their checked params) and the registries it reads (`self.registry`). */
	readonly requests: readonly Request[];
};

/** A recorded request, with the contract version it was made at: a type and its params, or a registry. */
export type Request =
	| { readonly kind: "type"; readonly contract: Contract; readonly params: ParamsOf<Contract> }
	| { readonly kind: "registry"; readonly registry: Registry<unknown, unknown> };

/**
 * Runs `served`'s factory for `object` (its params and principal) against a recording `self` and returns what it
 * declared. Every declaration check an attempt makes runs, without effects (declared twice; persisted data in a type
 * without a stable identity, on a host without a store, or claimed by another owner; contributions outside
 * host-lifetime objects, or twice; `retryOn` sources that do not outlive the attempt; params; a document or job
 * declared at an older version than the object's, or at its version with another schema); a throw is the factory's.
 * Handles it hands out are inert, except registry values (the host's own, which `retryOn` checks by kind).
 *
 * An admitted type (slice 14 §2.5): its new `admit` runs first, against what an admission declares with; its new
 * factory is rehearsed with the object's current admitted value only when that value was decided under an admission
 * schema of the new one's fingerprint. Otherwise (another fingerprint; an object denied, parked or failed) the factory
 * is not rehearsed, a limit accepted: its declaration errors appear at its activation, and its requests are not
 * recorded.
 */
export function recordFactory(object: ChordObject, served: Served, context: Context): Recorded {
	const recording = new RecordingSelf(object, served, context);
	// A recording `self` takes every declaration a factory makes, its handles inert.
	const self = recording as unknown as StoreSelf;
	try {
		if (served.kind === "local") {
			recording.checkReturned(served.factory(object.params, self));
		} else if (served.admission === undefined) {
			// A remote object's identity has its principal.
			recording.checkReturned(served.factory(object.params, object.principal!, self));
		} else {
			const { admit, fingerprint } = served.admission;
			admit(object.params, object.principal!, recording.admitSelf());
			const admitted = object.admitted;
			if (admitted?.fingerprint === fingerprint) {
				const { value, granted } = admitted.allowed;
				// An object's decision reads its value against its contract's grants: an `AdmittedValue`.
				const implementation = served.factory(object.params, object.principal!, value as AdmittedValue, self);
				recording.checkReturned(grantedImplementation(served.contract, implementation, granted));
			}
		}
	} catch (error) {
		throw named(error, `plugin "${served.plugin}", ${object.label}`);
	} finally {
		recording.declaring = false;
	}
	return recording.recorded;
}

/** A staging error naming where it happened (`what`): its message prefixed, the error itself its cause. */
function named(error: unknown, what: string): Error {
	const message = error instanceof Error ? error.message : String(error);
	return new Error(`${what}: ${message}`, { cause: error });
}

/**
 * The value of the handles a recording `self` hands out: a property `named` gives a handle for is that handle, any
 * other property or call gives `inside(handle)` (the handle itself by default), and it is never a thenable but where
 * `named` has a `then` (a named query of that name). Typed `never` (a cast: it stands for every handle type, and
 * nothing reads it as one).
 */
function inert(
	inside: (handle: never) => never = (handle) => handle,
	named?: (property: string) => never | undefined,
): never {
	const handle: never = new Proxy(() => {}, {
		get: (_target, property) => {
			const found = typeof property === "string" ? named?.(property) : undefined;
			if (found !== undefined) return found;
			return property === "then" ? undefined : inside(handle);
		},
		apply: () => inside(handle),
	}) as never;
	return handle;
}

/**
 * Any handle whose kind staging does not follow: a reference's members but its followed, ordered and named queries,
 * everything reached through them, a derive.
 */
const INERT = inert();

/**
 * A named query, this object's (`self.queries`) or a reference's (a name its contract's `queries` member declares):
 * what readers take, and `self.query` does not.
 */
const INERT_QUERY = inert(() => INERT);

/** A reference's ordered member: what a list takes (ERNDL-1317). */
const INERT_ORDERED = inert();

/** A writable's handle: one source `self.follow(over, attach)` takes, as the registry values staging has. */
const INERT_WRITABLE = inert(() => INERT);

/**
 * A reference's `queries` member (`queries` its contract declares; none: not one): each name its `args` declares is a
 * named query, looked up when read; anything else of it is inert.
 */
function queriesMember(queries: QueriesData | undefined): never | undefined {
	if (queries === undefined) return undefined;
	return inert(
		() => INERT,
		(name) => (queries.args.has(name) ? INERT_QUERY : undefined),
	);
}

/** A factory's `self` during staging: it records declarations and checks them; it activates nothing. */
class RecordingSelf {
	declaring = true;
	readonly #object: ChordObject;
	readonly #served: Served;
	readonly #context: Context;
	readonly #documents = new Map<string, AnyDefinition>();
	readonly #tables = new Map<string, TableDefinition>();
	/**
	 * Its declared tables' handles, each its own (what `self.query`, `self.queries` and `self.cache` take, and no reader
	 * does), with the definition it stands for.
	 */
	readonly #tableHandles = new Map<unknown, TableDefinition>();
	/** Its caches (`self.cache`), their specs checked as an attempt checks them; never loaded. Made by the first. */
	#caches: AttemptCaches | undefined;
	readonly #jobs = new Map<string, JobDefinition<unknown, unknown, unknown>>();
	readonly #contributions = new Map<string, Registry<unknown, unknown>>();
	readonly #requests: Request[] = [];
	readonly #listed = new Set<string>();
	/** What its derive, reader and list handles read, for the list rule (`member-reads.ts`); gone with the staging. */
	readonly #graph = new Map<unknown, ReadNode>();
	/**
	 * What its `self.ordered` returns: an ordered member's implementation, made at its first call, one per recording so
	 * that staging tells this factory's own from another's as the member check does; a list refuses it (D232 6c), and
	 * another recording's falls to `oneSource`'s refusal (the activation refuses any `self.ordered` source).
	 */
	#ownOrdered: object | undefined;

	constructor(object: ChordObject, served: Served, context: Context) {
		this.#object = object;
		this.#served = served;
		this.#context = context;
	}

	/** What a recorded `admit` declares with: references, registries, derives and live queries, recorded as its own. */
	admitSelf(): AdmitSelf {
		// A recording `self` takes these declarations; its handles are inert.
		return {
			get: (Type: Contract, params: unknown) => this.get(Type, params),
			registry: (R: Registry<unknown, unknown>) => this.registry(R),
			derive: (sources: unknown) => this.derive(sources),
			liveQuery: (query: unknown, args: unknown, range: unknown) => this.liveQuery(query, args, range),
		} as unknown as AdmitSelf;
	}

	/**
	 * What staging checks of what the factory returned (`implementation`, a remote one's as its grants exposed it), as the
	 * activation's member check would: the list rule (a plain state member that reaches a recorded list or a reference's
	 * followed member throws), and an ordered member that is not this factory's own `self.ordered` (a reference's
	 * re-exposed: D232 6a).
	 */
	checkReturned(implementation: unknown): void {
		const { members, followed } = currentVersion(this.#served.contract);
		// Plugin code: the attempt's member check establishes the shape; a missing member is that check's to refuse.
		const fields = implementation as { readonly [member: string]: unknown };
		const state = [...members.state.keys()].map((member) => [member, fields?.[member]] as const);
		checkListRule(state, followed, (node) => this.#graph.get(node));
		for (const member of members.ordered.keys()) {
			const value = fields?.[member];
			if (value === INERT_ORDERED) throw reexposedOrdered(member);
			if (this.#ownOrdered === undefined || value !== this.#ownOrdered) throw notOwnOrdered(member);
		}
		if (members.cached.size > 0) checkCached(members.cached, (member) => fields?.[member], this.#caches);
	}

	get recorded(): Recorded {
		return {
			documents: [...this.#documents.values()],
			tables: [...this.#tables.values()],
			jobs: [...this.#jobs.values()],
			contributions: [...this.#contributions.values()],
			requests: this.#requests,
		};
	}

	document(definition: AnyDefinition): never {
		this.#assertDeclaring("document");
		const what = `document "${definition.name}"`;
		if (this.#documents.has(definition.name)) throw new Error(`${this.#object.label}: ${what} is declared twice`);
		if (definition.persist) this.#assertClaimable(what, ["chord"]);
		this.#object.documents.check(definition);
		this.#documents.set(definition.name, definition);
		return INERT;
	}

	table(definition: TableDefinition): never {
		this.#assertDeclaring("table");
		const store = this.#assertPersistable(`table "${definition.name}"`);
		if (this.#tables.has(definition.name)) {
			throw new Error(`${this.#object.label}: table "${definition.name}" is declared twice`);
		}
		const object = this.#object;
		store.claims.assertTable(tableSqlName(object.served.contract.name, definition.name), object);
		checkExposedOnce(definition, this.#tables.values(), object.label);
		this.#tables.set(definition.name, definition);
		const handle = inert(() => INERT);
		this.#tableHandles.set(handle, definition);
		return handle;
	}

	/** A live query over a table this factory declared (the query names which), limited. */
	query(table: unknown, q: Query, limit: unknown): never {
		this.#assertDeclaring("query");
		const label = this.#object.label;
		if (table === INERT_QUERY) throw tableExpected(label);
		const declared = this.#tableHandles.get(table);
		if (declared === undefined || declared !== q.table) throw undeclaredTable(label, "query");
		checkLiveQuery(declared, q, limit, label);
		return INERT;
	}

	/**
	 * Named queries, their readers and lists: the checks an attempt makes on its declarations
	 * (`read-declarations.ts`), then inert handles. A recorded handle says what it stands for (a table, a named query
	 * of this object or of a reference, anything else), so a table, a reference, a `queries` member or any other of
	 * its members given to a reader and a named query given to `self.query` are refused here as an attempt refuses
	 * them. Staging has no effects: nothing is compiled, read or bound, and no list's end is touched.
	 */
	queries(table: unknown, _options: unknown, builders: unknown): never {
		this.#assertDeclaring("queries");
		const { label } = this.#object;
		if (!this.#tableHandles.has(table)) throw undeclaredTable(label, "queries");
		// The attempt's shape: one named query per builder.
		return Object.fromEntries(namedBuilders(label, builders).map(({ name }) => [name, INERT_QUERY])) as never;
	}

	/** A cache of a table this factory declared: its spec checked against the table as an attempt checks it. */
	cache(table: unknown, spec: unknown): never {
		this.#assertDeclaring("cache");
		const { label, served } = this.#object;
		const definition = this.#tableHandles.get(table);
		if (definition === undefined) throw undeclaredTable(label, "cache");
		const store = this.#assertPersistable(`cache of "${definition.name}"`);
		// Never loaded: its caches adopt no commit, so their commit feed tells nothing.
		this.#caches ??= new AttemptCaches(store, new CommitFeed());
		const sqlName = tableSqlName(served.contract.name, definition.name);
		// Plugin code: the spec is checked as declaration input.
		return this.#caches.declare(definition, sqlName, spec as DeclaredSpec, label) as never;
	}

	/** A commit listener: inert, as the staging's caches are (nothing it stages adopts a commit). */
	subscribeCommit(_listener: unknown): void {
		this.#assertDeclaring("subscribeCommit");
	}

	liveQuery(query: unknown, args: unknown, range: unknown): never {
		this.#assertDeclaring("liveQuery");
		const { label } = this.#object;
		firstOf(label, range);
		this.#checkNamed(query, "liveQuery");
		return this.#recorded({ kind: "reads", sources: [args] });
	}

	count(query: unknown, args: unknown): never {
		this.#assertDeclaring("count");
		this.#checkNamed(query, "count");
		return this.#recorded({ kind: "reads", sources: [args] });
	}

	list(name: unknown, sources: unknown, options?: unknown): never {
		this.#assertDeclaring("list");
		const { label } = this.#object;
		const pages = pagesOf(label, options);
		if (this.#ownOrdered !== undefined && sources === this.#ownOrdered) throw ownOrderedRefused(label);
		const source = sources === INERT_ORDERED ? undefined : oneSource(label, sources);
		const listed = listName(label, name, this.#listed);
		if (source !== undefined) this.#checkNamed(source[0], `list "${listed}"`);
		const value = this.#recorded(listNode(listed, NO_ITEMS));
		// The attempt's handle as it is, a whole list's `{ value }` or a paged one's `{ value, more }`: spread or read,
		// its `value` stays the recorded list (`more` runs only in a method, never in staging).
		return (pages.kind === "whole" ? { value } : { value, more: INERT }) as never;
	}

	/** A fresh inert handle that the list rule knows as `node`. */
	#recorded(node: ReadNode): never {
		const handle = inert();
		this.#graph.set(handle, node);
		return handle;
	}

	/** Refuses what a reader was given when it is no named query of this object's or a reference's. */
	#checkNamed(query: unknown, declaration: string): void {
		if (query !== INERT_QUERY) throw namedQueryExpected(this.#object.label, declaration);
	}

	derive(sources: unknown): never {
		this.#assertDeclaring("derive");
		// Plugin code: a derive's sources are a list (the attempt refuses anything else when it attaches).
		return this.#recorded({ kind: "reads", sources: Array.isArray(sources) ? sources : [] });
	}

	get(Type: Contract, params: unknown): never {
		this.#assertDeclaring("get");
		const checked = checkParams(Type, params, this.#context);
		this.#requests.push({ kind: "type", contract: Type, params: checked.params });
		const { followed, members: declared } = currentVersion(Type);
		// Its followed members are followed members to the list rule (decision 138), its ordered members what a list
		// takes, its `queries` members' declared names what a reader takes (ERNDL-1854); anything else of it, the
		// reference itself among them, is inert.
		const members = new Map<string, never>();
		for (const member of followed) members.set(member, this.#recorded(followedMemberNode(member, Type.name)));
		for (const member of declared.ordered.keys()) members.set(member, INERT_ORDERED);
		return inert(
			() => INERT,
			(member) => members.get(member) ?? queriesMember(declared.queries.get(member)),
		);
	}

	registry(R: Registry<unknown, unknown>): RegistryValueSource {
		this.#assertDeclaring("registry");
		this.#requests.push({ kind: "registry", registry: R });
		// The host's own value (an attempt declares the same one): `retryOn` checks its kind.
		return this.#object.host.registryRecord(R.name).value(R.version);
	}

	writable(): never {
		this.#assertDeclaring("writable");
		return INERT_WRITABLE;
	}

	events(): never {
		this.#assertDeclaring("events");
		return INERT;
	}

	ordered(first?: unknown, second?: unknown): never {
		this.#assertDeclaring("ordered");
		// Over an input (an attach after it): a writable, here staging's own; anything else is refused.
		if (typeof second === "function" && first !== INERT_WRITABLE) throw notWritable(this.#object.label);
		this.#ownOrdered ??= inert();
		// Its handle, typed as every recording handle is (`inert`).
		return this.#ownOrdered as never;
	}

	retryOn(...sources: readonly unknown[]): void {
		this.#assertDeclaring("retryOn");
		for (const source of sources) retrySource(source, this.#object.label);
	}

	contribute(R: Registry<unknown, unknown>): void {
		this.#assertDeclaring("contribute");
		const served = this.#served;
		const { label } = this.#object;
		// R21: plugin code is bundled without type checks.
		if (served.kind !== "local" || !served.hostLifetime) {
			throw new Error(`${label}: self.contribute is valid only in a local type with empty params`);
		}
		if (this.#contributions.has(R.name)) throw new Error(`${label}: registry ${R.name} is contributed to twice`);
		this.#contributions.set(R.name, R);
	}

	open(): never {
		this.#assertDeclaring("open");
		return INERT;
	}

	tx(): never {
		throw new Error(`${this.#object.label}: self.tx runs in calls, not in a factory`);
	}

	follow(first?: unknown, attach?: unknown): never {
		this.#assertDeclaring("follow");
		// Over a changing source: a registry value (the host's own) or a writable; anything else is refused.
		if (attach !== undefined && first !== INERT_WRITABLE) followedOver(first, this.#object.label);
		return INERT;
	}

	on(): void {
		this.#assertDeclaring("on");
	}

	onLive(): void {
		this.#assertDeclaring("onLive");
	}

	job(definition: JobDefinition<unknown, unknown, unknown>): never {
		this.#assertDeclaring("job");
		const object = this.#object;
		refuseAdmittedJob(this.#served, object.label);
		if (this.#jobs.has(definition.name))
			throw new Error(`${object.label}: job "${definition.name}" is declared twice`);
		if (definition.persist !== undefined) {
			this.#assertClaimable(`job "${definition.name}"`, ["chord.jobs", "chord.job-states"]);
		}
		object.checkJob(definition);
		this.#jobs.set(definition.name, definition);
		return INERT;
	}

	/** Persisted data needs a stable identity (P3) and the host's store, as an attempt checks; returns the store. */
	#assertPersistable(what: string): ChordStore {
		const served = this.#served;
		const { host, label } = this.#object;
		if (served.kind !== "local" || contractData(served.contract).params.fields.length > 0) {
			throw new Error(`${label}: ${what}: persist needs a stable identity (a local type with empty params)`);
		}
		if (host.store === undefined) throw new Error(`${label}: ${what}: persist needs a store`);
		return host.store;
	}

	/** Persisted documents in `namespaces`: as `#assertPersistable`, and not claimed by another owner. */
	#assertClaimable(what: string, namespaces: readonly string[]): void {
		const store = this.#assertPersistable(what);
		const object = this.#object;
		for (const namespace of namespaces) store.claims.assertDocuments(object.served.contract.name, namespace, object);
	}

	#assertDeclaring(declaration: string): void {
		if (!this.declaring) throw new Error(`${this.#object.label}: self.${declaration} is valid only in the factory`);
	}
}
