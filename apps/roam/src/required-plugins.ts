// The plugins Pi can't run without (target §21, "Required plugins"): the base's own (`BASE_REQUIRED`, derived from
// what the base's jobs need; `test/required-plugins.test.ts` keeps it closed), the device policy's `required`, every
// plugin of an admin's source, a test's own plugins, and what each of them requires, transitively. Judged in the
// selection's hook at every discovery, before any plugin is evaluated: a required plugin missing, refused, denied or
// without a facet its job needs refuses the discovery (the start fails; an apply ships nothing and the old set keeps
// running), and so does a targeted apply that would change which plugins are required outside what it takes.

import type { PluginError } from "@earendil-works/chord/plugins";
import type { PluginName, PluginPath, RequiredWhy } from "@earendil-works/pi-roam/v1";
import { configSourceText } from "./api/v1/shared/config-layer.ts";
import { plugin } from "./api/v1/shared/plugin.ts";
import { failureLines } from "./failure-lines.ts";
import type { PluginPolicy } from "./plugin-policy.ts";
import type { FolderVerdict, SelectionSnapshot } from "./plugin-selection.ts";
import type { PluginSource, RootSet } from "./root-set.ts";

/** A facet kind a base job may need. */
export type FacetKind = "server" | "worker" | "web";

/**
 * A base plugin's job, and the facet kinds that job needs present (any server or worker facet of a required plugin that
 * fails is fatal at that host's load, whatever its job needs).
 */
export type BaseJob = { readonly job: string; readonly facets: readonly FacetKind[] };

/** The plugins the base can't run without (manifest names): the job each does, and the facet kinds that job needs. */
export const BASE_REQUIRED: ReadonlyMap<PluginName, BaseJob> = new Map([
	[plugin("pi.sign-in").name, { job: "authenticates every link and makes the owner link", facets: ["server"] }],
	[plugin("pi.chrome").name, { job: "fills the page's root and draws the Plugins page", facets: ["web"] }],
	[plugin("pi.things").name, { job: "draws the base's page components", facets: ["web"] }],
	[plugin("pi.host-bridge").name, { job: "uncovers the page in an app's window", facets: ["server", "web"] }],
	[plugin("pi.control").name, { job: "serves the owner's plugin state, apply, restart and stop", facets: ["server"] }],
	[plugin("pi.runner").name, { job: "starts every session's worker", facets: ["server", "worker"] }],
]);

/** The seeds before discovery: the base's and the admin's names, and the root set that says each folder's source. */
export type RequiredPlugins = {
	/** The base's names (but `omitted`) and the admin's `required`, each with why. */
	readonly names: ReadonlyMap<PluginName, RequiredWhy>;
	readonly rootSet: Pick<RootSet, "roots" | "sourceOf" | "problemSource" | "expectedAdmin">;
	/** A test server's left-out built-ins: no seeds, and skipped as requirements. */
	readonly omitted: ReadonlySet<PluginName>;
};

/**
 * The base's names and the admin's (`policy.required`), with `rootSet`, whose `sourceOf` makes each admin source's
 * plugin (and each tested one) a seed at the verdict. `omitted`: a test server's left-out built-ins (only
 * `startTestServer` passes any).
 */
export function requiredPlugins(
	policy: PluginPolicy,
	rootSet: RequiredPlugins["rootSet"],
	omitted: ReadonlySet<PluginName> = NONE,
): RequiredPlugins {
	const names = new Map<PluginName, RequiredWhy>();
	for (const name of BASE_REQUIRED.keys()) if (!omitted.has(name)) names.set(name, BY_BASE);
	const { origin } = policy.required;
	if (origin !== undefined)
		for (const name of policy.required.names) if (!names.has(name)) names.set(name, { kind: "admin", origin });
	return { names, rootSet, omitted };
}

const NONE: ReadonlySet<PluginName> = new Set();

const BY_BASE: RequiredWhy = { kind: "base" };

/**
 * Which plugins a discovery's verdict compares against: all of them (a start, Apply), or a targeted apply's (`taken`,
 * by Chord name), with the required set the running hosts were last delivered (each name with the Chord name it ran
 * under): a discovery installed without a rollout (a kind's first set) delivers nothing to the hosts already running.
 */
