// Base bundles (slice 11 §1, decision "Slice 11, P3"): a client kind's base code built on the server at start by
// esbuild from the app's entry (its start code, its API with the kind's module, Chord, React: inlined once), named by
// the hash of everything it is made of, served forever. A page's is an ES module script with its stylesheet and assets,
// and a lazy chunk for each literal `import("…")` in it (decision "Lazy page modules"): fetched at the first call,
// sharing the main script's modules through shared chunks (React once); a computed `import(x)` is refused. A
// terminal's is one CommonJS script the sandbox evaluates with its own `require` (its allowed builtins only). Packages
// resolve as the server process resolves them, so a base reads the same package files as the server runs: with its
// conditions (`--conditions`), and through a tsconfig's `paths` for a server that resolves through them; every file it
// read is recorded with its bytes' hash (`BaseInputs`). The build runs in the base child (`base-process.ts`).

import { createHash } from "node:crypto";
import { extname, resolve } from "node:path";
import type { BuildResult, Metafile } from "esbuild";
import type { Context } from "../../context/index.ts";
import { esbuildBuild } from "../esbuild.ts";
import { type BaseInputs, recordedSources } from "../plugins/base-inputs.ts";
import { type BaseAnswer, type BaseRequest, failureOf, inBaseChild } from "./base-process.ts";
import { ASSET_EXTENSIONS, mimeOf, type ServedFile } from "./served.ts";

/**
 * A built base bundle: its hash, its script's and stylesheet's paths (under the surface's prefix), the chunks the
 * script imports statically (a page preloads them; none for a terminal), every file by path, and the files esbuild read
 * for it with their bytes' hashes (the app's base code, its lazy chunks' too: a file that differs from them outdates
 * the bundle).
 */
export type BaseBundle = {
	readonly hash: string;
	readonly script: string;
	readonly style: string | undefined;
	readonly preload: readonly string[];
	readonly files: ReadonlyMap<string, ServedFile>;
	readonly inputs: BaseInputs;
};

/** Where a base bundle runs: a page (a script, its CSS and assets), or a terminal's sandbox (one CommonJS script). */
export type BasePlatform = "browser" | "sandbox";

/**
 * How a base bundle's packages resolve, as the server process resolves them: `conditions` (by default the server
 * process's, `processConditions`), and `tsconfig`, a tsconfig.json whose `paths` map packages to files, for a server
 * whose loader resolves through them (a source checkout without `dist/`). Without `tsconfig` every tsconfig.json is
 * ignored.
 */
export type BaseResolution = { readonly conditions?: readonly string[]; readonly tsconfig?: string };

/**
 * Builds the base bundle of `entry` for `platform`, its files under `prefix` (`/_chord/web/`): the script
 * `base.<hash>.js`, the stylesheet `base.<hash>.css` when it imports CSS (a lazy chunk's CSS included), a page's chunks
 * under `lazy/` and assets under `assets/`, each by its own hash.
 * Packages resolve by `resolution`. Runs in the base child (`inBaseChild`), killed at `context`'s abort. Rejects with
 * esbuild's failure (its `message`, `errors` and `warnings`), when the child ends without an answer, or at the abort.
 */
export async function buildBase(
	entry: string,
	platform: BasePlatform,
	prefix: string,
	resolution: BaseResolution,
	context: Context,
): Promise<BaseBundle> {
	const own = processConditions(process.execArgv, process.env.NODE_OPTIONS);
	const conditions = resolution.conditions ?? own;
	const tsconfig = resolution.tsconfig === undefined ? {} : { tsconfig: resolution.tsconfig };
	const request: BaseRequest = { kind: "build", entry, platform, prefix, resolution: { conditions, ...tsconfig } };
	// The child answers a build with the bundle or the failure.
	const answer = (await inBaseChild(request, own, context)) as Exclude<BaseAnswer, { readonly kind: "scanned" }>;
	if (answer.kind === "built") return answer.bundle;
	throw failureOf(answer);
}

/** Builds the base bundle `request` asks for in this process: the child's work (`base-child.ts`). */
export async function buildHere(request: Extract<BaseRequest, { readonly kind: "build" }>): Promise<BaseBundle> {
	const { entry, platform, prefix, resolution } = request;
	const browser = platform === "browser";
	const inputs = new Map<string, string>();
	const result = await esbuildBuild({
		entryPoints: [entry],
		outdir: "/",
		entryNames: "base",
		assetNames: "assets/[name]-[hash]",
		publicPath: prefix,
		write: false,
		bundle: true,
		...(browser ? PAGE_FORMAT : { format: "cjs" }),
		platform: browser ? "browser" : "node",
		target: browser ? "es2022" : "node22",
		minify: true,
		legalComments: "none",
		// The given tsconfig for every file (its `paths` are how the server resolves); else none: TypeScript is stripped,
		// JSX compiled with the automatic React runtime.
		...(resolution.tsconfig === undefined ? { tsconfigRaw: "{}" } : { tsconfig: resolution.tsconfig }),
		jsx: "automatic",
		define: { "process.env.NODE_ENV": '"production"' },
		// Custom conditions drop esbuild's default `module`, which a browser build keeps; the platform stays its own.
		conditions: browser ? [...resolution.conditions, "module"] : [...resolution.conditions],
		// Fonts and images a stylesheet's `url()` (or a script) names: files under `assets/`, named by their content.
		loader: Object.fromEntries(ASSET_EXTENSIONS.map((extension) => [`.${extension}`, "file" as const])),
		// Every file read, a lazy chunk's too: an edit of any outdates the bundle.
		plugins: [recordedSources(inputs)],
		logLevel: "silent",
	});
	return { ...servedOutputs(result, prefix), inputs };
}

