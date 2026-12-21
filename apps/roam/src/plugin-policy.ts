// The admin's plugins section (device policy, target §21 "Device policy over plugins"): its schema, its compile (once
// per start, and per new generation of pi.json to show what a restart would change), the gate on owners' sources, and
// its report.

import { lstat, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, parse, sep } from "node:path";
import { arr, bool, type Schema, type Static, str } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { ConfigSource, PluginName, PluginSourceKey } from "@earendil-works/pi-roam/v1";
import { configSourceText } from "./api/v1/shared/config-layer.ts";
import { pathBelow } from "./api/v1/shared/full-paths.ts";
import { pluginNameProblem } from "./api/v1/shared/plugin.ts";
import type { ConfigEntryReport, ConfigReport, ConfigState } from "./config/config-file.ts";
import { configOrigin } from "./config/config-origin.ts";
import { type ShownValue, shownValue } from "./config/display.ts";
import { type AdminPluginsSection, type PiConfig, PLUGIN_POLICY_REPORTER, SourcePattern } from "./config/pi-config.ts";
import { type AdminPlaces, type Owners, UNCHECKED } from "./config/places.ts";
import { distrust } from "./config/trust.ts";
import {
	folderKind,
	NOT_A_SOURCE,
	parseSource,
	requestOf,
	type SourceSpec,
	sourceKey,
	sourceLabel,
} from "./plugin-sources/source.ts";
import { ALWAYS_ON } from "./plugin-switches.ts";
import { BASE_REQUIRED } from "./required-plugins.ts";

/** The admin layer of pi.json as the policy reads it: its plugins section, among its other keys. */
export type AdminPluginsLayer = { readonly plugins?: AdminPluginsSection; readonly [key: string]: unknown };

/** pi.json's state as the policy reads it: the admin layer's plugins section, the problems, the generation. */
export type PluginsConfigState = ConfigState<PiConfig, AdminPluginsLayer>;

/** One `allowSources` entry compiled: its kind and text as written, and what it matches. */
export type CompiledPattern =
	| { readonly kind: "npm"; readonly text: string; readonly scope: RegExp | undefined; readonly name: RegExp }
	| {
			readonly kind: "git";
			readonly text: string;
			readonly host: string;
			readonly port: number | undefined;
			readonly path: readonly RegExp[];
	  }
	/** `path`: the folder's real path. */
	| { readonly kind: "folder"; readonly text: string; readonly path: string };

/** One of the admin's sources: parsed from its declaring file's folder, its label, and for a folder its kind. */
export type AdminSource = {
	/** A folder's path is its real path. */
	readonly spec: SourceSpec;
	/** Its request (`requestOf`): what tells two sources apart. */
	readonly request: string;
	readonly label: string;
	readonly folder?: "repository" | "repositories";
};

/** The admin's plugins section in force for the server's life: compiled once at the start, never changed while it runs. */
export type PluginPolicy = {
	readonly ownFolder: { readonly on: boolean; readonly origin: ConfigSource | undefined };
	readonly sources: { readonly specs: readonly AdminSource[]; readonly origin: ConfigSource | undefined };
	/** `undefined`: no limit. */
	readonly allowSources: { readonly patterns: readonly CompiledPattern[]; readonly origin: ConfigSource } | undefined;
	readonly required: PolicyNames;
	readonly deny: PolicyNames;
};

/** A list of plugin names (`required`, `deny`) and where it was set: also when it is empty (`[]` is set; absent is not). */
export type PolicyNames = { readonly names: ReadonlySet<PluginName>; readonly origin: ConfigSource | undefined };

/** No admin file: the owner's plugin roots load, every source is admitted, nothing is required or denied. */
export const NO_PLUGIN_POLICY: PluginPolicy = {
	ownFolder: { on: true, origin: undefined },
	sources: { specs: [], origin: undefined },
	allowSources: undefined,
	required: { names: new Set(), origin: undefined },
	deny: { names: new Set(), origin: undefined },
};