export type RequiredScope =
	| { readonly kind: "all" }
	| {
			readonly kind: "only";
			readonly taken: (name: string) => boolean;
			readonly delivered: ReadonlyMap<PluginName, string>;
	  };

/** The verdict over one judged discovery: the required plugins with why, or the refusal. */
export type RequiredVerdict =
	| { readonly kind: "ok"; readonly required: ReadonlyMap<PluginName, RequiredWhy> }
	| { readonly kind: "refused"; readonly error: RequiredRefused };

/** A discovery the required set refuses: each problem a line free of values a plugin gave. */
export class RequiredRefused extends Error {
	readonly problems: readonly string[];

	constructor(problems: readonly string[]) {
		super(`pi-roam: ${problems.join("; ")}`);
		this.name = "RequiredRefused";
		this.problems = problems;
	}
}

/**
 * The required set of `snapshot`: the seeds (`required`'s names, the chosen plugins of admin sources and of a test's
 * roots), their `requires` closed over (each name once, so a cycle ends; a promoted plugin's why names its parent and
 * the seed its chain started from), then the checks: a required name nobody holds (or only a refused folder, with its
 * reason), an admin `required` name held by no shipped or admin plugin, a required plugin the device policy denies, a
 * base plugin without a facet its job needs, an admin source's refused folder, problem or missing link, and, for a
 * targeted apply, a plugin outside what it takes whose requiredness would change. One walk; each step a map read.
 */
export function requiredVerdict(
	required: RequiredPlugins,
	snapshot: Pick<SelectionSnapshot, "discovery" | "verdicts">,
	policy: Pick<PluginPolicy, "deny">,
	scope: RequiredScope,
): RequiredVerdict {
	const { rootSet, omitted } = required;
	const problems: string[] = [];
	const held = holdersOf(snapshot.verdicts);
	const set = new Map<PluginName, RequiredWhy>();
	const queue: PluginName[] = [];
	const visit = (name: PluginName, why: RequiredWhy) => {
		if (set.has(name)) return;
		set.set(name, why);
		queue.push(name);
	};
	for (const [name, why] of required.names) visit(name, why);
	// Every plugin of an admin's source is required, and so is a test's own.
	for (const verdict of snapshot.verdicts) {
		const source = rootSet.sourceOf(verdict.candidate.plugin);
		if (source.kind === "admin") {
			const shown = `${verdict.claim ?? verdict.candidate.plugin.name} from ${sourceText(source)}`;
			if (verdict.verdict.kind === "refused") problems.push(`${shown}: ${verdict.verdict.reason}`);
			else if (verdict.verdict.kind === "chosen" && verdict.claim !== undefined)
				visit(verdict.claim, { kind: "admin_source", source: source.source, origin: source.origin });
		} else if (source.kind === "tested" && verdict.verdict.kind === "chosen" && verdict.claim !== undefined) {
			visit(verdict.claim, BY_BASE);
		}
	}
	problems.push(...adminSourceProblems(snapshot, rootSet));
	if (!anyBaseListed(held, omitted)) problems.push(...shippedProblems(snapshot, rootSet));
	else
		for (let at = 0; at < queue.length; at++) {
			const name = queue[at]!;
			const why = set.get(name)!;
			const problem = checked(name, why, held, policy, set, rootSet);
			if (problem !== undefined) {
				problems.push(problem);
				continue;
			}
			const seed = why.kind === "required_by" ? why.seed : name;
			for (const requirement of held.chosen.get(name)!.manifest?.requires ?? [])
				if (!omitted.has(requirement)) visit(requirement, { kind: "required_by", parent: name, seed });
		}
	if (scope.kind === "only") problems.push(...scopeProblems(set, scope, held));
	return problems.length === 0
		? { kind: "ok", required: set }
		: { kind: "refused", error: new RequiredRefused(problems) };
}

/** The folders holding each name: the chosen one (never a shadowed copy), and the first refused claimant. */
type Holders = {
	readonly chosen: ReadonlyMap<PluginName, FolderVerdict>;
	readonly refused: ReadonlyMap<PluginName, FolderVerdict>;
};