/**
 * How a page's base is built: an ES module, each literal `import("…")` a chunk of its own under `lazy/`, the modules a
 * chunk shares with the script (or another chunk) in shared chunks under `lazy/` that both import, so each module runs
 * once (one React). The metafile names the chunks the script imports statically. A computed `import(x)` is refused,
 * naming its file and line: it would load code the build never saw, from no file the surface serves.
 */
const PAGE_FORMAT = {
	format: "esm",
	splitting: true,
	chunkNames: "lazy/[name].[hash]",
	metafile: true,
	logOverride: { "unsupported-dynamic-import": "error" },
} as const;

/**
 * A build's outputs as served files under `prefix`: the script and stylesheet renamed `base.<hash>` (the hash of every
 * output: a changed chunk changes the base too), chunks and assets at their own content-named paths. A chunk's own
 * stylesheet is dropped: esbuild puts it into the base's too, which the page loads.
 */
function servedOutputs(result: BuildResult<{ write: false }>, prefix: string): Omit<BaseBundle, "inputs"> {
	const outputs = result.outputFiles
		.filter((output) => !(output.path.startsWith("/lazy/") && output.path.endsWith(".css")))
		.sort((a, b) => (a.path < b.path ? -1 : 1));
	const hash = createHash("sha256");
	for (const output of outputs) hash.update(output.path).update(output.contents);
	const digest = hash.digest("hex").slice(0, 16);
	const served = (path: string): string =>
		path === "/base.js" || path === "/base.css"
			? `${prefix}base.${digest}${extname(path)}`
			: `${prefix}${path.slice(1)}`;
	const files = new Map<string, ServedFile>();
	for (const output of outputs) {
		// A copy of its own: esbuild's contents are views of one buffer, which a structured clone would send whole.
		files.set(served(output.path), { mime: mimeOf(output.path), bytes: output.contents.slice() });
	}
	const preload = result.metafile === undefined ? [] : staticChunks(result.metafile, "/base.js").map(served);
	const style = outputs.some((output) => output.path === "/base.css") ? served("/base.css") : undefined;
	return { hash: digest, script: served("/base.js"), style, preload, files };
}

/** The chunks `from` imports statically, and theirs, as output paths: what a page preloads beside its script. */
function staticChunks(metafile: Metafile, from: string): string[] {
	// The metafile's paths are relative to esbuild's working directory, this process's.
	const imports = new Map(Object.entries(metafile.outputs).map(([path, output]) => [resolve(path), output.imports]));
	const found = new Set<string>();
	const visit = (path: string): void => {
		for (const { path: imported, kind } of imports.get(path) ?? []) {
			const chunk = resolve(imported);
			if (kind !== "import-statement" || found.has(chunk)) continue;
			found.add(chunk);
			visit(chunk);
		}
	};
	visit(from);
	return [...found];
}

/**
 * The resolution conditions of a Node process started with `execArgv` and the environment's `nodeOptions`
 * (`NODE_OPTIONS`): the `--conditions` and `-C` flags of both.
 */
export function processConditions(execArgv: readonly string[], nodeOptions: string | undefined): string[] {
	return conditionsOf([...splitNodeOptions(nodeOptions ?? ""), ...execArgv]);
}

/** The conditions of `--conditions=<name>`, `--conditions <name>`, `-C <name>` and `-C=<name>` in `args`. */
export function conditionsOf(args: readonly string[]): string[] {
	const conditions: string[] = [];
	for (let i = 0; i < args.length; i++) {
		const flag = args[i]!;
		const inline = /^(?:--conditions|-C)=(.*)$/.exec(flag);
		if (inline !== null) conditions.push(inline[1]!);
		else if ((flag === "--conditions" || flag === "-C") && i + 1 < args.length) conditions.push(args[++i]!);
	}
	return conditions;
}

/**
 * `NODE_OPTIONS` split as Node splits it: at spaces outside double quotes; inside them a backslash takes the next
 * character as it is.
 */
function splitNodeOptions(text: string): string[] {
	const args: string[] = [];
	let current = "";
	let quoted = false;
	let started = false;
	for (let i = 0; i < text.length; i++) {
		const char = text[i]!;
		if (quoted && char === "\\" && i + 1 < text.length) current += text[++i];
		else if (char === '"') quoted = !quoted;
		else if (char === " " && !quoted) {
			if (started) args.push(current);
			current = "";
			started = false;
			continue;
		} else current += char;
		started = true;
	}
	if (started) args.push(current);
	return args;
}
