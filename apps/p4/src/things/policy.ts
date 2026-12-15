// The policy's pure part (target §4, "Policy"): every kind's restrictions merged from the config layers
// (`compilePolicy`), the snapshot the things store installs (`PolicyNow`), and the judgements every reader makes with
// it: a row (`rowBlock`), a make (`makeBlock`), an owner's write of what a thing runs (`writeBlock`), a connection's
// attempt (`runBlock`) and a write of a locked field (`lockRefusal`, `checkLocks`). Nothing here reads a store or
// waits: the store compiles and installs, the readers judge synchronously, a transaction's check included.

import { withAbortSignal, withoutAbortSignal } from "@earendil-works/chord/context";
import {
	ChordError,
	type Context,
	forbidden,
	int,
	type JsonValue,
	type KindName,
	lit,
	type MessageData,
	type NativeWatchable,
	obj,
	oneOf,
	opt,
	type PluginName,
	type Schema,
	type Static,
	str,
	type ThingId,
	union,
} from "@earendil-works/p4/v1";
import type { KeptClaim } from "@earendil-works/p4/v1/server";
// The config layers straight from their file: `/v1` re-exports this module, a value read at load needs its source.
import { CONFIG_LAYERS, type ConfigGeneration, ConfigLayer } from "../api/v1/shared/config-layer.ts";
import { pathBelow } from "../api/v1/shared/full-paths.ts";
import type { RegisteredKind } from "./contract.server.ts";
import type { KindInfo } from "./kind.ts";
import { messages } from "./messages.ts";
import { CHANGING, RunsStored, SET, UNJUDGED } from "./tables.ts";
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

/** The schema of `ThingRuns` on the wire (`ThingBlocks`, `Things.judgedRow`): the rows' stored form. */
export const RunsSchema = RunsStored;

/** The schema of `Current` (`hooks.ts`): `Things.settleRuns`' argument. */
export const CurrentSchema = union([
	obj({ kind: lit("known"), runs: RunsSchema }),
	obj({ kind: lit("unknown"), why: str() }),
]);

/**
 * One layer as the store takes it (`policy-inputs.ts` `layerInputOf`: the tagging step). `unreadable`: the layer
 * can't be read and nothing is held for it (its reason, value-free): every restrictable kind is invalid until a good
 * read.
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

/** A kind as policy reads it, built once per registration (`RegisteredKind.policy`). */
export type KindFacts = {
	readonly kind: KindName;
	readonly level: "thing" | "workspace";
	/** The interface it implements; `""`: none. */
	readonly implements: KindName | "";
	/** Whether it may be restricted (`policy.restrict`): `make` only, or `make` and what its things run. */
	readonly restrict: "none" | "make" | "runs";
	readonly seeded: boolean;
	/** F2: per settable field, `value.file`'s schema else `fields`' (a file's merged value is checked against it). */
	readonly values: Readonly<Record<string, Schema>> | undefined;
	/** F2: `lock.withholds`; lockable = defined. */
	readonly withholds: readonly string[] | undefined;
};

/**
 * Thing kind `info`'s facts, its policy part `policy` (`thingServer`'s, once per registration: a reader never builds
 * them). Declaration policy, thrown at registration: a seeded kind can't be restricted.
 */
export function kindFactsOf(
	info: KindInfo,
	policy:
		| {
				readonly restrict?: { readonly runs?: object };
				readonly value?: {
					readonly fields: Readonly<Record<string, Schema>>;
					readonly file?: Readonly<Partial<Record<string, Schema>>>;
				};
				readonly lock?: { readonly withholds: readonly string[] };
		  }
		| undefined,
): KindFacts {
	const seeded = info.seed !== undefined;
	if (policy?.restrict !== undefined && seeded) throw new Error(`${info.name}: a seeded kind can't be restricted`);
	return {
		kind: info.name,
		level: "thing",
		implements: info.interface?.name ?? "",
		restrict: policy?.restrict === undefined ? "none" : policy.restrict.runs === undefined ? "make" : "runs",
		seeded,
		values:
			policy?.value === undefined
				? undefined
				: Object.fromEntries(
						Object.entries(policy.value.fields).map(([field, schema]) => [
							field,
							policy.value!.file?.[field] ?? schema,
						]),
					),
		withholds: policy?.lock?.withholds,
	};
}