/** The deny list as the switches take it (`SwitchInputs.denied`): each name with where the list was set. */
export function deniedOf(policy: PluginPolicy): ReadonlyMap<PluginName, ConfigSource> {
	const { names, origin } = policy.deny;
	return new Map(origin === undefined ? [] : [...names].map((name) => [name, origin] as const));
}

/** What can't apply in the admin's section: its pointer, the source that set it, and a reason free of values. */
export type PluginPolicyProblem = {
	readonly at: string;
	readonly source: ConfigSource | undefined;
	readonly text: string;
};

/** A valid admin file whose plugins section can't apply: each problem with its pointer, origin and reason. */
export class PolicyRefused extends Error {
	readonly problems: readonly PluginPolicyProblem[];

	constructor(problems: readonly PluginPolicyProblem[]) {
		super(`pi-roam: device policy over plugins can't apply: ${problems.map(problemText).join("; ")}`);
		this.name = "PolicyRefused";
		this.problems = problems;
	}
}

/**
 * Compiles the admin layer of `state` (pi.json's state at the start: read or absent): names checked, sources parsed
 * from their declaring file's folder, folders made real and checked against `places`' owners, patterns compiled.
 * Throws `PolicyRefused`.
 */
export async function pluginPolicyOf(
	state: PluginsConfigState,
	places: AdminPlaces,
	home: string,
	context: Context,
): Promise<PluginPolicy> {
	const compiled = await compileSection(state, places, home, context);
	if (compiled.problems.length > 0) throw new PolicyRefused(compiled.problems);
	return compiled.policy;
}

/**
 * Whether `policy` admits an owner's source (the Pi's file or the app's) by its key; a refusal names the admin's file.
 * With `allowSources` it is the patterns' say alone. Without, every source is admitted but an owner's folder while
 * `ownFolder` is `false`: a folder source is code the owner's agents may edit, as the owner's plugin folders are.
 */
export function admitsSource(
	policy: PluginPolicy,
	key: PluginSourceKey,
): { readonly kind: "admitted" } | { readonly kind: "refused"; readonly why: string } {
	const allow = policy.allowSources;
	if (allow !== undefined) {
		if (allow.patterns.some((pattern) => patternAdmits(pattern, key))) return ADMITTED;
		return { kind: "refused", why: `Not allowed by device policy (${configSourceText(allow.origin)})` };
	}
	const { on, origin } = policy.ownFolder;
	if (on || origin === undefined || !key.startsWith("dir:")) return ADMITTED;
	return { kind: "refused", why: `Your folders aren't loaded: set by device policy (${configSourceText(origin)})` };
}

/** A field of the admin's plugins section. */
export type PolicyField = "ownFolder" | "sources" | "allowSources" | "required" | "deny";

/** The fields, in the order they are shown. */
const FIELDS: readonly PolicyField[] = ["ownFolder", "sources", "allowSources", "required", "deny"];

/**
 * What the admin's section in pi.json now would change at the next start: nothing, some fields (and the files that set
 * them), or nothing it could apply (its problems). `current` is the section now as far as it compiles (entries with a
 * problem left out), for the report; none when the admin layer is unreadable.
 */
export type PluginPolicyChange =
	| { readonly kind: "same"; readonly current: PluginPolicy }
	| {
			readonly kind: "changed";
			readonly fields: readonly PolicyField[];
			readonly origins: readonly string[];
			readonly current: PluginPolicy;
	  }
	| {
			readonly kind: "invalid";
			readonly problems: readonly PluginPolicyProblem[];
			readonly current: PluginPolicy | undefined;
	  };

/**
 * The pending state of the admin's section: `state`'s admin layer compiled with the same checks as at the start, against
 * the running `policy`. Invalid when the layer is unreadable, when the reader reports a problem in a source of it (also
 * one held at its last good content: the next start refuses it), or when the compile refuses.
 */
