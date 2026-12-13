// The repo check of stored definitions (data.md, "The repo check"; `p4 stored`): each plugin of a repository commits
// what its code declares as stored data (`stored.json` in its folder: every table, document, thing value and persisted
// job version with Chord's fingerprint), and the check fails when the code changes a committed version in place, drops
// one, declares one the file lacks, declares one version differently in its server and worker code, or declares a
// definition another checked plugin declares too (a copy through a contract). The plugins are discovered and built as
// a Pi builds them and each server and worker script evaluated with its host's modules (`declaredBy`). Writing adds the
// versions a file lacks and never changes an entry: a version that never shipped and changed again is deleted from the
// file by hand, then written. The base's own definitions (`BASE_STORED`) are checked the same way, against
// `src/things/stored.json`.

import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { buildFacet, discoverPlugins, type Plugin } from "@earendil-works/chord/plugins";
import { KINDS } from "./app.ts";
import { linesOf } from "./failure-lines.ts";
import { PLUGIN_API, PLUGINS, ROOT } from "./install.ts";
import { declaredBy, entriesOf, STORING_KINDS, STORING_MODULES, type StoringKind } from "./stored-declarations.ts";
import {
	type Conflict,
	conflictLine,
	conflicts,
	entriesText,
	merged,
	NO_ENTRIES,
	readEntries,
	SINGULAR,
	STORED_KINDS,
	type StoredEntries,
	type StoredKind,
	sameEntries,
	unrecorded,
} from "./stored-entries.ts";
import { BASE_STORED } from "./things/stored.ts";

/**
 * One plugin's stored definitions as its code declares them and its file records them (with why a facet couldn't be
 * read); or a discovery problem.
 */
export type PluginStored =
	| {
			readonly kind: "read";
			/** Chord's name of the plugin (its folder's path in the root), or `base`. */
			readonly name: string;
			/** Its `stored.json`: in the plugin's folder (a layout B repository's top, beside `package.json`). */
			readonly file: string;
			/** What each of its storing facets that could be read declares, by kind (`server`, `worker`; the base's, `base`). */
			readonly facets: readonly { readonly kind: string; readonly entries: StoredEntries }[];
			/** Why its other facets couldn't be read (one didn't build or evaluate), line by line; none when all were. */
			readonly unread: readonly string[];
			readonly recorded: StoredEntries;
	  }
	| { readonly kind: "failed"; readonly name: string; readonly lines: readonly string[] };

/** What checking or writing found: each problem's line, and the files written. */
export type StoredOutcome = { readonly problems: readonly string[]; readonly written: readonly string[] };

/** The stored definitions of each plugin of the repository in `dir`, in discovery's order. */
export async function repositoryStored(dir: string, context: Context): Promise<PluginStored[]> {
	return discovered(dir, context, async (plugins, problems) => [
		...problems.map(({ path, error }) => ({ kind: "failed" as const, name: path, lines: linesOf(error) })),
		...(await Promise.all(plugins.map((plugin) => pluginStored(plugin, plugins, context)))),
	]);
}

/** The base's stored definitions (`BASE_STORED`) and its file, `src/things/stored.json`. */
export async function baseStored(): Promise<PluginStored> {
	const file = join(ROOT, "src", "things", STORED_FILE);
	const facets = [{ kind: "base", entries: entriesOf(BASE_STORED) }];
	return { kind: "read", name: "base", file, facets, unread: [], recorded: await recordedIn(file) };
}

/** Checks `items` against their files and each other: every problem, also a declared version a file lacks. */
export function checkedStored(items: readonly PluginStored[]): StoredOutcome {
	const claims = claimsOf(items);
	return {
		problems: items.flatMap((stored) => [...conflictLines(stored, claims), ...unrecordedLines(stored)]),
		written: [],
	};
}

/**
 * Writes the versions each of `items` declares that its file lacks (a plugin without stored data and without a file
 * gets none), only for one without problems, the file it would write checked first (`conflictLines` compares each facet
 * with it); never changes an entry. Writes nothing while any of `items` couldn't be read: which definitions it declares,
 * and so which are claimed twice, is unknown.
 */
