// Generation tokens for the hot-swap probe (`probe.ts`): copies of the plugins under test (the built-ins or an author's
// own), every facet file of theirs, as Chord's discovery finds it, ending with a token of its generation, held weakly
// in `globalThis.__hsTokens` of the host that evaluated it. The token sits in the facet script's top scope (Loader D:
// one script per facet, its files hoisted into one function), kept there by a closure that is never made, so it lives
// in the script's V8 context: any closure the generation made (a component, a listener, a timer, a callback handed to a
// registry) and any instance of a class it defined keeps it. A token alive after its generation was replaced is that
// generation retained; a heap snapshot names what holds it (`heap-snapshot.ts`, `nodesByStringProperty`: the object
// whose `hsTokenName` is `tokenName(...)`).

import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { discoverPlugins } from "@earendil-works/chord/plugins";
import { KINDS } from "../../../../app.ts";
import { ROOT } from "../../../../install.ts";

/** A facet kind the probe marks: the page's, the server's and a session worker's. */
export type FacetKind = "server" | "worker" | "web";

/** The kinds the probe marks, in order. */
export const FACET_KINDS: readonly FacetKind[] = ["server", "worker", "web"];

/** One marked facet: its plugin's name as Chord names it, its kind, its file. */
export type FacetFile = { readonly plugin: string; readonly kind: FacetKind; readonly path: string };

/** A token as a host answers it. */
export type TokenState = {
	/** The probe run that marked it: a test process may run several, one after another. */
	readonly run: string;
	readonly plugin: string;
	readonly kind: FacetKind;
	readonly gen: number;
	readonly alive: boolean;
};

/** What discovery found in a copied root: each top folder's plugins by name, and their facet files. */
export type Discovered = {
	readonly root: string;
	/** Each folder at the root's top, its plugins' names (one, or a repository's several). */
	readonly folders: ReadonlyMap<string, readonly string[]>;
	readonly facets: readonly FacetFile[];
};

/** The built-in plugins' root. */
const BUILT_IN = join(ROOT, "plugins");

/** Copies the built-in plugins without their tests into a new folder in `temp`; answers it. */
export async function copyBuiltIns(temp: string): Promise<string> {
	const copy = await mkdtemp(join(temp, "p4-hot-swap-built-in-"));
	try {
		await cp(BUILT_IN, copy, { recursive: true, filter: (source) => !inTests(BUILT_IN, source) });
		return copy;
	} catch (error) {
		await removeTree(copy);
		throw error;
	}
}

/**
 * Copies each folder of `dirs` (a repository, as `testServer` takes its `plugins`) without its tests into `root`, each
 * under its folder's name; answers the copies' paths.
 */
export async function copyPlugins(dirs: readonly string[], root: string): Promise<string[]> {
	const copies: string[] = [];
	for (const dir of dirs) {
		const copy = join(
			root,
			dir
				.replace(/[/\\]+$/, "")
				.split(/[/\\]/)
				.at(-1)!,
		);
		await cp(dir, copy, { recursive: true, filter: (source) => !inTests(dir, source) });
		copies.push(copy);
	}
	return copies;
}

/**
 * The plugins in `root` (a copy) as Chord's discovery finds them, every layout it accepts: each top folder's plugin
 * names and each plugin's facet file of `kinds`. A discovery problem throws: a plugin left out would go untested.
 */