export async function policyChange(
	policy: PluginPolicy,
	state: PluginsConfigState,
	places: AdminPlaces,
	home: string,
	context: Context,
): Promise<PluginPolicyChange> {
	const read: PluginPolicyProblem[] = state.problems
		.filter((problem) => problem.layer === "admin")
		.map((problem) => ({ at: problem.at ?? "", source: problem.source, text: problem.text }));
	if (state.layers.admin.kind === "unreadable") return { kind: "invalid", problems: read, current: undefined };
	const compiled = await compileSection(state, places, home, context);
	const problems = [...read, ...compiled.problems];
	if (problems.length > 0) return { kind: "invalid", problems, current: compiled.policy };
	const fields = FIELDS.filter((field) => !sameField(field, policy, compiled.policy));
	if (fields.length === 0) return { kind: "same", current: compiled.policy };
	const origins = new Set<string>();
	for (const field of fields) {
		const origin = fieldOrigin(field, compiled.policy) ?? fieldOrigin(field, policy);
		if (origin !== undefined) origins.add(configSourceText(origin));
	}
	return { kind: "changed", fields, origins: [...origins], current: compiled.policy };
}

/** Whether a name is among the plugins the installed discovery found (whatever the selection made of them). */
export type SelectionLookup = { has(name: PluginName): boolean };

/**
 * The complete `/plugins/*` report for `state`'s generation: each field either side sets, `applied` or `next-start`
 * (running values from the frozen `policy`, current ones from `change`), the problems `change` carries at their
 * pointers, and each deny name in force that `listed` doesn't have.
 */
export function policyReport(
	policy: PluginPolicy,
	state: PluginsConfigState,
	change: PluginPolicyChange,
	listed: SelectionLookup,
): ConfigReport {
	// Only the problems in this reporter's part: the reader reports its own (an unreadable layer, a key elsewhere).
	const problems =
		change.kind === "invalid" ? change.problems.filter((problem) => fieldOf(problem.at) !== undefined) : [];
	const entries: ConfigEntryReport[] = problems.map((problem) => ({
		at: problem.at,
		layer: "admin",
		status: "not-applied",
		text: problem.text,
	}));
	const current = change.current;
	for (const field of FIELDS) {
		if (current === undefined || problems.some((problem) => fieldOf(problem.at) === field)) continue;
		if (!fieldSet(field, policy) && !fieldSet(field, current)) continue;
		const at = `/plugins/${field}`;
		const effective = shownField(field, current);
		// A denied name in force (running) and still in the file that matches no plugin, whatever else is pending.
		const unmatched = field === "deny" ? unmatchedDenies(state, policy, listed) : [];
		if (sameField(field, policy, current)) {
			entries.push(
				{ at, layer: "admin", status: "applied", ...shown({ effective }), text: "in force" },
				...unmatched,
			);
			continue;
		}
		const running = shownField(field, policy);
		// No `allowSources` admits every source (but the owner's folders under `ownFolder: false`), `[]` none: the side
		// with no limit says so instead of a value.
		const unlimited =
			field !== "allowSources"
				? ""
				: policy.allowSources === undefined
					? ` (now: ${anySource(policy)})`
					: current.allowSources === undefined
						? ` (the file: ${anySource(current)})`
						: "";
		const text = `changed in the file: applies at the next start${unlimited}`;
		entries.push({ at, layer: "admin", status: "next-start", ...shown({ effective, running }), text }, ...unmatched);
	}
	return { generation: state.generation, reporter: PLUGIN_POLICY_REPORTER, entries };
}

/**
 * The `/plugins/*` report of `state` with no server running (`pi-roam config` offline): its fields as the next start
 * would compile them, `applied`, and its problems; no discovery, so no denied name is judged against the plugins.
 */