export async function writtenStored(items: readonly PluginStored[]): Promise<StoredOutcome> {
	const claims = claimsOf(items);
	const checked = items.map((stored) => ({ stored, lines: conflictLines(stored, claims) }));
	const problems = checked.flatMap(({ lines }) => lines);
	if (items.some((stored) => stored.kind === "failed" || stored.unread.length > 0))
		return { problems: [...problems, NOT_WRITTEN], written: [] };
	const written: string[] = [];
	for (const { stored, lines } of checked) {
		if (stored.kind === "failed" || lines.length > 0) continue;
		const next = merged(stored.recorded, declaredOf(stored));
		if (sameEntries(next, stored.recorded)) continue;
		await writeFile(stored.file, entriesText(next));
		written.push(stored.file);
	}
	return { problems, written };
}

/** Prints `outcome` (each file written, each problem) and exits 1 when it has a problem: `p4 stored`'s end. */
export function reportStored({ problems, written }: StoredOutcome): void {
	for (const file of written) console.log(`wrote ${file}`);
	for (const line of problems) console.error(line);
	if (problems.length > 0) process.exit(1);
}

/** The file each plugin commits its stored definitions in. */
const STORED_FILE = "stored.json";

/** Why `--write` wrote nothing. */
const NOT_WRITTEN =
	"nothing written: a plugin's code couldn't be read, so which stored definitions it declares (and which of them " +
	"another plugin declares too) is unknown";

/** Why one stored definition is in two plugins' code, and the rule (plugins.md §6). */
const COPIED =
	"a plugin's stored definitions are its own; a contract file re-exporting from a module that declares stored data " +
	"copies the definition into every importer's bundle (plugins.md §6)";

/**
 * What keeps `stored` from being written, one line each: a facet couldn't be read, it declares a definition another
 * of the checked plugins declares too (`claims`), its facets declare one version differently, or a facet changes or
 * drops a version of the file it would write (the recorded one with every facet's versions added): a recorded version
 * (`conflictText`), or one another facet declares (`apartLine`).
 */
function conflictLines(stored: PluginStored, claims: ReadonlyMap<string, readonly string[]>): string[] {
	if (stored.kind === "failed") return stored.lines.map((line) => `${stored.name}: ${line}`);
	const { name, file, facets, recorded } = stored;
	const lines = new Set(stored.unread.map((line) => `${name}: ${line}`));
	for (const { stored: kind, definition } of definitionsOf(declaredOf(stored))) {
		const others = (claims.get(definition) ?? []).filter((plugin) => plugin !== name);
		if (others.length > 0)
			lines.add(
				`${name}: ${definition} (${SINGULAR[kind]}) is declared by ${[name, ...others].join(" and ")}; ${COPIED}`,
			);
	}
	const proposed = merged(recorded, declaredOf(stored));
	for (const [at, { kind, entries }] of facets.entries()) {
		for (const { kind: other, entries: theirs } of facets.slice(at + 1)) {
			for (const conflict of conflicts(entries, theirs)) {
				if (conflict.kind === "edited")
					lines.add(
						`${name}: ${conflict.name} (${SINGULAR[conflict.stored]}) version ${conflict.version} is declared ` +
							`differently in its ${kind} and ${other} code: ${conflict.what}`,
					);
			}
		}
		const withRecorded = conflicts(recorded, entries);
		for (const conflict of withRecorded) lines.add(`${name}: ${conflictText(conflict, file)}`);
		for (const conflict of conflicts(proposed, entries)) {
			if (conflict.kind !== "edited" && !withRecorded.some((each) => sameConflict(each, conflict)))
				lines.add(`${name}: ${apartLine(conflict, kind, facets)}`);
		}
	}
	return [...lines];
}

/**
 * A version facet `kind` lacks or declares no newer than, which another of `facets` declares: a definition in several
 * of a plugin's facets has one history.
 */
function apartLine(
	conflict: Exclude<Conflict, { readonly kind: "edited" }>,
	kind: string,
	facets: PluginFacets,
): string {
	const stored = conflict.kind === "dropped" ? "tables" : conflict.stored;
	const others = facets
		.filter((facet) => facet.kind !== kind && facet.entries[stored][conflict.name]?.[conflict.version] !== undefined)
		.map((facet) => facet.kind);
	return (
		`${conflict.name} (${SINGULAR[stored]}) version ${conflict.version} is in its ${others.join(" and ")} code's ` +
		`history, not its ${kind} code's: a definition in several of a plugin's facets has one history, the same in each`
	);
}

/** A plugin's facets as `PluginStored` holds them. */
type PluginFacets = Extract<PluginStored, { readonly kind: "read" }>["facets"];

/** Whether two conflicts name the same kind, definition and version. */
function sameConflict(a: Conflict, b: Conflict): boolean {
	return a.kind === b.kind && a.name === b.name && a.version === b.version;
}