/** Who holds each claimed name in `verdicts`. */
function holdersOf(verdicts: readonly FolderVerdict[]): Holders {
	const chosen = new Map<PluginName, FolderVerdict>();
	const refused = new Map<PluginName, FolderVerdict>();
	for (const verdict of verdicts) {
		if (verdict.claim === undefined) continue;
		if (verdict.verdict.kind === "chosen") chosen.set(verdict.claim, verdict);
		else if (verdict.verdict.kind === "refused" && !refused.has(verdict.claim)) refused.set(verdict.claim, verdict);
	}
	return { chosen, refused };
}

/** What is wrong with required `name` (`why`), or nothing: missing, refused, denied, a base job's facet missing. */
function checked(
	name: PluginName,
	why: RequiredWhy,
	held: Holders,
	policy: Pick<PluginPolicy, "deny">,
	set: ReadonlyMap<PluginName, RequiredWhy>,
	rootSet: RequiredPlugins["rootSet"],
): string | undefined {
	const { names, origin } = policy.deny;
	if (origin !== undefined && names.has(name))
		return `${requiredText(name, why, set)}, which ${configSourceText(origin)} denies`;
	const holder = held.chosen.get(name);
	// An admin's required name counts only from Pi's shipped plugins or an admin's source, never an owner's copy.
	const source = holder === undefined ? undefined : rootSet.sourceOf(holder.candidate.plugin).kind;
	if (holder === undefined || (why.kind === "admin" && source !== "shipped" && source !== "admin")) {
		const refused = held.refused.get(name);
		const end =
			refused?.verdict.kind === "refused"
				? `, which is refused: ${refused.verdict.reason}`
				: ", which isn't installed";
		return `${requiredText(name, why, set)}${end}`;
	}
	const job = BASE_REQUIRED.get(name);
	const facets = holder.candidate.plugin.facets;
	const missing = job?.facets.find((kind) => facets[kind] === undefined);
	if (job !== undefined && missing !== undefined)
		return `${name} has no ${missing} facet: Pi can't run without it (it ${job.job})`;
	return undefined;
}

/** Why `name` is required, as a refusal opens: Pi's need, its seed's reason, or its chain back to the seed. */
function requiredText(name: PluginName, why: RequiredWhy, set: ReadonlyMap<PluginName, RequiredWhy>): string {
	const job = why.kind === "base" ? BASE_REQUIRED.get(name) : undefined;
	if (job !== undefined) return `Pi can't run without ${name} (it ${job.job})`;
	if (why.kind !== "required_by") return `${name} (${seedReason(name, why)})`;
	// The chain, rebuilt for the message only by following each parent back to the seed.
	const chain: PluginName[] = [name];
	let at: RequiredWhy = why;
	while (at.kind === "required_by") {
		chain.push(at.parent);
		at = set.get(at.parent)!;
	}
	const [seed, ...rest] = chain.reverse();
	return `${seed} (${seedReason(seed!, at)}) requires ${rest.join(", which requires ")}`;
}

/** Why a chain's seed is required, in parentheses after its name. */
function seedReason(name: PluginName, why: RequiredWhy): string {
	switch (why.kind) {
		case "base":
			return BASE_REQUIRED.has(name) ? "Pi can't run without it" : "required by a test";
		case "admin":
			return `required by ${configSourceText(why.origin)}`;
		case "admin_source":
			return `from ${why.source} (${configSourceText(why.origin)})`;
		case "required_by":
			return `required by ${why.parent}`;
	}
}

/** An admin source as a refusal names it: its label and where the device policy lists it. */
function sourceText(source: Extract<PluginSource, { kind: "admin" }>): string {
	return `${source.source} (${configSourceText(source.origin)})`;
}

/**
 * An admin's source that went wrong: a problem discovery attributes to it (a broken link, a bad `package.json`), and an
 * expected source that supplied no plugin and no problem (its link leads nowhere). Sources are told apart by what the
 * root set says each plugin and problem came from (their listing root and link), never by a folder's name: an owner's
 * folder of the old link's name supplies nothing of the admin's.
 */