export async function offlinePolicyReport(
	state: PluginsConfigState,
	places: AdminPlaces,
	home: string,
	context: Context,
): Promise<ConfigReport> {
	const change = await policyChange(NO_PLUGIN_POLICY, state, places, home, context);
	const next = change.current ?? NO_PLUGIN_POLICY;
	const judged: PluginPolicyChange = change.kind === "invalid" ? change : { kind: "same", current: next };
	return policyReport(next, state, judged, EVERY_NAME);
}

/** Every name found: what a report without a discovery takes. */
const EVERY_NAME: SelectionLookup = { has: () => true };

const ADMITTED = { kind: "admitted" } as const;

/** One problem as a line: its file, its pointer, and why. */
export function problemText(problem: PluginPolicyProblem): string {
	const where = [problem.source === undefined ? "" : configSourceText(problem.source), problem.at].filter(
		(part) => part !== "",
	);
	return where.length === 0 ? problem.text : `${where.join(" ")}: ${problem.text}`;
}

/** The admin layer's section compiled entry by entry: what compiled (entries with a problem left out), and the problems. */
type Compiled = { readonly policy: PluginPolicy; readonly problems: readonly PluginPolicyProblem[] };

/** Compiles `state`'s admin plugins section; an unreadable layer is a problem of its own. */
async function compileSection(
	state: PluginsConfigState,
	places: AdminPlaces,
	home: string,
	context: Context,
): Promise<Compiled> {
	const layer = state.layers.admin;
	if (layer.kind === "absent") return { policy: NO_PLUGIN_POLICY, problems: [] };
	if (layer.kind === "unreadable") {
		const problems = layer.problems.map((problem) => ({
			at: problem.at ?? "",
			source: problem.source,
			text: problem.text,
		}));
		return { policy: NO_PLUGIN_POLICY, problems };
	}
	const section = layer.value.plugins ?? {};
	const origin = (field: PolicyField) => configOrigin(state, `/plugins/${field}`, ["admin"])?.source;
	// A read admin layer comes only from the system's places, which name who may own its folders.
	const owners: Owners = places.kind === "system" ? places.rules : UNCHECKED;
	const problems: PluginPolicyProblem[] = [];
	const required = names("required", section.required ?? [], origin("required"), problems);
	const deny = names("deny", section.deny ?? [], origin("deny"), problems);
	checkDenies(section.deny ?? [], required.names, origin("deny"), problems);
	const sourcesOrigin = origin("sources");
	const specs = await adminSources(section.sources ?? [], sourcesOrigin, owners, home, problems, context);
	const allowOrigin = origin("allowSources");
	const allowSources =
		section.allowSources === undefined || allowOrigin === undefined
			? undefined
			: { patterns: await patterns(section.allowSources, allowOrigin, problems), origin: allowOrigin };
	const policy: PluginPolicy = {
		ownFolder: {
			on: section.ownFolder ?? true,
			origin: section.ownFolder === undefined ? undefined : origin("ownFolder"),
		},
		sources: { specs, origin: sourcesOrigin },
		allowSources,
		required,
		deny,
	};
	return { policy, problems };
}

/** The plugin names of `field` (`required` or `deny`), each checked as a manifest name is. */
function names(
	field: "required" | "deny",
	values: readonly string[],
	origin: ConfigSource | undefined,
	problems: PluginPolicyProblem[],
): PolicyNames {
	const named = new Set<PluginName>();
	if (origin === undefined) return { names: named, origin };
	values.forEach((value, index) => {
		const problem = pluginNameProblem(value);
		if (problem !== undefined) problems.push({ at: `/plugins/${field}/${index}`, source: origin, text: problem });
		// The name passed the manifest's name rule: it is a plugin name.
		else named.add(value as PluginName);
	});
	return { names: named, origin };
}

