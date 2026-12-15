// Generation tokens for the hot-swap collection probes: a copy of the built-in plugins whose facet files each end with a
// token of their generation, held weakly in `globalThis.__hsTokens` of the host that evaluated them. The token sits in
// the facet script's top scope (Loader D: one script per facet, its files hoisted into one function), kept there by a
// closure that is never called, so it lives in the script's V8 context: any closure the generation made (a component,
// a listener, a timer, a callback handed to a registry) and any instance of a class it defined keeps it. A token alive
// after its generation was replaced is that generation retained; a heap snapshot names what holds it
// (`heap-snapshot.ts`, `tokenNodes`: the object whose `hsTokenName` is `HsToken_<plugin>_<kind>_<gen>`).

import { cp, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { ROOT } from "../../../../install.ts";

/** A facet kind of p4. */
export type FacetKind = "server" | "worker" | "web";

/** One facet file of the copy. */
export type FacetFile = { readonly plugin: string; readonly kind: FacetKind; readonly path: string };

/** A token as a host keeps it (`globalThis.__hsTokens`). */
export type TokenState = {
	readonly plugin: string;
	readonly kind: FacetKind;
	readonly gen: number;
	readonly alive: boolean;
};

/** The built-in plugins' root. */
const BUILT_IN = join(ROOT, "plugins");

/** The facet files by kind, as discovery finds them at a plugin's top. */
const FILES: Readonly<Record<FacetKind, readonly string[]>> = {
	server: ["server.ts"],
	worker: ["worker.ts"],
	web: ["web.tsx", "web.ts"],
};

/** Copies the built-in plugins without their tests into a new temporary directory; answers it. */
export async function copyBuiltIns(): Promise<string> {
	const copy = await mkdtemp(join(tmpdir(), "p4-hot-swap-built-in-"));
	await cp(BUILT_IN, copy, { recursive: true, filter: (source) => !inTests(BUILT_IN, source) });
	return copy;
}

/**
 * Copies each plugin folder of `dirs` (a repository of one plugin, as `testServer` takes them) without its tests into
 * one new temporary directory, each under its folder's name; answers the directory and the copies' paths.
 */
export async function copyPlugins(
	dirs: readonly string[],
): Promise<{ readonly root: string; readonly copies: string[] }> {
	const root = await mkdtemp(join(tmpdir(), "p4-hot-swap-plugins-"));
	const copies: string[] = [];
	for (const dir of dirs) {
		const copy = join(root, basename(dir));
		await cp(dir, copy, { recursive: true, filter: (source) => !inTests(dir, source) });
		copies.push(copy);
	}
	return { root, copies };
}

/** Whether `source` lies in a `test` folder of `dir`: no build reads a plugin's tests. */
function inTests(dir: string, source: string): boolean {
	return relative(dir, source).split(sep).includes("test");
}

/** The facet files of `kinds` in the plugin root `root`, by plugin folder. */
export async function facetFiles(root: string, kinds: readonly FacetKind[]): Promise<FacetFile[]> {
	const found: FacetFile[] = [];
	for (const entry of await readdir(root, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const names = new Set(await readdir(join(root, entry.name)));
		for (const kind of kinds) {
			const file = FILES[kind].find((name) => names.has(name));
			if (file !== undefined) found.push({ plugin: entry.name, kind, path: join(root, entry.name, file) });
		}
	}
	return found.sort((a, b) => a.plugin.localeCompare(b.plugin) || a.kind.localeCompare(b.kind));
}

const BEGIN = "\n// hot-swap probe: begin\n";
const END = "// hot-swap probe: end\n";

/**
 * Writes generation `gen`'s token at the end of each of `files` (replacing an earlier generation's), the source before
 * it given by `sourceOf` when given (a test's control: a setup that throws at a generation).
 */
export async function markGeneration(
	files: readonly FacetFile[],
	gen: number,
	sourceOf?: (file: FacetFile) => string,
): Promise<void> {
	await Promise.all(
		files.map(async (file) => {
			const text = await readFile(file.path, "utf8");
			const begin = text.indexOf(BEGIN);
			const source = begin < 0 ? text : text.slice(0, begin);
			await writeFile(file.path, `${sourceOf === undefined ? source : sourceOf(file)}${tokenSource(file, gen)}`);
		}),
	);
}

/** The name of a generation's token, its `hsTokenName` (a heap snapshot finds it by that edge). */
export function tokenClass(plugin: string, kind: FacetKind, gen: number): string {
	return `HsToken_${plugin.replace(/\W/g, "_")}_${kind}_${gen}`;
}

/**
 * The token's lines: an object naming itself in its property `hsTokenName` (minification renames classes, never
 * property names); `__hsKeep` is never set, so its closure is never made, but its mention puts the token in the
 * script's context.
 */
function tokenSource(file: FacetFile, gen: number): string {
	const name = tokenClass(file.plugin, file.kind, gen);
	return `${BEGIN}const __hsToken = { hsTokenName: ${JSON.stringify(name)} };
(globalThis as any).__hsKeep?.(() => __hsToken);
((globalThis as any).__hsTokens ??= []).push({ plugin: ${JSON.stringify(file.plugin)}, kind: ${JSON.stringify(file.kind)}, gen: ${gen}, ref: new WeakRef(__hsToken) });
${END}`;
}

/** This process's tokens (a host in the test's process: the server). */
export function tokenStates(): TokenState[] {
	const tokens = (
		globalThis as { __hsTokens?: { plugin: string; kind: FacetKind; gen: number; ref: WeakRef<object> }[] }
	).__hsTokens;
	return (tokens ?? []).map((t) => ({
		plugin: t.plugin,
		kind: t.kind,
		gen: t.gen,
		alive: t.ref.deref() !== undefined,
	}));
}

/** An expression a host evaluates to its tokens' states (`TokenState[]`). */
export const TOKENS = `(globalThis.__hsTokens ?? []).map((t) => ({ plugin: t.plugin, kind: t.kind, gen: t.gen, alive: t.ref.deref() !== undefined }))`;

/** An expression: whether the host evaluated generation `gen` of every one of `files` (of its kind). */
export function evaluated(files: readonly FacetFile[], gen: number): string {
	const wanted = JSON.stringify(files.map((file) => `${file.plugin}/${file.kind}`));
	return `(() => { const have = new Set((globalThis.__hsTokens ?? []).filter((t) => t.gen === ${gen}).map((t) => t.plugin + "/" + t.kind)); return ${wanted}.every((k) => have.has(k)); })()`;
}

/** The retained generations among `states`: older than the newest generation of their plugin and kind, yet alive. */
export function retained(states: readonly TokenState[]): TokenState[] {
	const newest = new Map<string, number>();
	for (const state of states) {
		const key = `${state.plugin}/${state.kind}`;
		newest.set(key, Math.max(newest.get(key) ?? -1, state.gen));
	}
	return states.filter((state) => state.alive && state.gen < newest.get(`${state.plugin}/${state.kind}`)!);
}