/** Workspace kind `name`'s facts: never restrictable (an entry naming it is reported). */
export function workspaceFactsOf(name: KindName): KindFacts {
	return {
		kind: name,
		level: "workspace",
		implements: "",
		restrict: "none",
		seeded: false,
		values: undefined,
		withholds: undefined,
	};
}

/** An entry left out or a kind blocked, value-free: where (a pointer into the file) and why. */
export type PolicyProblem = { readonly layer: ConfigLayer; readonly at: string; readonly why: MessageData };

/** A thing's fact state (`tables.ts` constants). */
export type RunsState = typeof UNJUDGED | typeof SET | typeof CHANGING;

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
	/** The strictest `make` any restricting layer sets, and that layer (`undefined`: none sets one). */
	readonly make:
		| { readonly rule: "kind"; readonly by: undefined }
		| { readonly rule: "listed" | "none"; readonly by: RestrictingLayer };
	/** Each layer's `allow`: every one must admit. */
	readonly allow: readonly { readonly by: RestrictingLayer; readonly matchers: readonly CompiledMatcher[] }[];
	/** Every layer's `deny`: any one refuses. */
	readonly deny: readonly { readonly by: RestrictingLayer; readonly matcher: CompiledMatcher }[];
	/** Blocked whole: a restriction that can't be applied as written (fail closed). */
	readonly invalid: { readonly by: RestrictingLayer; readonly reason: string } | undefined;
	/** F2: per field, its value and layer (compared with `sameValue`; no hash). F2's merge fills it. */
	readonly values: ReadonlyMap<string, { readonly value: JsonValue; readonly by: ConfigLayer }>;
	/** F2: the requested lock and the fields it names. F2's merge fills it. */
	readonly lock: { readonly by: ConfigLayer; readonly fields: readonly string[] } | undefined;
	/** Entries known only against this kind (a kind that can't be restricted, a workspace kind): reported, not applied. */
	readonly problems: readonly PolicyProblem[];
};