/** Each definition name to the checked plugins whose code declares it. */
function claimsOf(items: readonly PluginStored[]): ReadonlyMap<string, readonly string[]> {
	const claims = new Map<string, string[]>();
	for (const stored of items) {
		if (stored.kind === "failed") continue;
		for (const { definition } of definitionsOf(declaredOf(stored))) {
			const claimed = claims.get(definition);
			if (claimed === undefined) claims.set(definition, [stored.name]);
			else claimed.push(stored.name);
		}
	}
	return claims;
}

/** What `stored`'s facets declare together (compared with each other first: `conflictLines`). */
function declaredOf(stored: Extract<PluginStored, { readonly kind: "read" }>): StoredEntries {
	return stored.facets.reduce((all, { entries }) => merged(all, entries), NO_ENTRIES);
}

/** Every definition name of `entries`, with its kind. */
function definitionsOf(entries: StoredEntries): { readonly stored: StoredKind; readonly definition: string }[] {
	return STORED_KINDS.flatMap((stored) =>
		Object.keys(entries[stored])
			.sort()
			.map((definition) => ({ stored, definition })),
	);
}

/** Each version `stored` declares that its file lacks, one line each. */
function unrecordedLines(stored: PluginStored): string[] {
	if (stored.kind === "failed") return [];
	return unrecorded(stored.recorded, declaredOf(stored)).map(
		({ stored: kind, name, version }) =>
			`${stored.name}: ${name} (${SINGULAR[kind]}) version ${version} is not in ${stored.file}: p4 stored --write adds it`,
	);
}

/** A conflict's line for the repo, with how to change an entry of a version that never shipped. */
function conflictText(conflict: Conflict, file: string): string {
	const line = conflictLine(conflict);
	if (conflict.kind !== "edited") return line;
	return `${line}. If version ${conflict.version} never shipped, delete its entry in ${file} and write it again (p4 stored --write)`;
}

/** The stored definitions of `plugin` (of `plugins`, its discovery), its server and worker scripts built and evaluated. */
async function pluginStored(plugin: Plugin, plugins: readonly Plugin[], context: Context): Promise<PluginStored> {
	const lines: string[] = [];
	const facets: { readonly kind: StoringKind; readonly entries: StoredEntries }[] = [];
	for (const kind of STORING_KINDS) {
		if (plugin.facets[kind] === undefined) continue;
		const options = {
			hostPackages: Object.keys(STORING_MODULES[kind]),
			platform: KINDS[kind].platform,
			plugins,
			api: PLUGIN_API,
		};
		const built = await buildFacet(plugin, kind, options, context);
		if (built.kind === "failed") {
			lines.push(`its ${kind} code did not build:`, ...built.errors);
			continue;
		}
		const read = declaredBy(plugin, built, kind);
		if (read.kind === "failed") {
			lines.push(`its ${kind} code did not evaluate to read its stored data: ${linesOf(read.error).join("\n")}`);
			continue;
		}
		facets.push({ kind, entries: read.entries });
	}
	const file = join(plugin.dir, STORED_FILE);
	return { kind: "read", name: plugin.name, file, facets, unread: lines, recorded: await recordedIn(file) };
}

/** The entries `file` records; none without the file. */
async function recordedIn(file: string): Promise<StoredEntries> {
	let text: string;
	try {
		text = await readFile(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return NO_ENTRIES;
		throw error;
	}
	return readEntries(text, file);
}

/**
 * Runs `withPlugins` with the plugins of the repository in `dir` as a Pi discovers them, and discovery's problems: the
 * built-in plugins' root as it is, any other repository linked into a root of its own (removed after), as `testServer`
 * links a plugin under test.
 */
async function discovered<T>(
	dir: string,
	context: Context,
	withPlugins: (plugins: readonly Plugin[], problems: Discovery["problems"]) => Promise<T>,
): Promise<T> {
	const real = await realpath(dir);
	const kinds = Object.keys(KINDS);
	if (real === (await realpath(PLUGINS))) {
		const { plugins, problems } = await discoverPlugins([real], { kinds }, context);
		return withPlugins(plugins, problems);
	}
	const root = await mkdtemp(join(tmpdir(), "p4-stored-"));
	try {
		await symlink(real, join(root, basename(real)), "dir");
		const { plugins, problems } = await discoverPlugins([root], { kinds }, context);
		return await withPlugins(plugins, problems);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

/** Chord's discovery, as `discoverPlugins` answers it. */
type Discovery = Awaited<ReturnType<typeof discoverPlugins>>;
