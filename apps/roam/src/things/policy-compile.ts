// Device policy's compile (target §4, "Policy"): the config layers' `kinds` entries merged per kind into its
// restrictions and a seeded kind's values and lock (`compilePolicy`, `KindPolicy`; the values part is
// `policy-values.ts`), and the matchers that judge what a thing runs against them. Pure: the things store compiles at
// each install, the judgements (`policy.ts`) read the result synchronously.

import type { JsonValue, KindName, MessageData, Static } from "@earendil-works/pi-roam/v1";
import { CONFIG_LAYERS, type ConfigGeneration, type ConfigLayer } from "../api/v1/shared/config-layer.ts";
import { pathBelow } from "../api/v1/shared/full-paths.ts";
import { pointerOf } from "../config/display.ts";
import type { KindFacts } from "./kind-facts.ts";
import { messages } from "./messages.ts";
import { type KindValues, kindValuesOf, type ValueEntry, valueEntriesOf } from "./policy-values.ts";
import type { RunsStored } from "./tables.ts";
import { sameValue } from "./world-rows.ts";

/** The layers that may restrict: device policy and the organization's (the Pi's own file never restricts). */
export type RestrictingLayer = Exclude<ConfigLayer, "pi">;

/** A kind's `make` rule: as the kind's own `make` says, only things a strong enough file lists, or none at all. */
export type MakeRule = "kind" | "listed" | "none";

/**
 * A pattern `allow`/`deny` match (compare `ThingRuns`, a fact), tagged by `layerInputOf` from the file's matcher. Folders
 * arrive canonical: the config read realpaths them while validating, so the store has no async step.
 */
export type Matcher =
	| { readonly kind: "url"; readonly url: string }
	| {
			readonly kind: "command";
			readonly command: string;
			readonly args?: readonly string[];
			readonly folder?: string;
	  };

/**
 * What a thing runs, placed (`RunsStored`'s shape): a URL, or a program with its arguments and folder (`null`: the
 * server's home, `compilePolicy`'s `home` resolves it).
 */
export type ThingRuns = Static<typeof RunsStored>;

/**
 * One layer as the store takes it (`policy-inputs.ts` `layerInputOf`: the tagging step). `unreadable`: the layer
 * can't be read and nothing is held for it (its reason, value-free): every kind a restriction could govern is invalid
 * until a good read.
 */
export type LayerInput = {
	readonly layer: ConfigLayer;
	/** The layer's file as people read it: "device policy", "pi.json". */
	readonly label: string;
	readonly kinds: Readonly<Record<string, KindEntry>>;
	readonly unreadable: string | undefined;
};

/** One `kinds` entry of a layer: F2's value and lock, F3's restrictions (only a restricting layer's apply). */
export type KindEntry = {
	readonly value?: Readonly<Record<string, JsonValue>>;
	readonly lock?: boolean;
	readonly make?: MakeRule;
	readonly allow?: readonly Matcher[];
	readonly deny?: readonly Matcher[];
};

/** An entry left out or a kind blocked, value-free: where (a pointer into the file) and why. */
export type PolicyProblem = { readonly layer: ConfigLayer; readonly at: string; readonly why: MessageData };

/** A matcher compiled once per compile: a URL as its origin and normalized path names, a command as written. */
export type CompiledMatcher =
	| { readonly kind: "url"; readonly origin: string; readonly path: readonly string[] }
	| {
			readonly kind: "command";
			readonly command: string;
			readonly args: readonly string[] | undefined;
			readonly folder: string | undefined;
			/** Where a command run with no folder runs: the server's home. */
			readonly home: string;
	  };