/** One compile, pure. Immutable; a new object per input. */
export type CompiledPolicy = {
	/** The config state's generation it was compiled from. */
	readonly generation: ConfigGeneration;
	/**
	 * Kind `facts`' merged policy (`undefined`: nothing applies to it), memoized per facts object; an unchanged kind's
	 * policy is the previous compile's object, so a change is told by identity.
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

/** A keeper's declaration as the store resolved it: the strongest layer listing the id, and what it runs. */
export type Declaration = {
	readonly layer: ConfigLayer;
	readonly keeper: PluginName;
	readonly file: string;
	/** What the declared value runs (`null`: a kind without runs, or a value its kind's schema refuses). */
	readonly runs: ThingRuns | null;
};

/** A locked field: the value it must keep, or frozen (only an unchanged write passes) until its value is bound. */
export type LockedField = { readonly kind: "value"; readonly value: JsonValue } | { readonly kind: "frozen" };

/** A seeded kind's lock state: who, the seeded thing it binds, the registration it was settled for. */
export type LockEntry = {
	readonly by: ConfigLayer;
	/** The seeded thing it binds; `""` while the seed isn't made yet (every row of the kind then held back). */
	readonly seed: ThingId | "";
	/** The registration it was settled for (an identity fence). */
	readonly registration: RegisteredKind;
	/** The locked fields: each frozen from the request until its value is bound. */
	readonly fields: ReadonlyMap<string, LockedField>;
};

/** A requested lock not yet in force: being applied, or held closed with its reason. */
export type LockGate = LockEntry &
	({ readonly kind: "applying" } | { readonly kind: "heldClosed"; readonly why: string });

/** The installed snapshot: everything every reader judges by, installed together. */
export type PolicyNow = {
	readonly compiled: CompiledPolicy;
	/** Requested locks not yet in force. */
	readonly gates: ReadonlyMap<KindName, LockGate>;
	/** Locks in force. Released: absent from both maps. */
	readonly locked: ReadonlyMap<KindName, LockEntry>;
	/** The keepers' declarations, resolved per id. */
	readonly declared: ReadonlyMap<ThingId, Declaration>;
	/** The things a switch keeps while it is locked on (`LockedKeeps`), resolved per id: each its switch. */
	readonly keeps: ReadonlyMap<ThingId, LockedKeep["lock"]>;
};

/** A thing a switch keeps while it is locked on: its kind and key, and the switch (a kind's locked field). */
export type LockedKeep = {
	readonly kind: KindName;
	readonly key: string;
	readonly lock: { readonly kind: KindName; readonly field: string };
};

/** The part of the snapshot one kind's consumers depend on. */
export type PolicySlice = {
	readonly policy: KindPolicy | undefined;
	readonly gate: LockGate | undefined;
	readonly locked: LockEntry | undefined;
};

/** A thing's row as the judgements read it (the World's cached columns, or `Things.judgedRow`'s). */
export type JudgedRow = {
	readonly thing: ThingId;
	readonly runsState: RunsState;
	/** The committed value, when `SET`. */
	readonly runs: ThingRuns | undefined;
	/** Its keeper (`""`: not kept) and the keeper's file. */
	readonly keptBy: PluginName | "";
	readonly keptFile: string;
};

/** The schema of `JudgedRow` (`Things.judgedRow`'s answer). */
export const JudgedRowSchema = obj({
	thing: str(),
	runsState: int({ min: UNJUDGED, max: CHANGING }),
	runs: opt(RunsSchema),
	keptBy: str(),
	keptFile: str(),
});

/** Why a row, a make or a write is refused, and by which layer. */
export type Block = {
	readonly reason:
		| "noMake"
		| "notListed"
		| "notAllowed"
		| "checking"
		| "invalid"
		| "gone"
		| "unregistered"
		| "applying"
		| "unapplied"
		| "locked";
	/** The layer refusing (none for a reason no layer gives: a change under way, a thing gone, no registration). */
	readonly by?: ConfigLayer;
};

/** Every block's reason. */
export const BLOCK_REASONS = [
	"noMake",
	"notListed",
	"notAllowed",
	"checking",
	"invalid",
	"gone",
	"unregistered",
	"applying",
	"unapplied",
	"locked",
] as const satisfies readonly Block["reason"][];

/** The schema of `Block` (`ThingBlocks`' answer). */
export const BlockSchema = obj({ reason: oneOf(...BLOCK_REASONS), by: opt(ConfigLayer) });

/** Who writes what a thing runs: a caller of the owner's setter, or the keeper of the thing's file. */
export type Writer =
	| { readonly kind: "caller" }
	| {
			readonly kind: "keeper";
			readonly keeper: PluginName;
			readonly file: string;
			readonly generation: ConfigGeneration;
	  };

/**
 * Compiles `layers` (strongest first or not: each names its layer) at `at`'s generation, a command run with no folder
 * placed in `home`. `previous`: a kind whose merged entries are unchanged keeps its `KindPolicy` object.
 */
export function compilePolicy(
	layers: readonly LayerInput[],
	at: { readonly generation: ConfigGeneration; readonly home: string },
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
	const lineage =
		previous === undefined ? { newest: 0, kinds: new WeakMap<KindFacts, Remembered>() } : LINEAGES.get(previous)!;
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
			const before = lineage.kinds.get(facts);
			const policy =
				before !== undefined &&
				before.home === at.home &&
				sameEntries(before.own, own) &&
				sameEntries(before.shared, shared) &&
				sameUnreadable(before.unreadable, unreadable)
					? before.policy
					: kindPolicyOf(facts, own, shared, unreadable);
			// An older snapshot asked late records only what nothing newer recorded.
			if (turn === lineage.newest || before === undefined)
				lineage.kinds.set(facts, { own, shared, unreadable, home: at.home, policy });
			memo.set(facts, policy ?? null);
			return policy;
		},
	};
	LINEAGES.set(compiled, lineage);
	return compiled;
}