export async function discover(root: string, kinds: readonly FacetKind[], context: Context): Promise<Discovered> {
	const real = await realpath(root);
	const { plugins, problems } = await discoverPlugins([real], { kinds: Object.keys(KINDS) }, context);
	if (problems.length > 0) {
		throw new Error(
			`hotSwapProbe: discovery in ${root}: ${problems.map((problem) => JSON.stringify(problem)).join("; ")}`,
		);
	}
	const folders = new Map<string, string[]>();
	for (const entry of await readdir(real, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const dir = await realpath(join(real, entry.name));
		const names = plugins
			.filter((plugin) => plugin.dir === dir || plugin.dir.startsWith(`${dir}${sep}`))
			.map((plugin) => plugin.name);
		if (names.length > 0) folders.set(entry.name, names);
	}
	const facets = plugins.flatMap((plugin) =>
		kinds.flatMap((kind) => {
			const path = plugin.facets[kind];
			return path === undefined ? [] : [{ plugin: plugin.name, kind, path }];
		}),
	);
	return { root: real, folders, facets };
}

const BEGIN = "\n// hot-swap probe: begin\n";
const END = "// hot-swap probe: end\n";

/**
 * Writes generation `gen`'s token of run `run` at the end of each of `files` (replacing an earlier generation's), the
 * source before it given by `sourceOf` when given (a control: a setup that throws at a generation).
 */
export async function markGeneration(
	files: readonly FacetFile[],
	gen: number,
	run: string,
	sourceOf?: (file: FacetFile) => string | undefined,
): Promise<void> {
	await Promise.all(
		files.map(async (file) => {
			const text = await readFile(file.path, "utf8");
			const begin = text.indexOf(BEGIN);
			const source = sourceOf?.(file) ?? (begin < 0 ? text : text.slice(0, begin));
			await writeFile(file.path, `${source}${tokenSource(run, file, gen)}`);
		}),
	);
}

/** A generation's token's name, its `hsTokenName`: what a heap snapshot finds it by. */
export function tokenName(run: string, plugin: string, kind: FacetKind, gen: number): string {
	return `hot-swap token ${JSON.stringify([run, plugin, kind, gen])}`;
}

/**
 * The token's lines, valid TypeScript and JavaScript alike: an object naming itself in its property `hsTokenName`
 * (minification renames classes, never property names); `__hsKeep` is never set, so its closure is never made, but its
 * mention puts the token in the script's context.
 */
function tokenSource(run: string, file: FacetFile, gen: number): string {
	const entry = { run, plugin: file.plugin, kind: file.kind, gen };
	return `${BEGIN}const __hsToken = { hsTokenName: ${JSON.stringify(tokenName(run, file.plugin, file.kind, gen))} };
globalThis["__hsKeep"]?.(() => __hsToken);
(globalThis["__hsTokens"] ??= []).push({ ...${JSON.stringify(entry)}, ref: new WeakRef(__hsToken) });
${END}`;
}

/** A token as `globalThis.__hsTokens` keeps it. */
type HeldToken = {
	readonly run: string;
	readonly plugin: string;
	readonly kind: FacetKind;
	readonly gen: number;
	readonly ref: WeakRef<object>;
};

/** This process's tokens of run `run` (a host in the test's process: the server). */
export function tokenStates(run: string): TokenState[] {
	const tokens = (globalThis as { __hsTokens?: HeldToken[] }).__hsTokens ?? [];
	return tokens.filter((token) => token.run === run).map(stateOf);
}

/** Lets go of run `run`'s tokens in this process (its end: the server's host is gone). */
export function releaseTokens(run: string): void {
	const held = globalThis as { __hsTokens?: HeldToken[] };
	const kept = (held.__hsTokens ?? []).filter((token) => token.run !== run);
	if (kept.length === 0) delete held.__hsTokens;
	else held.__hsTokens = kept;
}

/** A token's state now. */
function stateOf(token: HeldToken): TokenState {
	return {
		run: token.run,
		plugin: token.plugin,
		kind: token.kind,
		gen: token.gen,
		alive: token.ref.deref() !== undefined,
	};
}

/** An expression a page evaluates to its tokens of run `run` (`TokenState[]`), as `stateOf` maps them. */
export function tokensExpression(run: string): string {
	return `(globalThis.__hsTokens ?? []).filter((t) => t.run === ${JSON.stringify(run)}).map((t) => ({ run: t.run, plugin: t.plugin, kind: t.kind, gen: t.gen, alive: t.ref.deref() !== undefined }))`;
}

/** Removes `path` and everything under it (a run's copies and folders), whatever is there. */
export async function removeTree(path: string): Promise<void> {
	await rm(path, { recursive: true, force: true });
}

/** Whether `source` lies in a `test` folder of `dir`: no build reads a plugin's tests. */
function inTests(dir: string, source: string): boolean {
	return relative(dir, source).split(sep).includes("test");
}