/** A kind's merged policy (`CompiledPolicy.of`). */
export type KindPolicy = {
	/** The strictest `make` any restricting layer sets, and that layer (`kind` and none: no layer sets one). */
	readonly make:
		| { readonly rule: "kind"; readonly by: undefined }
		| { readonly rule: "listed" | "none"; readonly by: RestrictingLayer };
	/** Each layer's `allow`: every one must admit. */
	readonly allow: readonly { readonly by: RestrictingLayer; readonly matchers: readonly CompiledMatcher[] }[];
	/** Every layer's `deny`: any one refuses. */
	readonly deny: readonly { readonly by: RestrictingLayer; readonly matcher: CompiledMatcher }[];
	/** Blocked whole: a restriction that can't be applied as written (fail closed). */
	readonly invalid: { readonly by: RestrictingLayer; readonly reason: string } | undefined;
	/** A seeded kind's values from the files: per field, its value and layer (compared with `sameValue`; no hash). */
	readonly values: ReadonlyMap<string, { readonly value: JsonValue; readonly by: ConfigLayer }>;
	/**
	 * The lock a layer requests on a seeded kind and the fields it names (every value field of a kind whose lock
	 * withholds ticks; else the fields the files set, all of them for a lock with no value).
	 */
	readonly lock: { readonly by: ConfigLayer; readonly fields: readonly string[] } | undefined;
	/** Entries known only against this kind (a kind that can't be restricted, a workspace kind): reported, not applied. */
	readonly problems: readonly PolicyProblem[];
};

/** One compile, pure. Immutable; a new object per input. */
export type CompiledPolicy = {
	/** The config state's generation it was compiled from. */
	readonly generation: ConfigGeneration;
	/**
	 * Kind `facts`' merged policy (`undefined`: nothing applies to it), memoized per facts object; a kind whose merged
	 * policy equals the previous compile's (field by field) gets that compile's object, so a change is told by identity.
	 */
	of(facts: KindFacts): KindPolicy | undefined;
	/**
	 * Whether any layer sets a `make`, `allow` or `deny` at all: a thing of a kind with no registration is then held
	 * back from use ("unregistered").
	 */
	readonly restricts: boolean;
	/** Problems of the layers themselves, whatever kinds register: a matcher that doesn't parse, a layer unreadable. */
	readonly problems: readonly PolicyProblem[];
};

/**
 * Compiles `layers` (in any order: each names its layer) at `at`'s generation, a command run with no folder placed in
 * `home`, the interfaces device policy may not restrict being `unrestrictable` (an owner registered with no
 * `thingInterface` `restrict`; any other interface binds, its owner's registration missing too: fail closed while it
 * reloads or is off). `previous`: a kind whose merged policy is unchanged keeps its `KindPolicy` object. Identity holds when each
 * compile is asked for every kind it will judge before the next compile is made (the store reads every registered
 * kind at each install): an older compile asked late records nothing over a newer one, so a kind it is the first to
 * read gets a new object from the next compile.
 */