/** Refuses a denied name that is also required, one Pi can't run without, or one the base keeps always on. */
function checkDenies(
	denied: readonly string[],
	required: ReadonlySet<PluginName>,
	origin: ConfigSource | undefined,
	problems: PluginPolicyProblem[],
): void {
	denied.forEach((value, index) => {
		const name = value as PluginName;
		const at = `/plugins/deny/${index}`;
		const always = ALWAYS_ON.get(name);
		const base = BASE_REQUIRED.get(name);
		if (required.has(name)) problems.push({ at, source: origin, text: `${name} is both required and denied` });
		else if (base !== undefined)
			problems.push({
				at,
				source: origin,
				text: `${name} can't be denied: Pi can't run without it (it ${base.job})`,
			});
		else if (always !== undefined) problems.push({ at, source: origin, text: `${name} can't be denied: ${always}` });
	});
}

/**
 * The admin's sources: each parsed relative to its declaring file's folder, a folder made real and checked (owned as
 * the admin's files are, a repository or a folder of them); one key listed with two requests is refused.
 */
async function adminSources(
	values: readonly string[],
	origin: ConfigSource | undefined,
	owners: Owners,
	home: string,
	problems: PluginPolicyProblem[],
	context: Context,
): Promise<AdminSource[]> {
	if (origin === undefined) return [];
	const base = origin.kind === "file" ? dirname(origin.path) : undefined;
	const requests = new Map<PluginSourceKey, string>();
	const sources: AdminSource[] = [];
	for (const [index, value] of values.entries()) {
		const at = `/plugins/sources/${index}`;
		const refuse = (text: string) => problems.push({ at, source: origin, text });
		const parsed = parseSource(value, base);
		if (parsed.kind === "refused") {
			// Never the refusal's text: it may quote the entry, and an entry may hold a credential.
			refuse(NOT_A_SOURCE);
			continue;
		}
		if (parsed.kind === "dir" && origin.kind === "registry") {
			refuse("folder sources need an admin file, which Pi Roam doesn't read on Windows yet (ERNDL-1059)");
			continue;
		}
		const placed =
			parsed.kind === "dir"
				? await adminFolder(parsed.path, owners, context)
				: ({ kind: "placed", spec: parsed } as const);
		if (placed.kind === "refused") {
			refuse(placed.why);
			continue;
		}
		const key = sourceKey(placed.spec);
		const request = requestOf(placed.spec);
		const listed = requests.get(key);
		if (listed !== undefined) {
			if (listed !== request) refuse(`${sourceLabel(placed.spec, home)} is listed twice with different requests`);
			continue;
		}
		requests.set(key, request);
		// Only a folder of repositories is a root of its own; any other source (npm, git, one repository) the plugin
		// sources' start installs and links before discovery.
		const label = sourceLabel(placed.spec, home);
		const source = { spec: placed.spec, request, label };
		sources.push(placed.folder === undefined ? source : { ...source, folder: placed.folder });
	}
	return sources;
}

/** Why an entry of the section can't apply. */
type Refused = { readonly kind: "refused"; readonly why: string };

/** A source ready to list: its spec, and for a folder its kind. */
type Placed = { readonly kind: "placed"; readonly spec: SourceSpec; readonly folder?: "repository" | "repositories" };

/** An admin folder source made real: there, a folder, the admin's alone on its whole path, and holding repositories. */
async function adminFolder(path: string, owners: Owners, context: Context): Promise<Placed | Refused> {
	const real = await realFolder(path);
	if (real.kind === "refused") return real;
	try {
		const untrusted = await untrustedOnPath(real.path, owners);
		if (untrusted !== undefined) return { kind: "refused", why: untrusted };
		const kind = await folderKind(real.path, context);
		if (kind === "none") return { kind: "refused", why: `${real.path} holds no plugin repository` };
		return { kind: "placed", spec: { kind: "dir", path: real.path }, folder: kind };
	} catch (error) {
		// A trust boundary: the folder, read now (it may change under the read).
		return { kind: "refused", why: `${real.path} can't be read (${errorCode(error)})` };
	}
}

