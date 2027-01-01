// What contract files declare (`readContractFiles`): each export's contract versions, registry, component token, context
// or schema, by running the files in a QuickJS sandbox, the one agents' scripts run in. So a fingerprint is Chord's own,
// and nothing a file does reaches this computer: it has no files, no network, no process, and is stopped after
// `RUN_MS`. That holds for a published version as npm has it too, whose files may be anybody's: its package's name may
// have been taken by somebody else before its author first publishes. What such a package imports is read while it is
// built, before it runs, and could end up in what the check prints: so it gets its own files and installed packages'
// alone (`ownImports`), no other file of this computer, whatever path or link leads there. Not held to it yet: an
// `import type`, which TypeScript alone reads (`package-contracts.ts`): a text that is a type in another TypeScript file.
//
// Of Pi Roam's entry points only `/v1` is real in there, with the contract files of built-in plugins and of other
// packages. What a file takes from `/v1/server`, `/v1/worker`, the page's packages or Node is inert: it can be passed on,
// called and read, and does nothing. `/v1/web`'s makers of names answer the name. A contract that has a schema from an
// inert module has no fingerprint here, which is said (`unread`).

import { readFile, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, extname, join, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import { type BuildFailure, build, type Plugin } from "esbuild";
import { QuickJS } from "quickjs-wasi";
import { KINDS } from "../../app.ts";

/** A version of a contract: its fingerprint, or why it has none here, and what it is made of, as JSON schemas. */
export type DeclaredVersion = {
	readonly version: number;
	readonly fingerprint: string | undefined;
	readonly unread: string | undefined;
	readonly params: JsonValue;
	readonly members: Readonly<Record<string, Readonly<Record<string, JsonValue>>>>;
	readonly ticks: Readonly<Record<string, readonly string[]>>;
};

/** What a contract file exports under one name. `other`: a function, a constant, anything no name of a plugin's makes. */
export type Declared =
	| {
			readonly kind: "object";
			readonly name: string;
			readonly of: string;
			readonly versions: readonly DeclaredVersion[];
	  }
	| { readonly kind: "registry"; readonly name: string; readonly version: number }
	| { readonly kind: "component" | "context"; readonly name: string }
	| { readonly kind: "schema"; readonly fingerprint: string; readonly schema: JsonValue }
	| { readonly kind: "other" };

/** How long the files may run. */
const RUN_MS = 20_000;

/** The most memory they may take. */
const MEMORY_BYTES = 512 * 1024 * 1024;

/** Whose the files of a package are: its author's who checks it, or as a registry has them, anybody's. */
export type FilesOf = "author" | "anybody";

/**
 * What each of `files` (absolute, each of one package at `root`, its real path) exports, by export name; `conditions` as
 * Node resolves packages with. Throws where a file doesn't build, or throws when it is run, saying so; of `anybody`'s
 * also where one imports a file that is none of the package's.
 */
export async function readContractFiles(
	root: string,
	of: FilesOf,
	files: readonly string[],
	conditions: readonly string[],
	context: Context,
): Promise<ReadonlyMap<string, Readonly<Record<string, Declared>>>> {
	const imports = files.map((file, at) => `import * as file${at} from ${JSON.stringify(file)};`);
	const built = await build({
		stdin: {
			contents: [
				...imports,
				`import { contractData, fingerprintOf, snapshotSchema } from ${JSON.stringify(CHORD_CONTRACTS)};`,
				`globalThis.declared = [${files.map((_, at) => `file${at}`).join(", ")}];`,
				"globalThis.chord = { contractData, fingerprintOf, snapshotSchema };",
			].join("\n"),
			resolveDir: root,
		},
		bundle: true,
		write: false,
		format: "iife",
		platform: "browser",
		target: "es2023",
		conditions: [...conditions],
		jsx: "automatic",
		logLevel: "silent",
		tsconfigRaw: {},
		plugins: [hostModules(root), ...(of === "anybody" ? [ownImports(root)] : [])],
	}).catch((error: BuildFailure) => {
		// esbuild's own text is a line per error, each by its file from the working folder.
		const [first] = error.errors;
		if (first === undefined) throw error;
		const at = first.location === null ? "" : `${basename(first.location.file)}:${first.location.line}: `;
		throw new Error(`${at}${first.text}`);
	});
	context.abortSignal?.throwIfAborted();
	const wasm = await readFile(createRequire(import.meta.url).resolve("quickjs-wasi/quickjs.wasm"));
	const end = Date.now() + RUN_MS;
	using vm = await QuickJS.create({
		wasm,
		memoryLimit: MEMORY_BYTES,
		interruptHandler: () => Date.now() > end || context.abortSignal?.aborted === true,
	});
	vm.evalCode(INERT).dispose();
	vm.evalCode(built.outputFiles[0]!.text, "contract-files.js").dispose();
	using answer = vm.evalCode(READ);
	const read = JSON.parse(answer.toString()) as readonly Readonly<Record<string, Declared>>[];
	return new Map(files.map((file, at) => [file, read[at]!]));
}

/** The one entry point that is real in the sandbox. */
const API = "@earendil-works/pi-roam/v1";

/** Chord's own reading of contracts, which no entry of its package has: the file beside its entry (`hostModules`). */
const CHORD_CONTRACTS = "pi-roam:chord-contracts";

/** The modules a file finds inert: every host package but `/v1`, and Node's. */
const INERT_MODULES: ReadonlySet<string> = new Set(
	Object.values(KINDS)
		.flatMap(({ hostPackages }) => hostPackages as readonly string[])
		.filter((name) => name !== API),
);

/** Resolves, for the package at `root`, Chord's own reading of contracts and the inert modules. */
const hostModules = (root: string): Plugin => ({
	name: "host-modules",
	setup: ({ onResolve, onLoad, resolve }) => {
		onResolve({ filter: /^pi-roam:chord-contracts$/ }, async ({ resolveDir }) => {
			const options = { kind: "import-statement", resolveDir } as const;
			const api = await resolve(API, options);
			if (api.errors.length > 0) return { errors: api.errors };
			const chord = await resolve("@earendil-works/chord", { ...options, resolveDir: dirname(api.path) });
			if (chord.errors.length > 0) return { errors: chord.errors };
			return { path: join(dirname(chord.path), "contracts", `internal${extname(chord.path)}`) };
		});
		// The package offers it to an import alone, and an inert module is no ES module.
		onResolve({ filter: /^pi-roam:api$/ }, () => resolve(API, { kind: "import-statement", resolveDir: root }));
		onResolve({ filter: /.*/ }, ({ path }) => {
			const inert =
				INERT_MODULES.has(path) || path.startsWith("node:") || /^(?:@earendil-works\/elanor|@base-ui\/)/.test(path);
			return inert ? { path, namespace: "inert" } : undefined;
		});
		onLoad({ filter: /.*/, namespace: "inert" }, ({ path }) => ({
			contents: path === "@earendil-works/pi-roam/v1/web" ? WEB : "module.exports = inertModule({});",
			resolveDir: root,
			loader: "js",
		}));
		onLoad({ filter: /\.(?:css|svg|png|woff2?|wasm)$/ }, () => ({ contents: "export default {};", loader: "js" }));
	},
});

/** Refuses what a file of the package at `root` imports that is neither the package's nor an installed package's. */
const ownImports = (root: string): Plugin => ({
	name: "own-imports",
	setup: ({ onResolve, resolve }) => {
		const isIn = (dir: string, path: string) => path === dir || path.startsWith(dir + sep);
		onResolve({ filter: /.*/ }, async ({ path, importer, kind, resolveDir, with: attributes, pluginData }) => {
			if (pluginData === ASKED || (importer !== "<stdin>" && !isIn(root, importer))) return undefined;
			const found = await resolve(path, { kind, importer, resolveDir, with: attributes, pluginData: ASKED });
			if (found.errors.length > 0 || found.external || found.namespace !== "file") return found;
			// A link is followed: where the file really is counts.
			const file = await realpath(found.path);
			const installed = await packageFolder(path, resolveDir);
			if (isIn(root, file) || (installed !== undefined && isIn(installed, file))) return found;
			return { errors: [{ text: `${JSON.stringify(path)} leads out of the package` }] };
		});
	},
});

/** Marks a resolution `ownImports` asks for itself. */
const ASKED = Symbol("own-imports");

/** The folder, by its real path, of the installed package that `specifier` names, as Node finds it from `from`. */
async function packageFolder(specifier: string, from: string): Promise<string | undefined> {
	const [name] = /^(?:@[^/\\]+\/)?[^./\\@][^/\\]*/.exec(specifier) ?? [];
	if (name === undefined) return undefined;
	for (let at = from; ; at = dirname(at)) {
		const found = await realpath(join(at, "node_modules", name)).catch(() => undefined);
		if (found !== undefined || at === dirname(at)) return found;
	}
}

/** `/v1/web`: its makers of names, and everything else inert. */
const WEB = `
const { plugin } = require("pi-roam:api");
module.exports = inertModule({
	plugin: (name) => {
		const made = plugin(name);
		return {
			...made,
			component: (short) => ({ made: "component", name: made.id(short) }),
			sidePart: (short) => ({ part: made.id(short) }),
			pageSlot: (short) => ({ made: "slot", name: made.id(short) }),
		};
	},
	namedContext: (name) => ({ made: "context", name }),
});
`;

/**
 * Runs first: the inert value (called, read or constructed it answers itself), a module of it beside what it has
 * (`own`), and the names of a browser's and Node's that a file may read as it loads.
 */
const INERT = `
const inert = new Proxy(function () {}, {
	get: (target, key) => (key === "prototype" ? target.prototype : key === Symbol.toPrimitive ? () => "" : typeof key === "symbol" ? undefined : inert),
	has: () => true,
	apply: () => inert,
	construct: () => inert,
});
// Importers copy a module's names off its prototype: so that answers every name too, and ends the chain.
const inertModule = (own) => {
	const get = (_, key) => (key in own ? own[key] : key === "__esModule" ? true : typeof key === "symbol" ? undefined : inert);
	const named = new Proxy(Object.create(null), { get, has: () => true, getPrototypeOf: () => null });
	return new Proxy(Object.create(named), { get, has: () => true, getPrototypeOf: () => named });
};
globalThis.inertModule = inertModule;
for (const name of ["AbortController", "AbortSignal", "Blob", "Event", "EventTarget", "Intl", "TextDecoder", "URL", "URLSearchParams", "clearTimeout", "console", "crypto", "document", "navigator", "performance", "process", "queueMicrotask", "setTimeout", "structuredClone", "window"])
	globalThis[name] ??= inert;
// Chord hashes UTF-8 bytes.
globalThis.TextEncoder ??= class {
	encode(text) {
		return Uint8Array.from(unescape(encodeURIComponent(text)), (char) => char.charCodeAt(0));
	}
};
`;

/** Runs last: what each file's exports declare, as JSON (`Declared`). */
const READ = `
const { contractData, fingerprintOf, snapshotSchema } = chord;
const SCHEMA_KEYS = ["type", "anyOf", "allOf", "const", "enum", "properties", "patternProperties", "$ref"];
const attempt = (read) => { try { return { value: read() }; } catch (error) { return { why: error.message }; } };
const normal = (snapshot) => attempt(() => snapshot.normal).value ?? null;
const versionOf = (params) => (data) => {
	const fingerprint = attempt(() => data.fingerprint);
	const members = {};
	const { state, methods, events, keyed, queries } = data.members;
	for (const [name, schema] of state) members[name] = { state: normal(schema) };
	for (const [name, { args, result }] of methods) members[name] = { args: normal(args), result: normal(result) };
	for (const [name, schema] of events) members[name] = { event: normal(schema) };
	for (const [name, schema] of keyed) members[name] = { keyed: normal(schema) };
	for (const [name, { item, args }] of queries)
		members[name] = { item: normal(item), ...Object.fromEntries([...args].map(([query, schema]) => [query, normal(schema)])) };
	return {
		version: data.version,
		fingerprint: fingerprint.value,
		unread: fingerprint.why,
		params,
		members,
		ticks: Object.fromEntries(data.ticks.map(({ name, gives }) => [name, gives])),
	};
};
const declaredOf = (value) => {
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return { kind: "other" };
	if (value.made === "component" || value.made === "context") return { kind: value.made, name: value.name };
	if (value.kind === "registry" && typeof value.version === "number") return { kind: "registry", name: value.name, version: value.version };
	const held = typeof value.contract === "object" ? value.contract : value;
	const data = attempt(() => contractData(held)).value;
	if (data !== undefined) {
		const of = held === value ? "contract" : value.kind;
		return { kind: "object", name: data.name, of, versions: data.versions.map(versionOf(attempt(() => data.params.normal).value ?? null)) };
	}
	if (typeof value !== "object" || !SCHEMA_KEYS.some((key) => Object.hasOwn(value, key))) return { kind: "other" };
	const schema = attempt(() => snapshotSchema(value, "schema").normal).value;
	return schema === undefined ? { kind: "other" } : { kind: "schema", fingerprint: fingerprintOf(schema), schema };
};
JSON.stringify(declared.map((file) => Object.fromEntries(Object.entries(file).map(([name, value]) => [name, declaredOf(value)]))));
`;