export function compilePolicy(
	layers: readonly LayerInput[],
	at: {
		readonly generation: ConfigGeneration;
		readonly home: string;
		readonly unrestrictable: ReadonlySet<KindName | "">;
	},
	previous?: CompiledPolicy,
): CompiledPolicy {
	const problems: PolicyProblem[] = [];
	const entries = new Map<string, LayerEntry[]>();
	const unreadable: { by: RestrictingLayer; reason: string }[] = [];
	let restricts = false;
	for (const input of [...layers].sort(strongestFirst)) {
		const layer = input.layer;
		if (layer === "pi") continue;
		if (input.unreadable !== undefined) {
			unreadable.push({ by: layer, reason: input.unreadable });
			problems.push({ layer, at: "", why: messages.message("policyLayerUnreadable", layer) });
			restricts = true;
			continue;
		}
		for (const [key, entry] of Object.entries(input.kinds)) {
			if (entry.make === undefined && entry.allow === undefined && entry.deny === undefined) continue;
			restricts = true;
			const compiled = compileEntry(layer, key, entry, at.home, problems);
			const list = entries.get(key);
			if (list === undefined) entries.set(key, [compiled]);
			else list.push(compiled);
		}
	}
	// Every layer's values and locks, the Pi's own file's too (it sets values; only restricting layers restrict).
	const valueEntries = valueEntriesOf(layers);
	const lineage =
		previous === undefined
			? { newest: 0, kinds: new WeakMap<KindFacts, KindPolicy | null>() }
			: LINEAGES.get(previous)!;
	const turn = ++lineage.newest;
	const memo = new WeakMap<KindFacts, KindPolicy | null>();
	const compiled: CompiledPolicy = {
		generation: at.generation,
		restricts,
		problems,
		of: (facts) => {
			const known = memo.get(facts);
			if (known !== undefined) return known ?? undefined;
			const own = entries.get(facts.kind) ?? NO_ENTRIES;
			const shared = facts.implements === "" ? NO_ENTRIES : (entries.get(facts.implements) ?? NO_ENTRIES);
			const values = kindValuesOf(
				facts,
				valueEntries.get(facts.kind) ?? NO_VALUE_ENTRIES,
				facts.implements === "" ? NO_VALUE_ENTRIES : (valueEntries.get(facts.implements) ?? NO_VALUE_ENTRIES),
			);
			const merged = withValues(
				kindPolicyOf(
					facts,
					own,
					shared,
					facts.implements !== "" && !at.unrestrictable.has(facts.implements),
					unreadable,
				),
				values,
			);
			const before = lineage.kinds.get(facts);
			const policy =
				before !== undefined && sameKindPolicy(before ?? undefined, merged) ? (before ?? undefined) : merged;
			// Only the newest compile records: an older one asked late would overwrite the newest record with its own
			// policy, and the next compile would then hand the kind a new object for an unchanged policy (a spurious wake).
			if (turn === lineage.newest || before === undefined) lineage.kinds.set(facts, policy ?? null);
			memo.set(facts, policy ?? null);
			return policy;
		},
	};
	LINEAGES.set(compiled, lineage);
	return compiled;
}

/** One layer's restricting entry for one `kinds` key, its matchers compiled. */
type LayerEntry = {
	readonly layer: RestrictingLayer;
	readonly key: string;
	readonly entry: KindEntry;
	readonly allow: CompiledList | undefined;
	readonly deny: CompiledList | undefined;
};

/** A compiled `allow` or `deny`: its matchers, or the reason one of them can't be applied. */
type CompiledList =
	| { readonly kind: "matchers"; readonly matchers: readonly CompiledMatcher[] }
	| { readonly kind: "bad"; readonly reason: string };

/** No entries for a key. */
const NO_ENTRIES: readonly LayerEntry[] = [];

/** No value entries for a key. */
const NO_VALUE_ENTRIES: readonly ValueEntry[] = [];

/** Kind policy `restricts` with the values and lock `values` beside it (`undefined`: none names the kind). */
function withValues(restricts: KindPolicy | undefined, values: KindValues | undefined): KindPolicy | undefined {
	if (values === undefined) return restricts;
	const base = restricts ?? UNRESTRICTED;
	return { ...base, values: values.values, lock: values.lock, problems: [...base.problems, ...values.problems] };
}

/**
 * What the compiles of one store merged per kind (keyed by the facts object, so a kind's record goes with its
 * registration; `null`: nothing applied) and the newest compile's turn. Each compile shares its predecessor's lineage,
 * never the predecessor itself: a chain of compiles holds nothing old.
 */
type Lineage = { newest: number; readonly kinds: WeakMap<KindFacts, KindPolicy | null> };

/** Each compile's lineage, by compile (collected with it). */
const LINEAGES = new WeakMap<CompiledPolicy, Lineage>();

/** Layers in strength order (`CONFIG_LAYERS`: admin, organization, pi). */
function strongestFirst(a: LayerInput, b: LayerInput): number {
	return CONFIG_LAYERS.indexOf(a.layer) - CONFIG_LAYERS.indexOf(b.layer);
}

