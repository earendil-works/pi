// The things store's installed policy (`PolicyNow`, `policy.ts`): what the store compiles from `pi.json`'s state, the
// keepers' declarations and the kinds registered now, installed together with the seeded kinds' locks
// (`policy-locks.ts`: gated at the install that requests them, bound and settled by their pushers), with what each
// install changed (the kinds and things to judge again, the access a lock changes, and whether the make catalog's
// refusals changed) and the report people and `pi-roam config` read. One per store attempt; its owner installs a config
// state only when it is newer than the installed one.

import type {
	ConfigLayer,
	JsonValue,
	KindName,
	MessageData,
	TableItem,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type ConfigEntryReport,
	type ConfigGeneration,
	type ConfigState,
	checkValue,
	type KeptDeclaration,
	type LayerRead,
} from "@earendil-works/pi-roam/v1/server";
import { configSourceText } from "../api/v1/shared/config-layer.ts";
import type { AdminPiConfig, PiConfig } from "../config/pi-config.ts";
import type { InterfaceEntry, KindHook, RegisteredKind } from "./contract.server.ts";
import { derivedId } from "./keyed-make.ts";
import { type KindFacts, workspaceFactsOf } from "./kind-facts.ts";
import { policyRefusalOf } from "./makes.ts";
import type { Declaration, LockedKeep, PolicyNow } from "./policy.ts";
import {
	atLeast,
	type CompiledPolicy,
	compilePolicy,
	type KindPolicy,
	kindPointer,
	type LayerInput,
	sameRuns,
	strongest,
} from "./policy-compile.ts";
import { adminInputOf, type LayerTaken, piInputOf } from "./policy-inputs.ts";
import { type LockOutcome, type LockRequest, LockRequests, type Locks, lockChange } from "./policy-locks.ts";
import type { PolicyReport } from "./policy-report.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";
import type { PolicyChange } from "./world.ts";

/** What the installed policy reads besides `pi.json`: the server's home, Pi's id, the registries now, the records. */
export type PolicySources = {
	/** Where a command run with no folder runs: the server's home. */
	readonly home: string;
	/** Pi's id (keyed things' ids derive from it). */
	readonly pi: () => WorkspaceId;
	readonly kinds: () => ReadonlyMap<KindName, TableItem<RegisteredKind>>;
	readonly workspaceKinds: () => ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>;
	readonly hooks: () => ReadonlyMap<KindName, TableItem<KindHook>>;
	/** The interfaces' owners now: which interfaces device policy may restrict. */
	readonly interfaces: () => ReadonlyMap<KindName, TableItem<InterfaceEntry>>;
	readonly declarations: () => readonly KeptDeclaration[];
	readonly keeps: () => readonly LockedKeep[];
	/** The kinds the store recorded (every kind a thing was ever made of): those with rows but no registration. */
	readonly recorded: () => Iterable<KindName>;
	/** Kind `kind`'s seeded thing as the store holds it now (`undefined`: not made yet): what a new lock binds. */
	readonly seed: (kind: KindName) => ThingId | undefined;
};

/** The installed policy of one store attempt (see the file's head). */
export class InstalledPolicy {
	readonly #sources: PolicySources;
	#layers: readonly LayerTaken[] = [];
	/** Each layer's sources as people read them (a file's path), from the state installed last. */
	#sourcesRead: readonly (readonly string[])[] = [];
	#now: PolicyNow | undefined;
	#report: PolicyReport | undefined;
	#entries: readonly ConfigEntryReport[] = [];
	/** The interfaces the installed compile read as unrestrictable (its owner's `restrict` off). */
	#unrestrictable: ReadonlySet<KindName | ""> = new Set();
	/** The registered kinds the installed snapshot was judged against: what a registration change compares. */
	#kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>> = new Map();
	/** The workspace kinds the report was built for. */
	#workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>> | undefined;
	/** The seeded kinds' lock requests and their states. */
	readonly #locks = new LockRequests();