/** The real path of the folder `path`, or why it is none. */
async function realFolder(path: string): Promise<{ readonly kind: "folder"; readonly path: string } | Refused> {
	try {
		const real = await realpath(path);
		if (!(await stat(real)).isDirectory()) return { kind: "refused", why: `${path} is no folder` };
		return { kind: "folder", path: real };
	} catch (error) {
		// A trust boundary: Node's error.
		const code = errorCode(error);
		if (code === "ENOENT") return { kind: "refused", why: `${path} is missing` };
		if (code === "ENOTDIR") return { kind: "refused", why: `${path} is no folder` };
		return { kind: "refused", why: `${path} can't be read (${code})` };
	}
}

/** A Node error's code, or the error's text when it has none. */
function errorCode(error: unknown): string {
	return (error as NodeJS.ErrnoException).code ?? String(error);
}

/**
 * Why the folder at real path `path` isn't the admin's alone (an element on the way others may change, or one owned by
 * someone else), or `undefined`: every folder above it is judged as passed through, the folder itself as listed.
 */
async function untrustedOnPath(path: string, owners: Owners): Promise<string | undefined> {
	const { root } = parse(path);
	const parts = path
		.slice(root.length)
		.split(sep)
		.filter((part) => part !== "");
	const chain = [root, ...parts.map((_, index) => root + parts.slice(0, index + 1).join(sep))];
	const facts = await Promise.all(chain.map((element) => lstat(element)));
	for (const [index, element] of chain.entries()) {
		const role = index === chain.length - 1 ? "listing" : "traversed";
		const why = distrust(role, facts[index]!, owners, facts[index + 1]);
		if (why !== undefined) return `${element} is ${why}`;
	}
	return undefined;
}

/** The `allowSources` patterns compiled; a pattern that can't match as written is a problem. */
async function patterns(
	values: readonly Static<typeof SourcePattern>[],
	origin: ConfigSource,
	problems: PluginPolicyProblem[],
): Promise<CompiledPattern[]> {
	const compiled: CompiledPattern[] = [];
	const seen = new Map<CompiledPattern["kind"], Set<string>>();
	for (const [index, value] of values.entries()) {
		const pattern = await compilePattern(value);
		if (pattern.kind === "refused") {
			problems.push({ at: `/plugins/allowSources/${index}`, source: origin, text: pattern.why });
			continue;
		}
		// A pattern written twice is one: the patterns are a set, by kind and text.
		const texts = seen.get(pattern.kind) ?? new Set<string>();
		seen.set(pattern.kind, texts);
		if (texts.has(pattern.text)) continue;
		texts.add(pattern.text);
		compiled.push(pattern);
	}
	return compiled;
}

/**
 * One npm name part with `*` for any run of characters: npm's characters for a scope or a package name, its first a
 * letter, digit, `~` or `*` (`parseSource`'s rule: never a leading `-`, `.` or `_`).
 */
const NPM_PART = /^[a-z0-9*~][a-z0-9*._~-]*$/;

/** A host name with an optional port: `github.com`, `git.acme.internal:2222`. */
const GIT_HOST = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/;

/** One pattern compiled, or why it can't match as written. */
async function compilePattern(value: Static<typeof SourcePattern>): Promise<CompiledPattern | Refused> {
	// The file's format: an entry is tagged by its one key (`npm`, `git` or `folder`), as the schema checked.
	if ("npm" in value) {
		const text = value.npm;
		const slash = text.indexOf("/");
		const [scope, name] =
			text.startsWith("@") && slash !== -1 ? [text.slice(1, slash), text.slice(slash + 1)] : [undefined, text];
		if ((scope !== undefined && !NPM_PART.test(scope)) || !NPM_PART.test(name)) {
			return { kind: "refused", why: "no npm name pattern: write @scope/name, @scope/* or name" };
		}
		return {
			kind: "npm",
			text,
			scope: scope === undefined ? undefined : partPattern(scope),
			name: partPattern(name),
		};
	}
	if ("git" in value) {
		const text = value.git;
		const [hostText = "", ...segments] = text.split("/");
		const host = GIT_HOST.exec(hostText.toLowerCase());
		const port = host?.[2] === undefined ? undefined : Number(host[2]);
		if (host === null || (port !== undefined && (port < 1 || port > 65535))) {
			return { kind: "refused", why: "names no host: write host/path, as github.com/acme/*" };
		}
		if (segments.length === 0 || segments.some((segment) => segment === "")) {
			return { kind: "refused", why: "has an empty path segment: write host/path, as github.com/acme/*" };
		}
		return { kind: "git", text, host: host[1]!, port, path: segments.map(partPattern) };
	}
	const text = value.folder;
	if (!isAbsolute(text)) return { kind: "refused", why: "not a full path" };
	const real = await realFolder(text);
	return real.kind === "refused" ? real : { kind: "folder", text, path: real.path };
}