/** Whether layer `layer` is at least as strong as `than`. */
export function atLeast(layer: ConfigLayer, than: ConfigLayer): boolean {
	return CONFIG_LAYERS.indexOf(layer) <= CONFIG_LAYERS.indexOf(than);
}

/** `entry` of `key` in `layer` compiled; a matcher that doesn't parse is reported into `problems`. */
function compileEntry(
	layer: RestrictingLayer,
	key: string,
	entry: KindEntry,
	home: string,
	problems: PolicyProblem[],
): LayerEntry {
	const list = (field: "allow" | "deny"): CompiledList | undefined => {
		const matchers = entry[field];
		if (matchers === undefined) return undefined;
		const compiled: CompiledMatcher[] = [];
		for (let index = 0; index < matchers.length; index++) {
			const matcher = compileMatcher(matchers[index]!, home);
			if (matcher === undefined) {
				problems.push({
					layer,
					at: kindPointer(key, field, String(index)),
					why: messages.message("policyBadMatcher"),
				});
				return { kind: "bad", reason: `${field} ${index}: not a URL with an origin` };
			}
			compiled.push(matcher);
		}
		return { kind: "matchers", matchers: compiled };
	};
	return { layer, key, entry, allow: list("allow"), deny: list("deny") };
}

/** Matcher `matcher` compiled (a folder-less command matcher stays folder-less); `undefined`: a URL that won't parse. */
function compileMatcher(matcher: Matcher, home: string): CompiledMatcher | undefined {
	if (matcher.kind === "command")
		return { kind: "command", command: matcher.command, args: matcher.args, folder: matcher.folder, home };
	const parts = urlParts(matcher.url);
	if (parts === undefined) return undefined;
	// A prefix's last empty name (`/docs/`) is no name: `/docs/` and `/docs` cover the same paths.
	const path = parts.path.at(-1) === "" ? parts.path.slice(0, -1) : parts.path;
	return { kind: "url", origin: parts.origin, path };
}

/** A URL as matchers compare it: its origin and its path's names, normalized (`urlParts`). */
export type UrlParts = { readonly origin: string; readonly path: readonly string[] };

/**
 * URL `text` as matchers compare it: its origin (http and https only) and its path's names, each percent-escape of an
 * unreserved character decoded and the rest upper-cased (beyond WHATWG's own normalization: `%7e` and `~` are one
 * name); `undefined`: not such a URL.
 */
export function urlParts(text: string): UrlParts | undefined {
	const url = URL.parse(text);
	if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) return undefined;
	return { origin: url.origin, path: url.pathname.split("/").slice(1).map(normalEscapes) };
}

/** Path name `name` with its percent-escapes normalized (see `urlParts`). */
function normalEscapes(name: string): string {
	return name.replace(/%([0-9a-fA-F]{2})/g, (code, hex: string) => {
		const char = String.fromCharCode(Number.parseInt(hex, 16));
		return UNRESERVED.test(char) ? char : code.toUpperCase();
	});
}

/** RFC 3986's unreserved characters. */
const UNRESERVED = /^[A-Za-z0-9\-._~]$/;

/**
 * Kind `facts`' policy from its own entries `own` and its interface's `shared` (each strongest first; `viaInterface`:
 * its interface is one device policy may restrict), with the restricting layers that can't be read. Within a layer the
 * kind's own field beats its interface's; across layers `make` is the strictest, every `allow` must admit and any
 * `deny` refuses. A seeded kind is never restricted (its seed exists whatever the policy: `kind-facts.ts`).
 */