	constructor(sources: PolicySources) {
		this.#sources = sources;
	}

	/** The installed snapshot; `undefined` before the first config state. */
	get now(): PolicyNow | undefined {
		return this.#now;
	}

	/**
	 * The installed snapshot's report; `undefined` before the first config state. The same object until the compile,
	 * the kinds or the workspace kinds change (what it is built from): a new one is a new report to give.
	 */
	get report(): PolicyReport | undefined {
		return this.#report;
	}

	/**
	 * The fields the layers taken last set a value for, by `kinds` key (a field left out as invalid included): a pushed
	 * value's record stays only while its field is named. `undefined` while a layer can't be read and nothing of it is
	 * held: what it names isn't known, so nothing counts as removed.
	 */
	namedFields(): ReadonlyMap<KindName, ReadonlySet<string>> | undefined {
		if (this.#layers.some(({ input }) => input.unreadable !== undefined)) return undefined;
		const named = new Map<KindName, Set<string>>();
		for (const { input } of this.#layers) {
			for (const [key, entry] of Object.entries(input.kinds)) {
				if (entry.value === undefined) continue;
				const fields = named.get(key as KindName) ?? new Set<string>();
				for (const field of Object.keys(entry.value)) fields.add(field);
				named.set(key as KindName, fields);
			}
		}
		return named;
	}

	/** The layers taken last, each with its sources as people read them (`policy-values-report.ts`). */
	valuesLayers(): readonly { readonly input: LayerInput; readonly sources: readonly string[] }[] {
		return this.#layers.map(({ input }, index) => ({ input, sources: this.#sourcesRead[index] ?? [] }));
	}

	/** The seeded kinds' lock requests now, by kind (what their pushers bind and settle, by serial). */
	get lockRequests(): ReadonlyMap<KindName, LockRequest> {
		return this.#locks.requests;
	}

	/**
	 * The report of the installed policy's device-policy entries for `pi.json`'s owners' reports (`pi-roam config`):
	 * each restricting layer's `make`, `allow` and `deny` of each `kinds` key, applied to the kinds registered now,
	 * waiting for one, or not applied (with why, value-free). Built with `report`.
	 */
	entries(): readonly ConfigEntryReport[] {
		return this.#entries;
	}

	/** Installs `pi.json`'s state `state` when it is newer than the installed one; answers what changed (else none). */
	config(state: ConfigState<PiConfig, AdminPiConfig>): PolicyChange | undefined {
		const installed = this.#now?.compiled.generation;
		if (installed !== undefined && state.generation <= installed) return undefined;
		this.#layers = [adminInputOf(state.layers.admin), piInputOf(state.layers.pi)];
		this.#sourcesRead = [sourcesOf(state.layers.admin), sourcesOf(state.layers.pi)];
		return this.#install(this.#compile(state.generation), this.#declared(), "kept");
	}

	/**
	 * Installed again at the installed compile, for a change of what it is judged against: the registered kinds or their
	 * hooks (a plugin loaded, reloaded or went), the keepers' declarations or the locked keeps. The declarations are
	 * resolved again (what a kind's things run), the kinds whose registration changed judged again; none before the
	 * first state.
	 */
	resolveAgain(): PolicyChange | undefined {
		const now = this.#now;
		if (now === undefined) return undefined;
		return this.#install(now.compiled, this.#declared(), "kept");
	}

	/**
	 * A restore ended: what the store holds may differ from what each lock verified, so every requested lock is gated
	 * again, bound to the seeded thing the restored store holds; none before the first state.
	 */
	restored(): PolicyChange | undefined {
		const now = this.#now;
		if (now === undefined) return undefined;
		return this.#install(now.compiled, this.#declared(), "anew");
	}

	/** Kind `kind`'s seeded thing `seed`, just made, bound into its gate (`LockRequests.seedMade`); what that changed. */
	seedMade(kind: KindName, seed: ThingId): PolicyChange | undefined {
		const now = this.#now;
		return now === undefined ? undefined : this.#installLocks(now, this.#locks.seedMade(now, kind, seed));
	}

	/**
	 * Kind `kind`'s lock request `serial` bound to seed `seed` and the converted values `values` (`LockRequests.bind`,
	 * gated again first when it was released or held closed); what that changed, or `undefined` when nothing changed (an
	 * older request among them).
	 */
	bindLock(
		kind: KindName,
		serial: number,
		seed: ThingId,
		values: ReadonlyMap<string, JsonValue>,
	): PolicyChange | undefined {
		const now = this.#now;
		return now === undefined ? undefined : this.#installLocks(now, this.#locks.bind(now, kind, serial, seed, values));
	}

	/**
	 * Kind `kind`'s lock request `serial` settled by `outcome` (`LockRequests.settle`): what that changed, and whether the
	 * outcome was taken (a read made while the request wasn't being applied is not: read again under a new gate).
	 */
	settleLock(
		kind: KindName,
		serial: number,
		outcome: LockOutcome,
	): { readonly change: PolicyChange | undefined; readonly taken: boolean } {
		const now = this.#now;
		if (now === undefined) return { change: undefined, taken: true };
		const { locks, taken } = this.#locks.settle(now, kind, serial, outcome);
		return { change: this.#installLocks(now, locks), taken };
	}

	/** Kind `kind`'s lock request `serial` failed for `why` at the deadline of its attempt begun `since`; what changed. */
	expireLock(kind: KindName, serial: number, since: number, why: MessageData): PolicyChange | undefined {
		const now = this.#now;
		return now === undefined ? undefined : this.#installLocks(now, this.#locks.expire(now, kind, serial, since, why));
	}

	/** Installs `locks` over the installed snapshot `before` (none: nothing changed); what changed. */
	#installLocks(before: PolicyNow, locks: Locks | undefined): PolicyChange | undefined {
		if (locks === undefined) return undefined;
		this.#now = { ...before, gates: locks.gates, locked: locks.locked };
		const change = { kinds: new Set<KindName>(), things: new Set<ThingId>(), access: new Set<KindName>() };
		lockChange(before, locks, change);
		// Only entering or leaving the locked set changes a make's refusal (`policyRefusalOf`).
		return { ...change, catalog: change.access.size > 0 };
	}

	/**
	 * An interface's owner registered, went or changed (whether device policy may restrict its kinds): compiled again at
	 * the installed generation; none before the first state.
	 */
	interfacesChanged(): PolicyChange | undefined {
		const now = this.#now;
		if (now === undefined) return undefined;
		return this.#install(this.#compile(now.compiled.generation), this.#declared(), "kept");
	}

	/**
	 * A compile of the layers taken last at `generation`, its unchanged kinds' policies kept from the installed one; the
	 * interfaces whose owners registered them unrestrictable taken now (a few: built at each compile, which runs only
	 * for an install).
	 */
	#compile(generation: ConfigGeneration): CompiledPolicy {
		const unrestrictable = new Set<KindName | "">();
		for (const [name, { value }] of this.#sources.interfaces()) if (!value.restrict) unrestrictable.add(name);
		this.#unrestrictable = unrestrictable;
		return compilePolicy(
			this.#layers.map(({ input }) => input),
			{ generation, home: this.#sources.home, unrestrictable },
			this.#now?.compiled,
		);
	}

	/**
	 * Installs `compiled` with `declared` and the locks they request (`locks`: an unchanged request keeps its state, or
	 * every request gated anew): the new snapshot, its report and what changed.
	 */
	#install(
		compiled: CompiledPolicy,
		declared: ReadonlyMap<ThingId, Declaration>,
		locks: "kept" | "anew",
	): PolicyChange {
		const before = this.#now;
		const kinds = this.#sources.kinds();
		// Every registered kind read from the new compile now, before any later one exists: its policy is recorded at this
		// install's turn, so a reader asking late keeps the identity (`compilePolicy`'s precondition).
		for (const { value } of kinds.values()) compiled.of(value.policy);
		const { gates, locked } = this.#locks.install(before, compiled, kinds, locks === "anew", this.#sources.seed);
		const now: PolicyNow = {
			compiled,
			gates,
			locked,
			declared: before !== undefined && sameDeclared(before.declared, declared) ? before.declared : declared,
			keeps: this.#keeps(before),
		};
		const change = before === undefined ? NOTHING_CHANGED : this.#changed(before, now, kinds);
		const workspaceKinds = this.#sources.workspaceKinds();
		// The report reads neither the declarations nor the keeps: built again only when what it reads changed.
		if (before?.compiled !== compiled || this.#kinds !== kinds || this.#workspaceKinds !== workspaceKinds) {
			this.#report = reportOf(compiled, this.#layers, kinds, workspaceKinds);
			this.#entries = entriesOf(this.#layers, compiled, this.#unrestrictable, kinds, workspaceKinds);
		}
		this.#now = now;
		this.#kinds = kinds;
		this.#workspaceKinds = workspaceKinds;
		return change;
	}

	/** What changed from `before` to `now`, the kinds registered now `kinds` (see `PolicyChange`). */
	#changed(before: PolicyNow, now: PolicyNow, kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>): PolicyChange {
		const changedKinds = new Set<KindName>();
		let catalog = false;
		for (const [name, { value }] of kinds) {
			const was = this.#kinds.get(name)?.value.policy;
			const facts = value.policy;
			if (was !== facts || before.compiled.of(facts) !== now.compiled.of(facts)) changedKinds.add(name);
			if (was === undefined || refusalChanged(before, was, now, facts)) catalog = true;
		}
		// A kind that went: its rows are judged as unregistered now.
		for (const name of this.#kinds.keys()) if (!kinds.has(name)) changedKinds.add(name);
		if (before.compiled.restricts !== now.compiled.restricts)
			for (const name of this.#sources.recorded()) if (!kinds.has(name)) changedKinds.add(name);
		const things = new Set<ThingId>();
		if (before.declared !== now.declared) {
			for (const [thing, declaration] of now.declared) {
				const was = before.declared.get(thing);
				if (was === undefined || !sameDeclaration(was, declaration)) things.add(thing);
			}
			for (const thing of before.declared.keys()) if (!now.declared.has(thing)) things.add(thing);
		}
		const access = new Set<KindName>();
		lockChange(before, now, { kinds: changedKinds, things, access });
		return { kinds: changedKinds, things, catalog, access };
	}

	/**
	 * The keepers' declarations resolved per id: the strongest layer's for each, what it runs by its kind's hooks (none
	 * for a kind without runs, or a prepared value the kind's schema refuses: it lists nothing).
	 */
	#declared(): ReadonlyMap<ThingId, Declaration> {
		const declarations = this.#sources.declarations();
		if (declarations.length === 0) return NO_DECLARED;
		const pi = this.#sources.pi();
		const hooks = this.#sources.hooks();
		const declared = new Map<ThingId, Declaration>();
		for (const { keeper, kind, key, layer, prepared, file } of declarations) {
			const thing = derivedId(pi, kind, key);
			const was = declared.get(thing);
			if (was !== undefined && atLeast(was.layer, layer)) continue;
			const runs = hooks.get(kind)?.value.policy?.restrict?.runs;
			const fits = runs !== undefined && checkValue(runs.prepared, prepared) === undefined;
			declared.set(thing, { layer, keeper, file, runs: fits ? runs.runsOf(prepared) : null });
		}
		return declared;
	}

	/** The locked keeps resolved per id; the installed map while they say the same. */
	#keeps(before: PolicyNow | undefined): PolicyNow["keeps"] {
		const keeps = this.#sources.keeps();
		if (keeps.length === 0) return NO_KEEPS;
		const pi = this.#sources.pi();
		const resolved = new Map(keeps.map(({ kind, key, lock }) => [derivedId(pi, kind, key), lock] as const));
		if (before === undefined || before.keeps.size !== resolved.size) return resolved;
		for (const [thing, lock] of resolved) {
			const was = before.keeps.get(thing);
			if (was?.kind !== lock.kind || was.field !== lock.field) return resolved;
		}
		return before.keeps;
	}
}