/** A pattern part as an expression matching all of a part: `*` stands for any run of characters but `/`. */
function partPattern(part: string): RegExp {
	const escaped = part.split("*").map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	return new RegExp(`^${escaped.join("[^/]*")}$`);
}

/** Whether `pattern` matches the source key `key` (`npm:<name>`, `git:<host>[:<port>]/<path>`, `dir:<real path>`). */
function patternAdmits(pattern: CompiledPattern, key: PluginSourceKey): boolean {
	switch (pattern.kind) {
		case "npm": {
			if (!key.startsWith("npm:")) return false;
			const name = key.slice("npm:".length);
			const slash = name.indexOf("/");
			if (name.startsWith("@") !== (pattern.scope !== undefined)) return false;
			if (pattern.scope === undefined) return pattern.name.test(name);
			return pattern.scope.test(name.slice(1, slash)) && pattern.name.test(name.slice(slash + 1));
		}
		case "git": {
			if (!key.startsWith("git:")) return false;
			const [hostText = "", ...segments] = key.slice("git:".length).split("/");
			const [host, port] = hostText.split(":");
			if (host !== pattern.host || (pattern.port !== undefined && Number(port) !== pattern.port)) return false;
			return (
				segments.length === pattern.path.length && pattern.path.every((part, index) => part.test(segments[index]!))
			);
		}
		case "folder":
			return key.startsWith("dir:") && pathBelow(pattern.path, key.slice("dir:".length)) !== undefined;
	}
}

/** The source that set `field` in `policy`, if it sets it. */
function fieldOrigin(field: PolicyField, policy: PluginPolicy): ConfigSource | undefined {
	switch (field) {
		case "ownFolder":
			return policy.ownFolder.origin;
		case "sources":
			return policy.sources.origin;
		case "allowSources":
			return policy.allowSources?.origin;
		case "required":
		case "deny":
			return policy[field].origin;
	}
}

/** Whether `policy` sets `field`. */
function fieldSet(field: PolicyField, policy: PluginPolicy): boolean {
	return fieldOrigin(field, policy) !== undefined;
}

/**
 * Whether `field` is the same in both policies, and set by the same source: sources by their requests (resolved from
 * their file's folder), names as sets, patterns by kind and text.
 */
function sameField(field: PolicyField, a: PluginPolicy, b: PluginPolicy): boolean {
	if (!sameOrigin(fieldOrigin(field, a), fieldOrigin(field, b))) return false;
	switch (field) {
		case "ownFolder":
			return a.ownFolder.on === b.ownFolder.on;
		case "sources":
			return sameSet(
				new Set(a.sources.specs.map(({ request }) => request)),
				new Set(b.sources.specs.map(({ request }) => request)),
			);
		case "allowSources": {
			if (a.allowSources === undefined || b.allowSources === undefined) return a.allowSources === b.allowSources;
			const [x, y] = [byKind(a.allowSources.patterns), byKind(b.allowSources.patterns)];
			return x.size === y.size && [...x].every(([kind, texts]) => sameSet(texts, y.get(kind) ?? NO_TEXTS));
		}
		case "required":
		case "deny":
			return sameSet(a[field].names, b[field].names);
	}
}