function kindPolicyOf(
	facts: KindFacts,
	own: readonly LayerEntry[],
	shared: readonly LayerEntry[],
	viaInterface: boolean,
	unreadable: readonly { readonly by: RestrictingLayer; readonly reason: string }[],
): KindPolicy | undefined {
	const problems: PolicyProblem[] = [];
	if (facts.level === "workspace" || facts.seeded) {
		const why = messages.message(facts.level === "workspace" ? "policyWorkspaceKind" : "policyNotRestrictable");
		for (const entry of own) problems.push({ layer: entry.layer, at: kindPointer(entry.key), why });
		return problems.length === 0 ? undefined : { ...UNRESTRICTED, problems };
	}
	// A kind's own entry needs its `restrict`; its interface's binds it when the interface may be restricted, whatever
	// the kind declares (a third party's kind can't escape its interface's `make` by declaring none).
	const ownApplies = facts.restrict !== "none";
	const why = messages.message("policyNotRestrictable");
	if (!ownApplies) for (const entry of own) problems.push({ layer: entry.layer, at: kindPointer(entry.key), why });
	if (!viaInterface)
		for (const entry of shared) problems.push({ layer: entry.layer, at: kindPointer(entry.key), why });
	const bound = viaInterface ? shared : NO_ENTRIES;
	let make: KindPolicy["make"] = UNRESTRICTED.make;
	const allow: { by: RestrictingLayer; matchers: readonly CompiledMatcher[] }[] = [];
	const deny: { by: RestrictingLayer; matcher: CompiledMatcher }[] = [];
	let invalid: KindPolicy["invalid"];
	const fail = (by: RestrictingLayer, reason: string) => {
		if (invalid === undefined) invalid = { by, reason };
	};
	// A layer that can't be read governs every kind a readable one could: the restrictable ones, and every kind
	// implementing an interface device policy may restrict.
	if (ownApplies || viaInterface) for (const { by, reason } of unreadable) fail(by, reason);
	for (const layer of RESTRICTING) {
		const mine = ownApplies ? own.find((entry) => entry.layer === layer) : undefined;
		const theirs = bound.find((entry) => entry.layer === layer);
		if (mine === undefined && theirs === undefined) continue;
		const rule = mine?.entry.make ?? theirs?.entry.make;
		if (rule !== undefined && rule !== "kind" && STRICTNESS[rule] > STRICTNESS[make.rule]) make = { rule, by: layer };
		for (const [field, list] of [
			["allow", mine?.allow ?? theirs?.allow],
			["deny", mine?.deny ?? theirs?.deny],
		] as const) {
			if (list === undefined) continue;
			if (facts.restrict !== "runs") {
				// Told its owner too: a kind that can only be kept from being made has nothing to allow or deny.
				const key = (mine?.[field] === undefined ? theirs : mine)!.key;
				problems.push({ layer, at: kindPointer(key, field), why: messages.message("policyNeedsRuns", field) });
				fail(layer, `${field} needs what the kind's things run`);
				continue;
			}
			if (list.kind === "bad") {
				fail(layer, list.reason);
				continue;
			}
			if (field === "allow") allow.push({ by: layer, matchers: list.matchers });
			else for (const matcher of list.matchers) deny.push({ by: layer, matcher });
		}
	}
	if (make.by === undefined && allow.length === 0 && deny.length === 0 && invalid === undefined)
		return problems.length === 0 ? undefined : { ...UNRESTRICTED, problems };
	return { make, allow, deny, invalid, values: UNRESTRICTED.values, lock: undefined, problems };
}

/** The JSON pointer of kind entry `key` in a file's `kinds` (its `segments` below it), escaped. */
export function kindPointer(key: string, ...segments: readonly string[]): string {
	return pointerOf(["kinds", key, ...segments]);
}

/** The restricting layers, strongest first. */
const RESTRICTING: readonly RestrictingLayer[] = ["admin", "organization"];

/** How strict each `make` rule is: the strictest any layer sets wins. */
const STRICTNESS: Readonly<Record<MakeRule, number>> = { kind: 0, listed: 1, none: 2 };

/** A kind nothing restricts. */
const UNRESTRICTED: KindPolicy = {
	make: { rule: "kind", by: undefined },
	allow: [],
	deny: [],
	invalid: undefined,
	values: new Map(),
	lock: undefined,
	problems: [],
};