/**
 * The device-policy entries of `layers` under `compiled`, `unrestrictable` the interfaces it may not restrict (see
 * `InstalledPolicy.entries`).
 */
function entriesOf(
	layers: readonly LayerTaken[],
	compiled: CompiledPolicy,
	unrestrictable: ReadonlySet<KindName | "">,
	kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>,
	workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>,
): readonly ConfigEntryReport[] {
	// The kinds each key binds, grouped once: by their own name and by the interface they implement.
	let bound: Map<string, RegisteredKind[]> | undefined;
	const boundBy = (key: string): readonly RegisteredKind[] => {
		if (bound === undefined) {
			bound = new Map();
			const add = (name: string, kind: RegisteredKind) => {
				const list = bound!.get(name);
				if (list === undefined) bound!.set(name, [kind]);
				else list.push(kind);
			};
			for (const { value } of kinds.values()) {
				add(value.name, value);
				if (value.policy.implements !== "" && value.policy.implements !== value.name)
					add(value.policy.implements, value);
			}
		}
		return bound.get(key) ?? NO_REGISTERED;
	};
	const entries: ConfigEntryReport[] = [];
	for (const { input } of layers) {
		// The Pi's own file restricts nothing; an unreadable layer has no entries (the reader reports it itself).
		if (input.layer === "pi" || input.unreadable !== undefined) continue;
		for (const [key, entry] of Object.entries(input.kinds)) {
			const fields = (["make", "allow", "deny"] as const).filter((field) => entry[field] !== undefined);
			if (fields.length === 0) continue;
			// Names whatever the `kinds` key says: a kind, an interface, or neither (a key matches only a registered name).
			const name = key as KindName;
			const { status, text } = workspaceKinds.has(name)
				? WORKSPACE_KIND_ENTRY
				: unrestrictable.has(name)
					? UNRESTRICTABLE_ENTRY
					: entryOutcome(key, input.layer, compiled, boundBy(key));
			for (const field of fields) entries.push({ at: kindPointer(key, field), layer: input.layer, status, text });
		}
	}
	return entries;
}