/** Two sources compared field by field. */
function sameOrigin(a: ConfigSource | undefined, b: ConfigSource | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	switch (a.kind) {
		case "file":
			return b.kind === "file" && a.path === b.path;
		case "managed-preferences":
			return b.kind === "managed-preferences" && a.domain === b.domain && a.plist === b.plist;
		case "registry":
			return b.kind === "registry" && a.key === b.key;
	}
}

/** Whether two sets hold the same members. */
function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
	return a.size === b.size && [...a].every((member) => b.has(member));
}

/** Patterns by kind, each kind's texts a set (the patterns are deduplicated by kind and text at their compile). */
function byKind(patterns: readonly CompiledPattern[]): Map<CompiledPattern["kind"], Set<string>> {
	const kinds = new Map<CompiledPattern["kind"], Set<string>>();
	for (const { kind, text } of patterns) {
		const texts = kinds.get(kind) ?? new Set<string>();
		kinds.set(kind, texts);
		texts.add(text);
	}
	return kinds;
}

const NO_TEXTS: ReadonlySet<string> = new Set();

/** The field's pointer's field, for a pointer inside the section. */
function fieldOf(at: string): PolicyField | undefined {
	const [, section, field] = at.split("/");
	return section === "plugins" ? FIELDS.find((known) => known === field) : undefined;
}

/** Each field's value as shown, checked against its own schema: sources as their labels, never as written. */
const SHOWN_SCHEMAS: Readonly<Record<PolicyField, Schema>> = {
	ownFolder: bool(),
	sources: arr(str()),
	allowSources: arr(SourcePattern),
	required: arr(str()),
	deny: arr(str()),
};

/** `field`'s value in `policy` as `pi-roam config` shows it, if its schema takes it. */
function shownField(field: PolicyField, policy: PluginPolicy): ShownValue | undefined {
	const value = fieldValue(field, policy);
	return value === undefined ? undefined : shownValue(value, SHOWN_SCHEMAS[field]);
}

/** `field`'s value in `policy` as data: a default where the field isn't set; none for no `allowSources` (no limit). */
function fieldValue(field: PolicyField, policy: PluginPolicy): JsonValue | undefined {
	switch (field) {
		case "ownFolder":
			return policy.ownFolder.on;
		case "sources":
			return policy.sources.specs.map(({ label }) => label);
		case "allowSources":
			return policy.allowSources?.patterns.map((pattern) => ({ [pattern.kind]: pattern.text }));
		case "required":
		case "deny":
			return [...policy[field].names];
	}
}

/** The shown values a report entry carries, leaving out one its schema refused. */
function shown(values: { readonly effective?: ShownValue; readonly running?: ShownValue }) {
	return {
		...(values.effective === undefined ? {} : { effective: values.effective }),
		...(values.running === undefined ? {} : { running: values.running }),
	};
}

/** What no `allowSources` admits under `policy`: every source, but the owner's folders while they aren't loaded. */
function anySource(policy: PluginPolicy): string {
	return policy.ownFolder.on ? "any source" : "any source but the owner's folders";
}

/** The deny names in the file and in force that match no plugin the installed discovery found. */
function unmatchedDenies(
	state: PluginsConfigState,
	policy: PluginPolicy,
	listed: SelectionLookup,
): ConfigEntryReport[] {
	const layer = state.layers.admin;
	if (layer.kind !== "read") return [];
	// Each name at its index in the file now, reported while it is in force: a name only the file has yet isn't.
	return (layer.value.plugins?.deny ?? []).flatMap((name, index) =>
		listed.has(name as PluginName) || !policy.deny.names.has(name as PluginName)
			? []
			: [
					{
						at: `/plugins/deny/${index}`,
						layer: "admin",
						status: "not-applied",
						text: "matches no plugin",
					} as const,
				],
	);
}
