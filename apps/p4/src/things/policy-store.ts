// The things store's installed policy (`PolicyNow`, `policy.ts`): what the store compiles from `pi.json`'s state, the
// keepers' declarations and the kinds registered now, installed together, with what each install changed (the kinds
// and things to judge again, and whether the make catalog's refusals changed) and the report people and `p4 config`
// read. One per store attempt; its owner installs a config state only when it is newer than the installed one.

import type { ConfigLayer, KindName, TableItem, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type ConfigEntryReport,
	type ConfigGeneration,
	type ConfigState,
	checkValue,
	type KeptDeclaration,
} from "@earendil-works/p4/v1/server";
import type { AdminPiConfig, PiConfig } from "../config/pi-config.ts";
import type { KindHook, RegisteredKind } from "./contract.server.ts";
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
	sameRuns,
	strongest,
} from "./policy-compile.ts";
import { adminInputOf, type LayerTaken, piInputOf } from "./policy-inputs.ts";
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
	readonly declarations: () => readonly KeptDeclaration[];
	readonly keeps: () => readonly LockedKeep[];
	/** The kinds the store recorded (every kind a thing was ever made of): those with rows but no registration. */
	readonly recorded: () => Iterable<KindName>;
};

/** The installed policy of one store attempt (see the file's head). */
export class InstalledPolicy {
	readonly #sources: PolicySources;
	#layers: readonly LayerTaken[] = [];
	#now: PolicyNow | undefined;
	#report: PolicyReport | undefined;
	/** The registered kinds the installed snapshot was judged against: what a registration change compares. */
	#kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>> = new Map();

	constructor(sources: PolicySources) {
		this.#sources = sources;
	}

	/** The installed snapshot; `undefined` before the first config state. */
	get now(): PolicyNow | undefined {
		return this.#now;
	}

	/** The installed snapshot's report; `undefined` before the first config state. */
	get report(): PolicyReport | undefined {
		return this.#report;
	}

	/**
	 * The report of the installed policy's device-policy entries for `pi.json`'s owners' reports (`p4 config`): each
	 * restricting layer's `make`, `allow` and `deny` of each `kinds` key, applied to the kinds registered now, waiting
	 * for one, or not applied (with why, value-free).
	 */
	entries(): readonly ConfigEntryReport[] {
		const now = this.#now;
		if (now === undefined) return [];
		const kinds = this.#sources.kinds();
		const workspaceKinds = this.#sources.workspaceKinds();
		const entries: ConfigEntryReport[] = [];
		for (const { input } of this.#layers) {
			if (input.layer === "pi") continue;
			if (input.unreadable !== undefined) {
				entries.push({ at: "/kinds", layer: input.layer, status: "held", text: input.unreadable });
				continue;
			}
			for (const [key, entry] of Object.entries(input.kinds)) {
				const fields = (["make", "allow", "deny"] as const).filter((field) => entry[field] !== undefined);
				if (fields.length === 0) continue;
				const { status, text } = entryOutcome(key, input.layer, now, kinds, workspaceKinds);
				for (const field of fields) entries.push({ at: kindPointer(key, field), layer: input.layer, status, text });
			}
		}
		return entries;
	}

	/** Installs `pi.json`'s state `state` when it is newer than the installed one; answers what changed (else none). */
	config(state: ConfigState<PiConfig, AdminPiConfig>): PolicyChange | undefined {
		const installed = this.#now?.compiled.generation;
		if (installed !== undefined && state.generation <= installed) return undefined;
		this.#layers = [adminInputOf(state.layers.admin), piInputOf(state.layers.pi)];
		return this.#install(this.#compile(state.generation), this.#declared());
	}

	/**
	 * The registered kinds or their hooks changed (a plugin loaded, reloaded or went): the declarations resolved again
	 * (what a kind's things run), the kinds whose registration changed judged again; none before the first state.
	 */
	kindsChanged(): PolicyChange | undefined {
		const now = this.#now;
		if (now === undefined) return undefined;
		return this.#install(now.compiled, this.#declared());
	}

	/** The keepers' declarations or the locked keeps changed: resolved again; none before the first state. */
	declarationsChanged(): PolicyChange | undefined {
		const now = this.#now;
		if (now === undefined) return undefined;
		return this.#install(now.compiled, this.#declared());
	}

	/** A compile of the layers taken last at `generation`, its unchanged kinds' policies kept from the installed one. */
	#compile(generation: ConfigGeneration): CompiledPolicy {
		return compilePolicy(
			this.#layers.map(({ input }) => input),
			{ generation, home: this.#sources.home },
			this.#now?.compiled,
		);
	}

	/** Installs `compiled` with `declared`, F2's lock states kept: the new snapshot, its report and what changed. */
	#install(compiled: CompiledPolicy, declared: ReadonlyMap<ThingId, Declaration>): PolicyChange {
		const before = this.#now;
		const kinds = this.#sources.kinds();
		const now: PolicyNow = {
			compiled,
			gates: before?.gates ?? NO_GATES,
			locked: before?.locked ?? NO_LOCKED,
			declared: before !== undefined && sameDeclared(before.declared, declared) ? before.declared : declared,
			keeps: this.#keeps(before),
		};
		// Every registered kind read from the new compile now, before any later one exists: its policy is recorded at this
		// install's turn, so a reader asking late keeps the identity (`compilePolicy`'s precondition).
		for (const { value } of kinds.values()) compiled.of(value.policy);
		const change = before === undefined ? NOTHING_CHANGED : this.#changed(before, now, kinds);
		this.#now = now;
		this.#kinds = kinds;
		this.#report = reportOf(compiled, this.#layers, kinds, this.#sources.workspaceKinds());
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
		return { kinds: changedKinds, things, catalog, access: NO_KINDS };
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
 * What came of `layer`'s entry for `kinds` key `key` under `now`: applied to a kind (or the kinds of an interface)
 * registered now, waiting for one to register, or not applied (a workspace kind, a kind that can't be restricted, a
 * restriction that can't be applied: the kind is then blocked whole).
 */
function entryOutcome(
	key: string,
	layer: ConfigLayer,
	now: PolicyNow,
	kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>,
	workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>,
): Pick<ConfigEntryReport, "status" | "text"> {
	if (workspaceKinds.has(key as KindName))
		return { status: "not-applied", text: "workspace kinds can't be restricted" };
	const bound = [...kinds.values()].filter(({ value }) => value.name === key || value.policy.implements === key);
	if (bound.length === 0) return { status: "waiting", text: "applies once a kind of this name registers" };
	for (const { value } of bound) {
		const p = now.compiled.of(value.policy);
		if (p?.invalid !== undefined && p.invalid.by === layer)
			return { status: "applied", text: `${value.name} is unavailable: ${p.invalid.reason}` };
		if (p?.problems.some((problem) => problem.layer === layer && problem.at === kindPointer(key)))
			return { status: "not-applied", text: `${value.name} can't be restricted` };
	}
	return { status: "applied", text: "applied" };
}

/** No kinds (F3's installs change no kind's access: only a lock entering or leaving does). */
const NO_KINDS: ReadonlySet<KindName> = new Set();

/** No gates, no locks, no declarations, no keeps. */
const NO_GATES: PolicyNow["gates"] = new Map();
const NO_LOCKED: PolicyNow["locked"] = new Map();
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