/** No registered kinds. */
const NO_REGISTERED: readonly RegisteredKind[] = [];

/** An entry on an interface its owner lets no policy restrict (the vault's): never applied, whatever implements it. */
const UNRESTRICTABLE_ENTRY: Pick<ConfigEntryReport, "status" | "text"> = {
	status: "not-applied",
	text: "this interface can't be restricted",
};

/** An entry on a workspace kind: never applied. */
const WORKSPACE_KIND_ENTRY: Pick<ConfigEntryReport, "status" | "text"> = {
	status: "not-applied",
	text: "workspace kinds can't be restricted",
};

/**
 * What came of `layer`'s entry for `kinds` key `key` under `compiled`, `bound` the kinds registered now it names (the
 * kind of that name, the kinds implementing that interface): applied, waiting for one to register, or not applied (a
 * kind that can't be restricted, a restriction that can't be applied: the kind is then blocked whole).
 */
function entryOutcome(
	key: string,
	layer: ConfigLayer,
	compiled: CompiledPolicy,
	bound: readonly RegisteredKind[],
): Pick<ConfigEntryReport, "status" | "text"> {
	if (bound.length === 0) return { status: "waiting", text: "applies once a kind of this name registers" };
	for (const value of bound) {
		const p = compiled.of(value.policy);
		if (p?.invalid !== undefined && p.invalid.by === layer)
			return { status: "applied", text: `${value.name} is unavailable: ${p.invalid.reason}` };
		if (p?.problems.some((problem) => problem.layer === layer && problem.at === kindPointer(key)))
			return { status: "not-applied", text: `${value.name} can't be restricted` };
	}
	return { status: "applied", text: "applied" };
}