/** The strongest layer restricting `p` (`undefined`: none does). A plain walk: it runs for every unjudged row. */
export function strongest(p: KindPolicy): RestrictingLayer | undefined {
	for (const layer of RESTRICTING) {
		if (p.make.by === layer) return layer;
		for (const { by } of p.allow) if (by === layer) return layer;
		for (const { by } of p.deny) if (by === layer) return layer;
	}
	return undefined;
}

/** Whether two merged policies say the same, field by field, provenance and problems included. */
function sameKindPolicy(a: KindPolicy | undefined, b: KindPolicy | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return (
		a.make.rule === b.make.rule &&
		a.make.by === b.make.by &&
		sameList(a.allow, b.allow, (x, y) => x.by === y.by && sameList(x.matchers, y.matchers, sameCompiled)) &&
		sameList(a.deny, b.deny, (x, y) => x.by === y.by && sameCompiled(x.matcher, y.matcher)) &&
		(a.invalid === undefined || b.invalid === undefined
			? a.invalid === b.invalid
			: a.invalid.by === b.invalid.by && a.invalid.reason === b.invalid.reason) &&
		sameValues(a.values, b.values) &&
		(a.lock === undefined || b.lock === undefined
			? a.lock === b.lock
			: a.lock.by === b.lock.by && sameList(a.lock.fields, b.lock.fields, (x, y) => x === y)) &&
		sameList(a.problems, b.problems, (x, y) => x.layer === y.layer && x.at === y.at && sameMessage(x.why, y.why))
	);
}

/** Whether two lists are equal item by item by `same`. */
function sameList<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean {
	return a.length === b.length && a.every((x, i) => same(x, b[i]!));
}

/** Whether two compiled matchers say the same. */
function sameCompiled(a: CompiledMatcher, b: CompiledMatcher): boolean {
	if (a.kind === "url") return b.kind === "url" && a.origin === b.origin && sameNames(a.path, b.path);
	return (
		b.kind === "command" &&
		a.command === b.command &&
		a.folder === b.folder &&
		a.home === b.home &&
		(a.args === undefined || b.args === undefined ? a.args === b.args : sameNames(a.args, b.args))
	);
}

/** Whether two F2 value maps say the same, field by field. */
function sameValues(a: KindPolicy["values"], b: KindPolicy["values"]): boolean {
	if (a === b) return true;
	if (a.size !== b.size) return false;
	for (const [field, x] of a) {
		const y = b.get(field);
		if (y === undefined || x.by !== y.by || !sameValue(x.value, y.value)) return false;
	}
	return true;
}

/** Whether two messages as data say the same. */
export function sameMessage(a: MessageData, b: MessageData): boolean {
	return a.namespace === b.namespace && a.key === b.key && sameList(a.params, b.params, (x, y) => x === y);
}

/** Whether two lists of texts are equal, item by item. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Whether `matcher` matches `runs` (`url`: `runs`' URL as `urlParts` reads it, once per judgement; a command run
 * without a folder runs in the matcher's compile's home).
 */
export function matches(matcher: CompiledMatcher, runs: ThingRuns, url: UrlParts | undefined): boolean {
	if (matcher.kind === "url") {
		if (url === undefined || url.origin !== matcher.origin || url.path.length < matcher.path.length) return false;
		return matcher.path.every((name, at) => name === url.path[at]);
	}
	if (runs.kind !== "command" || runs.command !== matcher.command) return false;
	if (matcher.args !== undefined && !sameNames(matcher.args, runs.args)) return false;
	return matcher.folder === undefined || pathBelow(matcher.folder, runs.folder ?? matcher.home) !== undefined;
}

/** Whether two `ThingRuns` say the same, field by field. */
export function sameRuns(a: ThingRuns, b: ThingRuns): boolean {
	if (a.kind === "url") return b.kind === "url" && a.url === b.url;
	return b.kind === "command" && a.command === b.command && a.folder === b.folder && sameNames(a.args, b.args);
}