function adminSourceProblems(
	snapshot: Pick<SelectionSnapshot, "discovery" | "verdicts">,
	rootSet: RequiredPlugins["rootSet"],
): string[] {
	const problems: string[] = [];
	const supplied = new Set<string>();
	for (const problem of snapshot.discovery.problems) {
		const source = rootSet.problemSource(problem);
		if (source?.kind !== "admin") continue;
		problems.push(`${sourceText(source)}: ${problem.path}: ${problem.error}`);
		supplied.add(source.source);
	}
	for (const { candidate } of snapshot.verdicts) {
		const source = rootSet.sourceOf(candidate.plugin);
		if (source.kind === "admin") supplied.add(source.source);
	}
	for (const { source, origin } of rootSet.expectedAdmin())
		if (!supplied.has(source))
			problems.push(
				`${source}, which ${configSourceText(origin)} loads, supplied no plugin (its link leads nowhere)`,
			);
	return problems;
}

/** Whether any of the base's names (but those omitted) is claimed at all, chosen or refused. */
function anyBaseListed(held: Holders, omitted: ReadonlySet<PluginName>): boolean {
	// A test server that left out every base plugin has none to list.
	if ([...BASE_REQUIRED.keys()].every((name) => omitted.has(name))) return true;
	for (const name of BASE_REQUIRED.keys())
		if (!omitted.has(name) && (held.chosen.has(name) || held.refused.has(name))) return true;
	return false;
}

/** The shipped root lists none of Pi's plugins: its folder, and what discovery found wrong in it. */
function shippedProblems(
	snapshot: Pick<SelectionSnapshot, "discovery">,
	rootSet: RequiredPlugins["rootSet"],
): string[] {
	const reasons = snapshot.discovery.problems
		.filter((problem) => rootSet.problemSource(problem)?.kind === "shipped")
		.map(({ path, error }) => `${path}: ${error}`);
	const folders = rootSet.roots.filter(({ origin }) => origin === "earendil").map(({ path }) => path);
	return [
		`the built-in plugins folder ${folders.join(", ")} lists none of Pi's plugins${reasons.length === 0 ? "" : `: ${reasons.join("; ")}`}`,
	];
}

/**
 * A targeted apply's problems: each plugin whose requiredness differs from what the running hosts were delivered while
 * the apply doesn't take it (by its holder's Chord name now, else the one it was delivered under: a plugin removed
 * inside the scope is taken). It ships nothing; Apply delivers both.
 */
function scopeProblems(
	set: ReadonlyMap<PluginName, RequiredWhy>,
	scope: Extract<RequiredScope, { kind: "only" }>,
	held: Holders,
): string[] {
	const problems: string[] = [];
	const outside = (name: PluginName) => {
		const path = held.chosen.get(name)?.candidate.plugin.name ?? scope.delivered.get(name);
		return path === undefined || !scope.taken(path);
	};
	for (const [name, why] of set)
		if (!scope.delivered.has(name) && outside(name)) {
			const by = why.kind === "required_by" ? ` by ${why.parent}` : "";
			problems.push(`needs Apply: ${name} is now required${by}; Apply delivers it`);
		}
	for (const name of scope.delivered.keys())
		if (!set.has(name) && outside(name))
			problems.push(`needs Apply: ${name} is no longer required; Apply delivers it`);
	return problems;
}

/** A start that failed for a required plugin: each problem a line free of what the plugin threw (that is the log's). */
export class RequiredFailed extends Error {
	readonly problems: readonly string[];

	constructor(problems: readonly string[], message: string, cause: PluginError) {
		super(message, { cause });
		this.name = "RequiredFailed";
		this.problems = problems;
	}
}

/**
 * The start's error for Chord's `PluginError`: each required plugin that failed by its manifest name (`nameOf` maps
 * Chord's), each problem of a required root by its path; the message (the log's) with the thrown values' lines.
 */
export function requiredFailed(
	error: PluginError,
	nameOf: (plugin: PluginPath) => PluginName | undefined,
): RequiredFailed {
	const problems: string[] = [];
	const lines: string[] = [];
	for (const { plugin: path, error: thrown } of error.required) {
		// Chord's report names a plugin it loaded: a plugin's name enters Pi Roam here.
		const line = `${nameOf(path as PluginPath) ?? path} failed to start, and Pi can't run without it`;
		problems.push(line);
		lines.push(`${line}: ${failureLines(thrown).join(" ")}`);
	}
	for (const { root, path, error: reason } of error.problems) {
		const line = `the plugins folder ${root}: ${path}: ${reason}`;
		problems.push(line);
		lines.push(line);
	}
	return new RequiredFailed(problems, `pi-roam: ${lines.join("; ")}`, error);
}