/** No declarations, no keeps. */
const NO_DECLARED: ReadonlyMap<ThingId, Declaration> = new Map();
const NO_KEEPS: PolicyNow["keeps"] = new Map();

/** The first install: nothing was judged before it. */
const NOTHING_CHANGED: PolicyChange = { kinds: new Set(), things: new Set(), catalog: false, access: new Set() };

/** Whether the catalog's refusal of kind `facts` (`makes.ts` `policyRefusalOf`: why and by which layer) differs. */
function refusalChanged(before: PolicyNow, was: KindFacts, now: PolicyNow, facts: KindFacts): boolean {
	const a = policyRefusalOf(before, was);
	const b = policyRefusalOf(now, facts);
	return a?.key !== b?.key || a?.by !== b?.by;
}

/** Whether two resolved declarations maps say the same, id by id and field by field. */
function sameDeclared(a: ReadonlyMap<ThingId, Declaration>, b: ReadonlyMap<ThingId, Declaration>): boolean {
	if (a.size !== b.size) return false;
	for (const [thing, declaration] of a) {
		const other = b.get(thing);
		if (other === undefined || !sameDeclaration(declaration, other)) return false;
	}
	return true;
}

/** Whether two declarations say the same. */
function sameDeclaration(a: Declaration, b: Declaration): boolean {
	if (a.layer !== b.layer || a.keeper !== b.keeper || a.file !== b.file) return false;
	return a.runs === null || b.runs === null ? a.runs === b.runs : sameRuns(a.runs, b.runs);
}