/** One layer's restricting entry for one `kinds` key, its matchers compiled; `bad`: a matcher that doesn't parse. */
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

/** What the last compile asked about a kind merged, and its policy: what an equal merge reuses. */
type Remembered = {
	readonly own: readonly LayerEntry[];
	readonly shared: readonly LayerEntry[];
	readonly unreadable: readonly { readonly by: RestrictingLayer; readonly reason: string }[];
	readonly home: string;
	readonly policy: KindPolicy | undefined;
};

/**
 * What the compiles of one store merged per kind (keyed by the facts object, so a kind's record goes with its
 * registration) and the newest compile's turn. Each compile shares its predecessor's lineage, never the predecessor
 * itself: a chain of compiles holds nothing old.
 */
type Lineage = { newest: number; readonly kinds: WeakMap<KindFacts, Remembered> };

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
				problems.push({ layer, at: `/kinds/${key}/${field}/${index}`, why: messages.message("policyBadMatcher") });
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

/**
 * URL `text` as matchers compare it: its origin (http and https only) and its path's names, each percent-escape of an
 * unreserved character decoded and the rest upper-cased (beyond WHATWG's own normalization: `%7e` and `~` are one
 * name); `undefined`: not such a URL.
 */
function urlParts(text: string): { readonly origin: string; readonly path: readonly string[] } | undefined {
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
 * Kind `facts`' policy from its own entries `own` and its interface's `shared` (each strongest first), with the
 * restricting layers that can't be read. Within a layer the kind's own field beats its interface's; across layers
 * `make` is the strictest, every `allow` must admit and any `deny` refuses.
 */
function kindPolicyOf(
	facts: KindFacts,
	own: readonly LayerEntry[],
	shared: readonly LayerEntry[],
	unreadable: readonly { readonly by: RestrictingLayer; readonly reason: string }[],
): KindPolicy | undefined {
	const problems: PolicyProblem[] = [];
	if (facts.level === "workspace") {
		for (const entry of own)
			problems.push({ layer: entry.layer, at: `/kinds/${entry.key}`, why: messages.message("policyWorkspaceKind") });
		return problems.length === 0 ? undefined : { ...UNRESTRICTED, problems };
	}
	// A kind's own entry needs its `restrict`; its interface's binds it either way (a third party's kind can't escape
	// its interface's `make` by declaring none).
	const ownApplies = facts.restrict !== "none";
	if (!ownApplies)
		for (const entry of own)
			problems.push({
				layer: entry.layer,
				at: `/kinds/${entry.key}`,
				why: messages.message("policyNotRestrictable"),
			});
	let make: KindPolicy["make"] = UNRESTRICTED.make;
	const allow: { by: RestrictingLayer; matchers: readonly CompiledMatcher[] }[] = [];
	const deny: { by: RestrictingLayer; matcher: CompiledMatcher }[] = [];
	let invalid: KindPolicy["invalid"];
	const fail = (by: RestrictingLayer, reason: string) => {
		if (invalid === undefined) invalid = { by, reason };
	};
	if (facts.restrict !== "none") for (const { by, reason } of unreadable) fail(by, reason);
	for (const layer of RESTRICTING) {
		const mine = ownApplies ? own.find((entry) => entry.layer === layer) : undefined;
		const theirs = shared.find((entry) => entry.layer === layer);
		if (mine === undefined && theirs === undefined) continue;
		const rule = mine?.entry.make ?? theirs?.entry.make;
		if (rule !== undefined && rule !== "kind" && STRICTNESS[rule] > STRICTNESS[make.rule]) make = { rule, by: layer };
		for (const [field, list] of [
			["allow", mine?.allow ?? theirs?.allow],
			["deny", mine?.deny ?? theirs?.deny],
		] as const) {
			if (list === undefined) continue;
			if (facts.restrict !== "runs") {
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
	return { make, allow, deny, invalid, values: NO_VALUES, lock: undefined, problems };
}

/** No F2 values (F2's merge adds them). */
const NO_VALUES: KindPolicy["values"] = new Map();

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

/** Whether two keys' entries say the same, layer by layer and field by field. */
function sameEntries(a: readonly LayerEntry[], b: readonly LayerEntry[]): boolean {
	if (a === b) return true;
	if (a.length !== b.length) return false;
	return a.every((x, i) => {
		const y = b[i]!;
		return (
			x.layer === y.layer &&
			x.entry.make === y.entry.make &&
			sameMatchers(x.entry.allow, y.entry.allow) &&
			sameMatchers(x.entry.deny, y.entry.deny)
		);
	});
}

/** Whether two matcher lists say the same, field by field. */
function sameMatchers(a: readonly Matcher[] | undefined, b: readonly Matcher[] | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.length === b.length && a.every((x, i) => sameMatcher(x, b[i]!));
}

/** Whether two matchers say the same. */
function sameMatcher(a: Matcher, b: Matcher): boolean {
	if (a.kind === "url") return b.kind === "url" && a.url === b.url;
	return (
		b.kind === "command" &&
		a.command === b.command &&
		a.folder === b.folder &&
		(a.args === undefined || b.args === undefined ? a.args === b.args : sameNames(a.args, b.args))
	);
}

/** Whether two lists of texts are equal, item by item. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Whether two lists of unreadable layers say the same. */
function sameUnreadable(
	a: readonly { readonly by: RestrictingLayer; readonly reason: string }[],
	b: readonly { readonly by: RestrictingLayer; readonly reason: string }[],
): boolean {
	return a.length === b.length && a.every((x, i) => x.by === b[i]!.by && x.reason === b[i]!.reason);
}

/** Whether `matcher` matches `runs` (a command run without a folder runs in the matcher's compile's home). */
function matches(matcher: CompiledMatcher, runs: ThingRuns): boolean {
	if (matcher.kind === "url") {
		if (runs.kind !== "url") return false;
		const parts = urlParts(runs.url);
		if (parts === undefined || parts.origin !== matcher.origin || parts.path.length < matcher.path.length)
			return false;
		return matcher.path.every((name, at) => name === parts.path[at]);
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

/** The slice of `now` kind `facts`' consumers depend on. */
export function policySlice(now: PolicyNow, facts: KindFacts): PolicySlice {
	return {
		policy: now.compiled.of(facts),
		gate: now.gates.get(facts.kind),
		locked: now.locked.get(facts.kind),
	};
}

/**
 * Whether two slices are the same, part by part by identity; `undefined` on either side is a kind with no
 * registration (no slice yet): equal only to `undefined`.
 */
export function sameSlice(a: PolicySlice | undefined, b: PolicySlice | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.policy === b.policy && a.gate === b.gate && a.locked === b.locked;
}

/**
 * Whether `block` binds server code too: every restriction does; a lock's (`applying`, `unapplied`, `locked`) don't
 * (server code and the lock's applier keep their ticks; `locked` is an old override, which server code may clean up).
 */
export function bindsServer(block: Block): boolean {
	return block.reason !== "applying" && block.reason !== "unapplied" && block.reason !== "locked";
}

/** The lock state of a kind: requested, in force, or none. */
type LockOf =
	| { readonly kind: "gate"; readonly entry: LockGate }
	| { readonly kind: "locked"; readonly entry: LockEntry }
	| { readonly kind: "none" };

/** Kind `kind`'s lock state in `now`. */
function lockOf(now: PolicyNow, kind: KindName): LockOf {
	const gate = now.gates.get(kind);
	if (gate !== undefined) return { kind: "gate", entry: gate };
	const locked = now.locked.get(kind);
	return locked === undefined ? NO_LOCK : { kind: "locked", entry: locked };
}

/** No lock. */
const NO_LOCK: LockOf = { kind: "none" };

/**
 * Why row `row` of kind `facts` gives nothing now (`undefined`: admitted). `facts` `undefined`: its kind has no
 * registration now. A changing row is closed before every early allow; a lock's gate before the restrictions.
 */
export function rowBlock(now: PolicyNow, facts: KindFacts | undefined, row: JudgedRow): Block | undefined {
	if (row.runsState === CHANGING) return CHECKING;
	if (facts === undefined) return now.compiled.restricts ? UNREGISTERED : undefined;
	const lock = lockBlock(now, facts.kind, row.thing);
	if (lock !== undefined) return lock;
	return restrictionBlock(now, facts, row);
}

/** The lock part of `rowBlock`: a gate holds back the seed (every row while it has none) and every other thing. */
export function lockBlock(now: PolicyNow, kind: KindName, thing: ThingId): Block | undefined {
	const lock = lockOf(now, kind);
	switch (lock.kind) {
		case "gate":
			if (lock.entry.seed === "") return { reason: "applying", by: lock.entry.by };
			if (thing !== lock.entry.seed) return { reason: "locked", by: lock.entry.by };
			return { reason: lock.entry.kind === "applying" ? "applying" : "unapplied", by: lock.entry.by };
		case "locked":
			return thing === lock.entry.seed ? undefined : { reason: "locked", by: lock.entry.by };
		case "none":
			return undefined;
	}
}

/** The restrictions' part of `rowBlock`, after the changing mark and the lock (see there). */
export function restrictionBlock(now: PolicyNow, facts: KindFacts, row: JudgedRow): Block | undefined {
	const p = now.compiled.of(facts);
	if (p === undefined) return undefined;
	if (p.invalid !== undefined) return { reason: "invalid", by: p.invalid.by };
	if (p.make.rule === "none") return { reason: "noMake", by: p.make.by };
	if (facts.restrict === "runs" && row.runsState !== SET) {
		// Only a restriction needs the fact: a kind whose policy holds only reported entries restricts nothing.
		const by = strongest(p);
		if (by !== undefined) return { reason: "checking", by };
	}
	if (p.make.rule === "listed" && !listedNow(now, facts, row, p.make.by))
		return { reason: "notListed", by: p.make.by };
	return row.runs === undefined ? undefined : runsBlock(p, row.runs);
}

/** A changing row's block. */
const CHECKING: Block = { reason: "checking" };

/** A row of a kind with no registration, while anything is restricted. */
const UNREGISTERED: Block = { reason: "unregistered" };

/** The strongest layer restricting `p`. */
export function strongest(p: KindPolicy): RestrictingLayer | undefined {
	const layers = [p.make.by, ...p.allow.map((a) => a.by), ...p.deny.map((d) => d.by)];
	return RESTRICTING.find((layer) => layers.includes(layer));
}

/**
 * Whether row `row` is listed as `make: "listed"` at `by` asks: a declaration for it at least that strong, by the
 * row's own keeper and file, and for a kind with runs its committed value equal to the declared one.
 */
function listedNow(now: PolicyNow, facts: KindFacts, row: JudgedRow, by: RestrictingLayer): boolean {
	const declared = now.declared.get(row.thing);
	if (declared === undefined || !atLeast(declared.layer, by)) return false;
	if (declared.keeper !== row.keptBy || declared.file !== row.keptFile) return false;
	if (facts.restrict !== "runs") return true;
	return declared.runs !== null && row.runs !== undefined && sameRuns(declared.runs, row.runs);
}

/** Why what `runs` is refused by `p`'s `deny` and `allow`. */
function runsBlock(p: KindPolicy, runs: ThingRuns): Block | undefined {
	for (const { by, matcher } of p.deny) if (matches(matcher, runs)) return { reason: "notAllowed", by };
	for (const { by, matchers } of p.allow)
		if (!matchers.some((matcher) => matches(matcher, runs))) return { reason: "notAllowed", by };
	return undefined;
}

/**
 * Why a make of `thing` (the id the make allocated or derived) of kind `facts` running `runs` (`undefined`: a kind
 * without runs) is refused; `kept`: the keeper's claim it is made with. A lock refuses a caller's make (the seed's
 * server make passes, as every server make does: a lock binds no server code).
 */
export function makeBlock(
	now: PolicyNow,
	facts: KindFacts,
	thing: ThingId,
	runs: ThingRuns | undefined,
	kept: KeptClaim | null,
	caller: "wire" | "server",
): Block | undefined {
	if (caller === "wire") {
		const lock = now.gates.get(facts.kind) ?? now.locked.get(facts.kind);
		if (lock !== undefined) return { reason: "locked", by: lock.by };
	}
	const p = now.compiled.of(facts);
	if (p === undefined) return undefined;
	if (p.invalid !== undefined) return { reason: "invalid", by: p.invalid.by };
	if (p.make.rule === "none") return { reason: "noMake", by: p.make.by };
	if (p.make.rule === "listed" && !declaredAs(now, facts, thing, runs, kept, p.make.by))
		return { reason: "notListed", by: p.make.by };
	return runs === undefined ? undefined : runsBlock(p, runs);
}

/**
 * Whether `thing`, kept as `kept` claims and running `runs`, is what a declaration at least as strong as `by` lists:
 * the claim and the declaration that strong, naming the same keeper and file, and for a kind with runs the same value.
 */
function declaredAs(
	now: PolicyNow,
	facts: KindFacts,
	thing: ThingId,
	runs: ThingRuns | undefined,
	kept: KeptClaim | null,
	by: RestrictingLayer,
): boolean {
	if (kept === null || !atLeast(kept.layer, by)) return false;
	const declared = now.declared.get(thing);
	if (declared === undefined || !atLeast(declared.layer, by)) return false;
	if (declared.keeper !== kept.keeper || declared.file !== kept.file) return false;
	if (facts.restrict !== "runs") return true;
	return declared.runs !== null && runs !== undefined && sameRuns(declared.runs, runs);
}

/**
 * Why an owner's live write of `runs` over row `row` of kind `facts` by `writer` is refused, at its commit: the whole
 * rule for the new value (a listed kind's writer must be the row's keeper and file, writing the declared value).
 */
export function writeBlock(
	now: PolicyNow,
	facts: KindFacts,
	row: JudgedRow,
	runs: ThingRuns,
	writer: Writer,
): Block | undefined {
	const p = now.compiled.of(facts);
	if (p === undefined) return undefined;
	if (p.invalid !== undefined) return { reason: "invalid", by: p.invalid.by };
	if (p.make.rule === "none") return { reason: "noMake", by: p.make.by };
	if (p.make.rule === "listed") {
		const listed =
			writer.kind === "keeper" &&
			writer.keeper === row.keptBy &&
			writer.file === row.keptFile &&
			listedNow(now, facts, { ...row, runs }, p.make.by);
		if (!listed) return { reason: "notListed", by: p.make.by };
	}
	return runsBlock(p, runs);
}

/**
 * Whether running `captured` is allowed by a thing's judgement `source` (`ThingBlocks`'): no block, and the row's
 * committed `runs` equal to it (an attempt captured before a change of what it runs is stale: "checking").
 */
export function runBlock(
	source: { readonly block: Block | null; readonly runs: ThingRuns | null },
	captured: ThingRuns,
): Block | undefined {
	if (source.block !== null) return source.block;
	if (source.runs === null || !sameRuns(source.runs, captured)) return CHECKING;
	return undefined;
}

/**
 * Why a write of locked field `field` of thing `thing` of kind `kind` from `from` to `to` is refused (`undefined`: it
 * isn't). A lock requested or in force binds only the kind's seeded thing; a write passes when it leaves the field
 * unchanged or writes its bound value (a frozen field: only unchanged), whoever writes it.
 */
export function lockRefusal(
	now: PolicyNow,
	kind: KindName,
	thing: ThingId,
	field: string,
	from: JsonValue,
	to: JsonValue,
): ChordError | undefined {
	const entry = now.gates.get(kind) ?? now.locked.get(kind);
	if (entry === undefined || entry.seed === "" || thing !== entry.seed) return undefined;
	const locked = entry.fields.get(field);
	if (locked === undefined || sameValue(from, to)) return undefined;
	if (locked.kind === "value" && sameValue(to, locked.value)) return undefined;
	return forbidden(`things: ${kind}'s ${field} is locked by ${entry.by}`, {
		message: messages.message("policyLocked", entry.by),
	});
}

/**
 * `lockRefusal` over each change of thing `thing` of kind `kind`, for a store write's `tx.check`, through the factory's
 * handle `policy`: throws the first refusal, and `policyUnavailable` while the things store isn't open.
 */
export function checkLocks(
	policy: NativeWatchable<PolicyNow | undefined>,
	kind: KindName,
	thing: ThingId,
	changes: readonly { readonly field: string; readonly from: JsonValue; readonly to: JsonValue }[],
): void {
	const now = policyNow(policy);
	for (const { field, from, to } of changes) {
		const refused = lockRefusal(now, kind, thing, field, from, to);
		if (refused !== undefined) throw refused;
	}
}

/**
 * The switch that protects thing `thing` from removal now (`undefined`: none): a locked keep of it whose switch is
 * locked, requested or in force, with its field bound to `true`.
 */
export function protects(now: PolicyNow, thing: ThingId): LockedKeep["lock"] | undefined {
	const lock = now.keeps.get(thing);
	if (lock === undefined) return undefined;
	const entry = now.gates.get(lock.kind) ?? now.locked.get(lock.kind);
	const field = entry?.fields.get(lock.field);
	return field?.kind === "value" && field.value === true ? lock : undefined;
}

/** `handle`'s snapshot, or a `policyUnavailable` refusal while the things store isn't open (fail closed). */
export function policyNow(handle: NativeWatchable<PolicyNow | undefined>): PolicyNow {
	const now = handle.value;
	if (now === undefined)
		throw new ChordError({
			code: "unavailable",
			message: "things: the policy isn't installed yet",
			details: { message: messages.message("policyUnavailable") },
		});
	return now;
}

/** The refusal of a make or a write of kind `kind` that `block` refuses, its message saying why and by whom. */
export function policyRefusal(kind: KindName, block: Block): ChordError {
	return forbidden(
		`things: ${kind} refused by policy (${block.reason}${block.by === undefined ? "" : `, ${block.by}`})`,
		{
			message: blockMessage(block),
		},
	);
}

/** What `block` says to whoever it refuses: why, and by which layer. */
export function blockMessage(block: Block): MessageData {
	return messages.message(REFUSALS[block.reason], block.by ?? "");
}

/** The message of each block's refusal. */
const REFUSALS = {
	noMake: "policyNoMake",
	notListed: "policyNotListed",
	notAllowed: "policyNotAllowed",
	checking: "policyBeingChecked",
	invalid: "policyInvalid",
	gone: "policyGone",
	unregistered: "policyUnregistered",
	applying: "policyLocked",
	unapplied: "policyLocked",
	locked: "policyLocked",
} as const satisfies Readonly<Record<Block["reason"], string>>;

/**
 * A context for an owner's write of what a thing runs, once its turn came: call `call`'s chain values (so a commit on
 * it counts as that call's own, and the call isn't sealed when its admission changes) with object `live`'s lifetime
 * signal instead of the caller's, so an explicit cancellation still settles what committed. `live` is the context
 * the object's live routine hands it.
 */
export function storeWork(call: Context, live: Context): Context {
	const signal = live.abortSignal;
	// An object's live context always carries its lifetime signal: none is a broken invariant.
	if (signal === undefined) throw new Error("things: storeWork needs an object's live context");
	return withAbortSignal(signal, withoutAbortSignal(call));
}