/** Each workspace kind's facts, built once per registration (collected with it). */
const WORKSPACE_FACTS = new WeakMap<WorkspaceKindInfo, KindFacts>();

/** Workspace kind `info`'s facts (see `WORKSPACE_FACTS`). */
function workspaceFacts(info: WorkspaceKindInfo): KindFacts {
	let facts = WORKSPACE_FACTS.get(info);
	if (facts === undefined) {
		facts = workspaceFactsOf(info.name);
		WORKSPACE_FACTS.set(info, facts);
	}
	return facts;
}

/** The report of `compiled` over the layers taken and the kinds registered now (see `PolicyReport`). */
function reportOf(
	compiled: CompiledPolicy,
	layers: readonly LayerTaken[],
	kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>,
	workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>,
): PolicyReport {
	const reported: PolicyReport["kinds"][number][] = [];
	const add = (name: KindName, policy: KindPolicy | undefined) => {
		if (policy === undefined) return;
		const by = policy.invalid?.by ?? strongest(policy);
		reported.push({
			name,
			...(by === undefined
				? {}
				: {
						restriction: {
							make: policy.make.rule,
							allow: policy.allow.reduce((sum, { matchers }) => sum + matchers.length, 0),
							deny: policy.deny.length,
							by,
						},
					}),
			problems: [...policy.problems],
		});
	};
	for (const [name, { value }] of kinds) add(name, compiled.of(value.policy));
	for (const [name, { value }] of workspaceKinds) add(name, compiled.of(workspaceFacts(value)));
	reported.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	return {
		generation: compiled.generation,
		layers: layers.map(({ input, state }) => ({ layer: input.layer, label: input.label, read: state })),
		kinds: reported,
		problems: [...compiled.problems],
	};
}

/** The sources of layer read `read` as people read them (a held layer's last good sources). */
function sourcesOf(read: LayerRead<unknown>): readonly string[] {
	if (read.kind === "read") return read.sources.map(({ source }) => configSourceText(source));
	if (read.kind === "unreadable" && read.held !== undefined)
		return read.held.sources.map(({ source }) => configSourceText(source));
	return [];
}
