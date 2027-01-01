// Building (slice 7c §2, slice 12 §1-§4; decision "A plugin is a folder of a repository"): one facet of one plugin as
// one script, by esbuild from cold. Its own files, every other file of its root it imports by relative path (another
// plugin's, a repository's `shared/`: copies, recorded; decision "Contracts come from where the plugin's code came
// from") and npm packages are inlined: a bare import from a file resolves the Node way and is checked against the
// dependencies of that file's nearest `package.json` inside its repository, its files inside a `node_modules` at or
// above it up to its install top. Host packages, this component, the plugin's `chord.external` packages and Node
// builtins stay external, answered at evaluation by the `require` the script takes; an ES import of a host package
// whose names the app gives (`host-exports.ts`) goes through a stub re-exporting them, so an import of a name it lacks
// fails the build, naming the file and the name; another path of a host package's package (`react-dom/client` beside
// `react-dom`) is refused, never bundled as a second copy. The app's API is imported only at a listed version the kind
// provides, one version per facet, never Chord directly; an API subpath that is none of the API's own modules (a
// plugin's contract the app publishes) is a file of the API package, inlined as a copy and recorded as one. The result
// is plain data, the same value a worker or a page evaluates where it runs; a failed build is a result, never a throw.

import { createHash } from "node:crypto";
import { lstat, readFile, readlink, realpath } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type {
	BuildFailure,
	Plugin as EsbuildPlugin,
	ImportKind,
	Loader,
	Message,
	Metafile,
	OnLoadResult,
} from "esbuild";
import type { Context } from "../../context/index.ts";
import { esbuildBuild } from "../esbuild.ts";
import { MAX_LINK_HOPS } from "../files/file-targets.ts";
import { SCOPED_CSS, scopeCssModule } from "./css-modules.ts";
import { inside, type Plugin, type PluginPackage, packageAbove } from "./discover.ts";
import { PLUGINS_SPECIFIER, packageName } from "./evaluate.ts";
import type { HostExports } from "./host-exports.ts";
import { type PublishedExports, publishedExports } from "./published-exports.ts";
import { inlineSourceMap } from "./stack.ts";

/**
 * The app's API (slice 12 §1): the package plugins import it as and the versions it provides, newest first
 * (`{ name: "@acme/app", versions: ["v3", "v2"] }`). Its modules are host packages (`@acme/app/v3`,
 * `@acme/app/v3/web`). With `files`, its other subpaths are files it publishes (`@acme/app/v3/notes`, a built-in
 * plugin's contract): copies.
 */
export type AppApi = { readonly name: string; readonly versions: readonly string[]; readonly files?: ApiFiles };

/**
 * Where the files an app's API publishes come from: an import of a subpath of a listed version that is none of its
 * `modules` (`@acme/app/v3/notes`, `@acme/app/v3/web/notes`) resolves from the API package's directory through its
 * `package.json` `exports`, under `conditions`, and is inlined as a copy: recorded in `copied` and `inputs`, so an edit
 * of it rebuilds every importer, whichever root the importer lies in. The copy's own API imports follow the same rules.
 */
export type ApiFiles = {
	/** The API package's real directory (a checkout's, or the installed package's). */
	readonly dir: string;
	/**
	 * The API's own modules below a version (`server`, `worker`, `web`, `testing`): never copied; one the kind's host
	 * packages lack is refused, as without `files`.
	 */
	readonly modules: readonly string[];
	/**
	 * The `exports` conditions a published file's import resolves with (`source`: the files as written, not a compiled
	 * copy); every other import of the build resolves as without `files`.
	 */
	readonly conditions?: readonly string[];
	/**
	 * The earlier release of the app the files below `packages` were written for (`undefined`: none, the running app's
	 * files): an API import from one of them gets the release's declarations (`ApiRelease`), everything else the running
	 * app's. Asked with the packages a file belongs to, the nearest first: every `package.json` from its folder up to
	 * its repository's, or an installed dependency's own. Asked once per folder and build.
	 */
	readonly releaseOf?: (packages: readonly PackageManifest[]) => Promise<ApiRelease | undefined>;
};

/** A package a file belongs to: its folder and its parsed `package.json` (a trust boundary for who reads it). */
export type PackageManifest = { readonly dir: string; readonly manifest: unknown };

/**
 * What a package written for an earlier release of the app imports under names that mean something newer now: by subpath
 * of the API package (`./v3`, `./v3/notes`), each such name with the one the running module has the older thing under
 * (`{ Notes: "NotesV1" }`). Every other name is the running module's.
 */
export type ApiRelease = {
	/** Its name, as a build answers it (`BuiltFacet`'s `release`). */
	readonly name: string;
	readonly moved: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

/** What `buildFacet` takes besides the plugin and the kind. */
export type BuildOptions = {
	/** The host packages' specifiers (`@acme/app/v3`, `@acme/app/v3/web`, `react`, `react/jsx-runtime`): external. */
	readonly hostPackages: readonly string[];
	/** Where the script runs: Node (a server, a worker, a TUI) or a browser (a page). */
	readonly platform: "node" | "browser";
	/** The app's API: its imports checked by version and kind, Chord refused. Without one, host packages as listed. */
	readonly api?: AppApi;
	/**
	 * The discovered plugins: the repository of a plugin of the same root counts as the root's, also one linked into it
	 * from elsewhere (its files are copied as the root's own).
	 */
	readonly plugins?: readonly Plugin[];
	/** Where the app serves a browser build's assets: the URL prefix their imports evaluate to (`/` by default). */
	readonly publicPath?: string;
	/**
	 * The host packages' names as the app's hosts load them (`HostExports`, shared by the builds of a plugins component or
	 * a test process): an ES import of a name a host package lacks fails the build. Without, no host package is checked.
	 */
	readonly hostExports?: HostExports;
};

/** A file a build read, with the hash of the bytes it handed esbuild (the watcher's inputs). */
export type BuildInput = { readonly file: string; readonly hash: string };

/** A built facet: its script and what it used, or the build's errors. Plain data. */
export type BuiltFacet =
	| {
			readonly kind: "script";
			readonly plugin: string;
			readonly facet: string;
			/** The wrapped CommonJS script, minified, with an inline source map whose sources are relative to the plugin. */
			readonly source: string;
			/** A hash of `source`: the same on every machine and checkout for the same files. */
			readonly digest: string;
			/** Every source file it read (its own and copied ones; not packages), absolute paths, with their hashes. */
			readonly inputs: readonly BuildInput[];
			/** The files of its root outside the plugin inlined into it (other plugins', shared ones), absolute paths. */
			readonly copied: readonly string[];
			/** The install tops whose `node_modules` its packages were bundled from: an install there rebuilds it. */
			readonly tops: readonly string[];
			/**
			 * The links its relative imports, and its facet file, went through to their files: one pointing elsewhere
			 * rebuilds it.
			 */
			readonly links: readonly string[];
			/** A browser build's stylesheet, when it imports CSS. */
			readonly css?: { readonly name: string; readonly text: string };
			/** A browser build's assets, by content-hashed file name. */
			readonly assets: readonly { readonly name: string; readonly bytes: Uint8Array }[];
			/**
			 * The app's API the build checked against and the version the script imports (when it imports one):
			 * evaluation refuses other versions and Chord to a computed `require` as the build did to imports.
			 */
			readonly api?: { readonly name: string; readonly version: string | undefined };
			/** The earlier release whose declarations the plugin's own files got (`ApiFiles.releaseOf`). */
			readonly release?: string;
	  }
	| { readonly kind: "failed"; readonly plugin: string; readonly facet: string; readonly errors: readonly string[] };

/**
 * The repositories of the plugins of `own`'s root lying outside the root's real path (linked into it), as `options`'
 * discovered plugins name them: their files are copied as the root's own.
 */
export function linkedRepositories(own: Plugin, options: BuildOptions): string[] {
	const linked = (options.plugins ?? []).filter(
		({ root, repo, layout }) => root === own.root && layout === "directory" && !inside(root, repo),
	);
	return [...new Set(linked.map(({ repo }) => repo))];
}

/** What a free `__dirname` and `__filename` become in a build: names no script has, found again by `freeGlobals`. */
const GLOBAL_MARKERS = { __dirname: "__chord_plugin_dirname", __filename: "__chord_plugin_filename" };

/**
 * Builds `plugin`'s facet of `kind` (one esbuild build from cold): a script wrapped as `(function (require, module,
 * exports) { … })`, or the errors that refuse it (an import the rules do not admit, a syntax error, `import.meta`,
 * `__dirname`, `__filename`, a literal dynamic `import("x")`, a top-level `await`), each naming its file and line. A
 * computed `import(x)` becomes a call of the script's `require`.
 */
export async function buildFacet(
	plugin: Plugin,
	kind: string,
	options: BuildOptions,
	context: Context,
): Promise<BuiltFacet> {
	const failed = (errors: readonly string[]): BuiltFacet => ({
		kind: "failed",
		plugin: plugin.name,
		facet: kind,
		errors,
	});
	const named = plugin.facets[kind];
	if (named === undefined) return failed([`plugin "${plugin.name}" has no ${kind} facet`]);
	context.abortSignal?.throwIfAborted();
	// A facet file may be a link: its real file must be the plugin's. One gone since its discovery
	// (a root's kept listing, D207, or a removal racing the build) fails the build: the plugin keeps its loaded facet.
	let entry: string;
	try {
		entry = await realpath(named);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
		return failed([`${named}: the facet file is gone`]);
	}
	// esbuild resolves the plugin's imports itself and the rules check them from its metafile afterwards; a build they
	// cannot vouch for that way (a rule broken, a link on an import's way, esbuild's own failure) is made again with
	// every import checked as esbuild resolves it, and that build's result and errors are the build's.
	return (
		(await buildOnce(plugin, kind, named, entry, options, "after", context)) ??
		// Checked during, a build always answers (its facet or its errors).
		(await buildOnce(plugin, kind, named, entry, options, "during", context))!
	);
}

/**
 * When a build checks its imports: `during`, each as esbuild resolves it (the plugin asks esbuild to resolve it, a
 * round trip per import); `after`, from the build's metafile once esbuild resolved them itself.
 */
type Checks = "during" | "after";

/**
 * One build of `plugin`'s facet of `kind` (`named`, its real file `entry`), its imports checked as `checks` says: the
 * facet or its errors; `undefined` when checked `after` and the build cannot be vouched for that way.
 */
async function buildOnce(
	plugin: Plugin,
	kind: string,
	named: string,
	entry: string,
	options: BuildOptions,
	checks: Checks,
	context: Context,
): Promise<BuiltFacet | undefined> {
	context.abortSignal?.throwIfAborted();
	const failed = (errors: readonly string[]): BuiltFacet | undefined =>
		checks === "after" ? undefined : { kind: "failed", plugin: plugin.name, facet: kind, errors };
	const rules = new ImportRules(plugin, kind, entry, options, checks);
	const wrongEntry = rules.checkEntry(named, entry);
	if (wrongEntry !== undefined) return failed([wrongEntry]);
	if (named !== entry) await rules.noteEntryLinks(named);
	const browser = options.platform === "browser";
	let result: Awaited<ReturnType<typeof esbuildBuild>>;
	try {
		result = await esbuildBuild({
			entryPoints: [entry],
			absWorkingDir: plugin.dir,
			// Nothing is written: the directory only makes the source map's paths relative to the plugin.
			outdir: plugin.dir,
			entryNames: "[name]-[hash]",
			assetNames: "[name]-[hash]",
			publicPath: options.publicPath ?? "/",
			write: false,
			bundle: true,
			format: "cjs",
			platform: options.platform,
			target: browser ? "es2022" : "node22",
			minify: true,
			legalComments: "none",
			sourcemap: "inline",
			// Positions only: a stack is mapped to files and lines, never shown their text.
			sourcesContent: false,
			// Ignore any tsconfig.json: TypeScript is stripped, JSX compiled with the automatic React runtime.
			tsconfigRaw: "{}",
			jsx: "automatic",
			banner: { js: "(function (require, module, exports) {" },
			footer: { js: "})" },
			// `import.meta` is refused here; a free `__dirname` or `__filename` becomes a marker found in the output below
			// (esbuild reports no `import.meta` it substituted itself).
			define: GLOBAL_MARKERS,
			logOverride: { "empty-import-meta": "error" },
			// A computed `import(x)` (a literal one is refused below) goes through the facet's `require`, which names the
			// facet when it does not answer; `vm.Script` has no loader for a real one.
			supported: { "dynamic-import": false },
			logLevel: "silent",
			// esbuild answers the path its resolution selected, links and all (`chosen.ts` linking to `first.js`). Checked
			// during the build, the import rules record the links on it and hand esbuild every file by its real path, as it
			// would resolve them; checked after, a selected path that is not its real path makes the build again.
			preserveSymlinks: true,
			metafile: checks === "after",
			plugins: [rules.plugin],
		});
	} catch (error) {
		return failed(
			((error as BuildFailure).errors ?? [{ text: String(error) }]).map((each) => describe(plugin, each)),
		);
	}
	if (checks === "after" && !(await rules.checkAfter(result.metafile!))) return undefined;
	// Never written: esbuild hands the outputs back.
	const files = result.outputFiles!;
	const script = files.find((file) => file.path.endsWith(".js"))!;
	const css = files.find((file) => file.path.endsWith(".css"));
	const source = script.text;
	const globals = freeGlobals(source);
	if (globals.length > 0) return failed(globals);
	const mixed = rules.mixedVersions();
	if (mixed !== undefined) return failed([mixed]);
	const packaged = rules.packageErrors();
	if (packaged.length > 0) return failed(packaged);
	const api = options.api === undefined ? undefined : { name: options.api.name, version: rules.version() };
	return {
		kind: "script",
		plugin: plugin.name,
		facet: kind,
		source,
		digest: createHash("sha256").update(source).digest("hex"),
		inputs: rules.inputs(),
		copied: rules.copied(),
		tops: rules.tops(),
		links: rules.links(),
		...(css === undefined ? {} : { css: { name: basename(css.path), text: css.text } }),
		assets: files
			.filter((file) => file !== script && file !== css)
			.map((file) => ({ name: relative(plugin.dir, file.path), bytes: file.contents })),
		...(api === undefined ? {} : { api }),
		...(rules.release() === undefined ? {} : { release: rules.release() }),
	};
}

/** The stub of host package `specifier`: a module re-exporting each of its `names` from the package. */
function stubSource(specifier: string, names: ReadonlySet<string>): string {
	const list = [...names].map((name) => JSON.stringify(name)).join(", ");
	return `export { ${list} } from ${JSON.stringify(specifier)};`;
}

/**
 * The module of an API specifier for a package written for an earlier release: the names that moved since, from what the
 * running module has under the older one, and every other name (an explicit export hides the one behind `export *`). One
 * whose older one a host lacks is left out, so that its import fails the build: a checkout pulled and not restarted.
 */
function releasedSource({ moved, host }: Released): string {
	const older = Object.entries(moved)
		.filter(([, now]) => host === undefined || host.has(now))
		.map(([name, now]) => `${JSON.stringify(now)} as ${JSON.stringify(name)}`);
	const others = [...(host ?? [])].filter((name) => !Object.hasOwn(moved, name)).map((name) => JSON.stringify(name));
	const rest = host === undefined ? 'export * from "running:";' : "";
	return `export { ${[...older, ...others].join(", ")} } from "running:";${rest}`;
}

/** `text` parsed as JSON; `undefined` when it is none. */
function parsed(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** Where a build error points for what a plugin script cannot have. */
const PLUGIN_FILE_HINT = `a file of the plugin is read through pluginFile(path) from "${PLUGINS_SPECIFIER}"`;

/** The error of a script using `import.meta`, `__dirname` or `__filename`. */
const NO_MODULE_IDENTITY = `import.meta.url, __dirname and __filename are not available in a plugin script (${PLUGIN_FILE_HINT})`;

/**
 * The errors for every free `__dirname` and `__filename` in the built `source` (their markers), each at its file, line
 * and column through the script's source map.
 */
function freeGlobals(source: string): string[] {
	// Most scripts have none: no map parsed for them.
	if (!source.includes("__chord_plugin_")) return [];
	const map = inlineSourceMap(source);
	if (map === undefined) return [];
	const errors: string[] = [];
	for (const [line, text] of source.split("\n").entries()) {
		for (const match of text.matchAll(/__chord_plugin_(?:dirname|filename)/g)) {
			const entry = map.findEntry(line, match.index);
			// Node's `findEntry()` answers `{}` where no mapping covers the position.
			if (!("originalSource" in entry)) continue;
			errors.push(
				`${entry.originalSource}:${entry.originalLine + 1}:${entry.originalColumn + 1}: ${NO_MODULE_IDENTITY}`,
			);
		}
	}
	return errors;
}

/**
 * Where a resolved file lies (a real path), from the plugin being built: its own source, another file of its root (a
 * copy: another plugin's, a shared one), a package of a `node_modules` a dependency check admitted, or neither.
 */
type Place =
	| { readonly kind: "own" }
	| { readonly kind: "copied" }
	| { readonly kind: "package" }
	| { readonly kind: "outside" };

/**
 * What an import resolves to before the rules check the file: external, refused, a package, a source file, or a file
 * the app's API publishes (resolved from the API package's directory).
 */
type Resolution =
	| { readonly kind: "external" }
	/** A file the API publishes, its subpath of the API package (`./v3/notes`), copied from `files`. */
	| { readonly kind: "api-file"; readonly subpath: string; readonly files: ApiFiles }
	| { readonly kind: "package"; readonly within: Admitted }
	| { readonly kind: "dependency"; readonly of: string }
	| { readonly kind: "path"; readonly path: string; readonly asset: boolean }
	| { readonly kind: "error"; readonly text: string };

/**
 * An import esbuild resolves itself in a build checked after (`Checks`): where it was written (its importer's real
 * path), what it says, its kind, and what the rules made of it before esbuild resolved it.
 */
type AfterImport = {
	readonly importer: string;
	readonly specifier: string;
	readonly kind: ImportKind;
	readonly resolved: Extract<Resolution, { readonly kind: "package" | "dependency" | "path" }>;
};

/**
 * A `package.json` a bare import is checked against: its file, the packages in its `dependencies`, and the
 * `node_modules` directories its packages resolve in (its own directory's up to its install top's).
 */
type Owner = {
	readonly file: string;
	readonly dependencies: readonly string[];
	readonly within: Admitted;
};

/**
 * Where the packages of one `package.json` may lie: the `node_modules` directories from its own directory's up to its
 * install top's, and that top.
 */
type Admitted = { readonly modules: readonly string[]; readonly top: string };

/** The `package.json` owning a file: none inside its repository, an invalid one (why), or it. */
type OwnerRead =
	| { readonly kind: "none" }
	| { readonly kind: "invalid"; readonly error: string }
	| { readonly kind: "owner"; readonly owner: Owner };

/** What only a browser build imports: stylesheets and wasm assets. */
const BROWSER_ONLY = new Set([".css", ".wasm"]);

/** Marks esbuild's resolution the rules ask for themselves, so they do not judge it again. */
const RESOLVING = Symbol("chord.plugins.resolving");

/** How the source files a build reads are loaded, by extension (packages load as esbuild decides). */
const LOADERS: Readonly<Record<string, Loader>> = {
	".ts": "ts",
	".mts": "ts",
	".cts": "ts",
	".tsx": "tsx",
	".js": "js",
	".mjs": "js",
	".cjs": "js",
	".jsx": "jsx",
	".json": "json",
	".css": "css",
	".wasm": "file",
};

/**
 * The namespace of a host package's stub: the module re-exporting the package's names (its load), its own import of the
 * package external.
 */
const HOST_STUB = "chord-host";

/**
 * The namespace of an API module as a package written for an earlier release gets it: the release's declarations, and
 * everything else from the running app.
 */
const RELEASED = "chord-release";

/** What the resolution of such a module carries to its load. */
type Released = {
	readonly specifier: string;
	readonly subpath: string;
	readonly moved: Readonly<Record<string, string>>;
	/** A host module's names; `undefined`: esbuild reads them (a published file), or nobody knows them. */
	readonly host: ReadonlySet<string> | undefined;
};

/** What an asset import's resolution carries to its load (the `file` loader whatever its extension). */
const ASSET = Symbol("chord.plugins.asset");

/** Chord's package: never imported by plugins of an app with an API (only its `/plugins` for `pluginFile`). */
const CHORD_PACKAGE = "@earendil-works/chord";

/**
 * The import rules of one build (§2's table, slice 12 §1-§4) as an esbuild plugin, and what the build read: every
 * source file hashed as it is handed to esbuild (the exact bytes built, not a later read racing a save), the copied
 * files, the `package.json` files bare imports were checked against and the API versions imported.
 */
class ImportRules {
	readonly plugin: EsbuildPlugin;
	readonly #own: Plugin;
	readonly #kind: string;
	/** The facet file's real path. */
	readonly #entry: string;
	readonly #options: BuildOptions;
	readonly #hostPackages: ReadonlySet<string>;
	/** The packages the host packages are paths of, each with the paths the kind shares (`react-dom`: `react-dom`). */
	readonly #hostPaths = new Map<string, string[]>();
	readonly #inputs = new Map<string, string>();
	readonly #copied = new Set<string>();
	/**
	 * The scoped stylesheet of every CSS module read, by its file's path relative to the plugin (the name its import and
	 * the stylesheet's source map give it: no absolute path in the output, so the same files build the same anywhere).
	 */
	readonly #scoped = new Map<string, string>();
	/** The API versions imported, each with its first importer. */
	readonly #versions = new Map<string, string>();
	/** The API package's published files by subpath (`ApiFiles`), its `package.json` read once per build. */
	#published: Promise<PublishedExports> | undefined;
	/** The `package.json` owning each directory's files, read once per build. */
	readonly #owners = new Map<string, Promise<OwnerRead>>();
	/**
	 * Every package file resolved, with each `package.json` whose import of it (direct, or through other packages) was
	 * checked: each must admit the file, and the packages it imports in turn (`packageErrors`).
	 */
	readonly #admitted = new Map<string, Set<Admitted>>();
	/** Each package file's imports of other package files, with the specifier (`packageErrors` checks them). */
	readonly #dependencies = new Map<string, Map<string, string>>();
	/** The links relative imports went through on the way to their files (each one's path, not its target's). */
	readonly #links = new Set<string>();
	/** The real path of each file a resolution selected, by the path selected. */
	readonly #reals = new Map<string, Promise<string>>();
	/** One `Owner` per `package.json` (by its directory): one admission, checked once, however many files it owns. */
	readonly #ownersByPackage = new Map<string, Owner>();
	/** The repositories of the plugins of its root lying outside the root's real path (linked into it). */
	readonly #linked: readonly string[];
	/** The release each folder's package was written for, read once per build. */
	readonly #releases = new Map<string, Promise<ApiRelease | undefined>>();
	/** The release the plugin's own files got declarations of. */
	#release: string | undefined;
	/** When the build checks its imports. */
	readonly #checks: Checks;
	/** Checked after: the imports esbuild resolves itself, in the order they were resolved. */
	readonly #after: AfterImport[] = [];

	constructor(own: Plugin, kind: string, entry: string, options: BuildOptions, checks: Checks) {
		this.#own = own;
		this.#kind = kind;
		this.#entry = entry;
		this.#options = options;
		this.#checks = checks;
		this.#hostPackages = new Set(options.hostPackages);
		for (const specifier of options.hostPackages) {
			const name = packageName(specifier);
			this.#hostPaths.set(name, [...(this.#hostPaths.get(name) ?? []), specifier]);
		}
		this.#linked = linkedRepositories(own, options);
		this.plugin = {
			name: "chord-plugin-imports",
			setup: (builder) => {
				builder.onResolve({ filter: /.*/ }, async (args) => {
					if (args.path.startsWith(`${SCOPED_CSS}:`)) {
						return { path: args.path.slice(SCOPED_CSS.length + 1), namespace: SCOPED_CSS };
					}
					// The plugin's files are resolved here, the entry too: esbuild then gives them no Node module type
					// (`"type": "module"`), whose interop would read a whole host package for a default import instead
					// of honouring the `__esModule` an ESM namespace is wrapped with (§3).
					if (args.kind === "entry-point") return { path: this.#entry };
					if (args.pluginData === RESOLVING) return undefined;
					// A stub's import of its host package: the package itself, external.
					if (args.namespace === HOST_STUB) return { path: args.path, external: true };
					// A released module's own import: the running module.
					if (args.namespace === RELEASED) return this.#releasedImport(args.pluginData);
					// A scoped stylesheet is named relative to the plugin (its map's name): its imports resolve from its
					// file, by its absolute path.
					const importer = args.namespace === SCOPED_CSS ? resolve(this.#own.dir, args.importer) : args.importer;
					const resolved = await this.#resolve(args.path, importer, args.kind);
					if (resolved.kind === "error") return { errors: [{ text: resolved.text }] };
					const released = await this.#released(args.path, importer, args.kind, resolved);
					if (released !== undefined) return released;
					if (resolved.kind === "external") return this.#external(args.path, args.kind);
					if (resolved.kind === "api-file") return this.#publishedFile(args.path, resolved);
					// Checked after: esbuild resolves it itself (no round trip back here), its result is checked from the
					// metafile (`checkAfter`). An asset, or an import from a module of no file, is resolved here as when
					// checked during.
					if (
						this.#checks === "after" &&
						args.namespace === "file" &&
						(resolved.kind !== "path" || !resolved.asset)
					) {
						this.#after.push({ importer, specifier: args.path, kind: args.kind, resolved });
						return undefined;
					}
					const found = await builder.resolve(resolved.kind === "path" ? resolved.path : args.path, {
						kind: args.kind,
						importer,
						resolveDir: args.resolveDir,
						pluginData: RESOLVING,
					});
					if (found.errors.length > 0) return { errors: found.errors };
					// A module a package's `browser` field disables: as esbuild resolved it.
					if (found.namespace !== "file") return found;
					// `found.path` is the path the resolution selected (links kept, `preserveSymlinks`): every check and
					// esbuild itself take the real file, so modules are what they were without the option.
					const path = await this.#real(found.path);
					// A package's `sideEffects` name its files as they are spelled there: what `found` says belongs to the
					// selected spelling, so a package file reached through a link is looked up again by its real path.
					const effects =
						resolved.kind === "path" || path === found.path
							? found
							: await builder.resolve(path, {
									kind: args.kind,
									resolveDir: args.resolveDir,
									pluginData: RESOLVING,
								});
					if (effects.errors.length > 0) return { errors: effects.errors };
					if (resolved.kind === "package") {
						// Checked against the importing file's own package.json, never another importer's.
						if (!resolved.within.modules.some((modules) => inside(modules, path))) {
							return { errors: [{ text: outsideModules(args.path, this.#shown(path)) }] };
						}
						this.#admit(path, [resolved.within]);
						return { path, sideEffects: effects.sideEffects, suffix: found.suffix };
					}
					if (resolved.kind === "dependency") {
						// A package's import: checked against every package.json admitting the package once the build ends
						// (one esbuild resolves each file once, whichever importer reached it first).
						const imports = this.#dependencies.get(resolved.of) ?? new Map<string, string>();
						imports.set(path, args.path);
						this.#dependencies.set(resolved.of, imports);
						this.#admit(path, this.#admitted.get(resolved.of) ?? []);
						return { path, sideEffects: effects.sideEffects, suffix: found.suffix };
					}
					if (options.platform === "node" && BROWSER_ONLY.has(extname(path))) {
						return { errors: [{ text: `"${args.path}": stylesheets and assets are for browser builds` }] };
					}
					const checked = this.#checkFile(path, args.path);
					if (checked !== undefined) return { errors: [{ text: checked }] };
					// Where the resolution led depends on each link on its way: the watcher rebuilds the reader when one points
					// elsewhere, whatever the bytes at the end.
					if (found.path !== path) await this.#noteWay(found.path, args.resolveDir);
					return { path, pluginData: resolved.asset ? ASSET : undefined };
				});
				builder.onLoad({ filter: /.*/ }, async (args) => {
					if (args.namespace === HOST_STUB)
						return { contents: stubSource(args.path, args.pluginData), loader: "js" };
					if (args.namespace === RELEASED)
						return { contents: releasedSource(args.pluginData), loader: "js", pluginData: args.pluginData };
					if (args.namespace === SCOPED_CSS) {
						// Its `url()` and `@import` resolve relative to the module file.
						const resolveDir = dirname(resolve(this.#own.dir, args.path));
						return { contents: this.#scoped.get(args.path) ?? "", loader: "css", resolveDir };
					}
					if (args.namespace !== "file") return undefined;
					// A package's file loads as esbuild decides; checked after, nothing is admitted yet during the build, and
					// a package's file is neither the plugin's nor its root's (one that is no package's fails `checkAfter`).
					const place = this.#place(args.path).kind;
					if (place === "package" || place === "outside") return undefined;
					const asset = args.pluginData === ASSET;
					// A source file of an extension `LOADERS` doesn't name (`.txt`) takes esbuild's own loader for it, read
					// here all the same: every file the build reads is an input (handed to esbuild unread, an edit of it
					// went unseen by the sweep when its event was lost).
					const loader = asset ? "file" : (LOADERS[extname(args.path)] ?? "default");
					const contents = await readFile(args.path);
					this.#inputs.set(args.path, createHash("sha256").update(contents).digest("hex"));
					if (!asset && args.path.endsWith(".module.css")) return this.#cssModule(args.path, contents);
					return { contents, loader, resolveDir: dirname(args.path) };
				});
			},
		};
	}

	/**
	 * An external import of `specifier` (esbuild's import `kind`): an ES import of a host package whose names the app's
	 * `hostExports` knows resolves to its stub, which esbuild checks every named import against; anything else (a
	 * `require`, which must answer the host's own module, a package no names are known of) stays external as it is.
	 */
	async #external(specifier: string, kind: ImportKind) {
		const { hostExports, platform } = this.#options;
		const names =
			kind === "import-statement" && hostExports !== undefined && this.#hostPackages.has(specifier)
				? await hostExports.names(specifier, platform)
				: undefined;
		if (names === undefined) return { path: specifier, external: true };
		return { path: specifier, namespace: HOST_STUB, pluginData: names };
	}

	/**
	 * An import of `specifier` of the app's API (`resolved`) from `importer`, a file of a package written for an earlier
	 * release: the module of both (`releasedSource`). `undefined` for every other import, those of the API's own files
	 * among them.
	 */
	async #released(specifier: string, importer: string, kind: ImportKind, resolved: Resolution) {
		const files = this.#options.api?.files;
		if (files?.releaseOf === undefined || (kind !== "import-statement" && kind !== "require-call")) return undefined;
		if (resolved.kind !== "external" && resolved.kind !== "api-file") return undefined;
		const name = this.#options.api!.name;
		if (!specifier.startsWith(`${name}/`)) return undefined;
		const own = inside(this.#own.dir, importer);
		if (!own && inside(files.dir, importer)) return undefined;
		const release = await this.#releaseFor(dirname(importer));
		if (release === undefined) return undefined;
		if (own && !importer.includes(`${sep}node_modules${sep}`)) this.#release = release.name;
		const subpath = `.${specifier.slice(name.length)}`;
		const moved = release.moved[subpath];
		if (moved === undefined) return undefined;
		const { hostExports, platform } = this.#options;
		const host = resolved.kind === "external" ? await hostExports?.names(specifier, platform) : undefined;
		const pluginData: Released = { specifier, subpath, moved, host };
		return { path: `${specifier}@${release.name}`, namespace: RELEASED, pluginData, sideEffects: false };
	}

	/** A released module's import of the running one. */
	async #releasedImport({ specifier, subpath }: Released) {
		if (this.#hostPackages.has(specifier)) return { path: specifier, external: true, sideEffects: false };
		const found = await this.#publishedFile(specifier, {
			kind: "api-file",
			subpath,
			files: this.#options.api!.files!,
		});
		return { ...found, sideEffects: false };
	}

	/**
	 * The release the files in `dir` were written for (`ApiFiles.releaseOf`): an installed package's by its own
	 * `package.json` alone, as where it is a plugin itself (a contract the two share stays one); every other file's by
	 * those of its repository, then by the plugin's (a folder several plugins share may have one of its own, or none).
	 */
	#releaseFor(dir: string): Promise<ApiRelease | undefined> {
		let release = this.#releases.get(dir);
		if (release === undefined) {
			release = (async () => {
				const packages = await this.#packagesOf(dir);
				const installed = `${dir}${sep}`.includes(`${sep}node_modules${sep}`);
				const own = installed || inside(this.#own.dir, dir) ? [] : await this.#packagesOf(this.#own.dir);
				return this.#options.api!.files!.releaseOf!([...packages, ...own]);
			})();
			this.#releases.set(dir, release);
		}
		return release;
	}

	/** The packages of the files in `dir`, the nearest first: up to their repository, or an installed package's own. */
	async #packagesOf(dir: string): Promise<readonly PackageManifest[]> {
		const packages: PackageManifest[] = [];
		const repository = this.#repositoryOf(dir) ?? this.#own.repo;
		for (let at = dir; ; at = dirname(at)) {
			const text = await readFile(join(at, "package.json"), "utf8").catch(() => undefined);
			if (text !== undefined) packages.push({ dir: at, manifest: parsed(text) });
			const above = dirname(at);
			// An installed package's folder: in `node_modules`, or in a scope's folder there (`node_modules/@acme`).
			const holder = basename(above).startsWith("@") ? dirname(above) : above;
			const installed = basename(holder) === "node_modules" && !basename(at).startsWith("@");
			if (at === repository || above === at || installed) return packages;
		}
	}

	/** The release the plugin's own files got declarations of, if any. */
	release(): string | undefined {
		return this.#release;
	}

	/**
	 * The CSS module `file` with `contents` as the facet imports it: a module whose default export is the class mapping,
	 * importing the scoped stylesheet (`scopeCssModule`), which the build collects with the facet's other CSS.
	 */
	async #cssModule(file: string, contents: Uint8Array): Promise<OnLoadResult> {
		const scoped = await scopeCssModule(this.#own.name, this.#own.dir, file, new TextDecoder().decode(contents));
		const name = relative(this.#own.dir, file);
		this.#scoped.set(name, scoped.css);
		const module = `import ${JSON.stringify(`${SCOPED_CSS}:${name}`)};export default ${JSON.stringify(scoped.classes)};`;
		return { contents: module, loader: "js", resolveDir: dirname(file) };
	}

	/** Every source file read, sorted by path. */
	inputs(): BuildInput[] {
		return [...this.#inputs].map(([file, hash]) => ({ file, hash })).sort((a, b) => (a.file < b.file ? -1 : 1));
	}

	/** The links relative imports went through, sorted. */
	links(): string[] {
		return [...this.#links].sort();
	}

	/**
	 * The install tops whose `node_modules` a package file was bundled from, sorted: every `package.json` that admitted
	 * one counts (two importers of one package file from different tops name both).
	 */
	tops(): string[] {
		const tops = new Set<string>();
		for (const admitted of this.#admitted.values()) for (const { top } of admitted) tops.add(top);
		return [...tops].sort();
	}

	/**
	 * Why the build's package imports are refused once every importer is known: a package file imported by another
	 * package must lie in the `node_modules` of every `package.json` admitting its importer (admissions carried along
	 * the imports until nothing changes), not only the one esbuild met first.
	 */
	packageErrors(): string[] {
		for (let changed = true; changed; ) {
			changed = false;
			for (const [from, imports] of this.#dependencies) {
				for (const to of imports.keys()) changed = this.#admit(to, this.#admitted.get(from) ?? []) || changed;
			}
		}
		const errors = new Set<string>();
		for (const [from, imports] of this.#dependencies) {
			for (const [to, specifier] of imports) {
				for (const { modules } of this.#admitted.get(from) ?? []) {
					if (!modules.some((each) => inside(each, to))) errors.add(outsideModules(specifier, this.#shown(to)));
				}
			}
		}
		return [...errors];
	}

	/**
	 * Checks the imports esbuild resolved itself in a build checked after, from the build's `metafile`, as a build
	 * checked during checks each once esbuild resolved it (in the order they were resolved: a package file's admissions
	 * before its imports'): whether every one passes and no import's way went through a link (its selected path is its
	 * real path: esbuild built the file by the path a build checked during hands it). When one does not, the build is
	 * made again checked during, whose errors name each import where it is written and which records the links.
	 */
	async checkAfter(metafile: Metafile): Promise<boolean> {
		const dir = this.#own.dir;
		for (const each of this.#after) {
			const input = metafile.inputs[relative(dir, each.importer).split(sep).join("/")];
			const found = input?.imports.find(
				({ kind, original, path }) => kind === each.kind && (original ?? path) === each.specifier,
			);
			// A module of no file (a package's `browser` field disabling one): its checks are a build checked during's.
			if (found === undefined || found.external === true || found.path.startsWith("(")) return false;
			const path = resolve(dir, found.path);
			if ((await this.#real(path).catch(() => undefined)) !== path) return false;
			if (!this.#passes(each, path)) return false;
		}
		return true;
	}

	/** Whether `each`, resolved by esbuild to the real file `path`, passes the rules (see `checkAfter`). */
	#passes({ resolved, specifier }: AfterImport, path: string): boolean {
		if (resolved.kind === "package") {
			if (!resolved.within.modules.some((modules) => inside(modules, path))) return false;
			this.#admit(path, [resolved.within]);
			return true;
		}
		if (resolved.kind === "dependency") {
			const imports = this.#dependencies.get(resolved.of) ?? new Map<string, string>();
			imports.set(path, specifier);
			this.#dependencies.set(resolved.of, imports);
			this.#admit(path, this.#admitted.get(resolved.of) ?? []);
			return true;
		}
		if (this.#options.platform === "node" && BROWSER_ONLY.has(extname(path))) return false;
		return this.#checkFile(path, specifier) === undefined;
	}

	/**
	 * Whether `importer` is a package's file: one a dependency check admitted; checked after, when nothing is admitted
	 * during the build, one neither the plugin's nor its root's (one that is no package's fails `checkAfter`).
	 */
	#fromPackage(importer: string): boolean {
		return this.#checks === "during" ? this.#admitted.has(importer) : this.#place(importer).kind === "outside";
	}

	/** Adds `admitted` to the package file `file`'s admissions; whether any was new. */
	#admit(file: string, admitted: Iterable<Admitted>): boolean {
		let known = this.#admitted.get(file);
		if (known === undefined) {
			known = new Set();
			this.#admitted.set(file, known);
		}
		const size = known.size;
		for (const each of admitted) known.add(each);
		return known.size !== size;
	}

	/**
	 * The real path of `path`, a file a resolution selected (each looked up once per build: imports reach the same files
	 * again and again).
	 */
	#real(path: string): Promise<string> {
		let real = this.#reals.get(path);
		if (real === undefined) {
			real = realpath(path);
			this.#reals.set(path, real);
		}
		return real;
	}

	/**
	 * Records the links on the way from the plugin's folder to its facet file `named` (the facet file itself, a linked
	 * `src/`, and every link those lead through): which file builds depends on each, as on an import's.
	 */
	async noteEntryLinks(named: string): Promise<void> {
		await this.#noteWay(named, this.#own.dir);
	}

	/**
	 * Records every link a read of `path` goes through, as the system follows them: the link nearest the root on its way
	 * down from `real` (a real directory: `path`'s, or one of its ancestors'), then each link on the way its target leads
	 * to, nearest the root first, a directory's too, until the path is a real file (at most `MAX_LINK_HOPS` links: a
	 * loop).
	 */
	async #noteWay(path: string, real: string): Promise<void> {
		let at = path;
		let stop = real;
		for (let hop = 0; hop < MAX_LINK_HOPS; hop++) {
			let link: string | undefined;
			// Up to `stop` or a folder above it, which are real.
			for (let each = at; each !== stop && !inside(each, stop) && each !== dirname(each); each = dirname(each))
				if ((await lstat(each).catch(() => undefined))?.isSymbolicLink() === true) link = each;
			if (link === undefined) return;
			this.#links.add(link);
			const target = await readlink(link).catch(() => undefined);
			if (target === undefined) return;
			at = join(resolve(dirname(link), target), relative(link, at));
			// The link's folder is real (no link above it was nearer the root), so is each folder above it: where its
			// target leads is looked at from the deepest of them it lies in.
			stop = dirname(link);
			while (stop !== at && !inside(stop, at) && stop !== dirname(stop)) stop = dirname(stop);
		}
	}

	/** The files of the root outside the plugin inlined, sorted. */
	copied(): string[] {
		return [...this.#copied].sort();
	}

	/** The API version the script imports, if it imports one (one version: `mixedVersions` refuses two). */
	version(): string | undefined {
		return [...this.#versions.keys()][0];
	}

	/**
	 * Why the facet file `named` (its real path `entry`) may not be built: a link out of the plugin (a single-file
	 * plugin's out of its root's top); `undefined` when it may.
	 */
	checkEntry(named: string, entry: string): string | undefined {
		const own = this.#own.layout === "file" ? dirname(entry) === this.#own.dir : inside(this.#own.dir, entry);
		return own ? undefined : `${basename(named)}: the facet file links out of its plugin (${entry})`;
	}

	/** The error of a facet importing two API versions (both named with an importer), or `undefined`. */
	mixedVersions(): string | undefined {
		if (this.#versions.size < 2) return undefined;
		const name = this.#options.api!.name;
		const seen = [...this.#versions]
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([version, importer]) => `${name}/${version} (${this.#shown(importer)})`);
		return `one facet imports one version of ${name}: this one imports ${seen.join(" and ")}`;
	}

	/**
	 * What an import of `specifier` from `importer` becomes: external, refused, a package esbuild resolves (one of the
	 * importer's `package.json` dependencies, or anything a package imports) or a path esbuild resolves and the rules
	 * check.
	 */
	async #resolve(specifier: string, importer: string, kind: string): Promise<Resolution> {
		const browser = this.#options.platform === "browser";
		if (kind === "dynamic-import") {
			return {
				kind: "error",
				text: `import("${specifier}"): a plugin script has no dynamic import (${PLUGIN_FILE_HINT})`,
			};
		}
		if (specifier === PLUGINS_SPECIFIER) return { kind: "external" };
		const api = this.#apiImport(specifier, importer);
		if (api !== undefined) return api;
		if (this.#hostPackages.has(specifier)) return { kind: "external" };
		const shared = this.#hostPaths.get(packageName(specifier));
		if (shared !== undefined) {
			// Bundled, another path of a host package would be a second copy beside the host's (its own React
			// contexts, module state): refused, whoever lists the package as a dependency.
			return {
				kind: "error",
				text: `"${specifier}": not a host package; the app shares ${shared.join(", ")} (another path can be shared on request)`,
			};
		}
		// A copied API file's own imports are the API's: a single-file plugin's only own file is its entry.
		if (this.#own.layout === "file" && importer === this.#entry) {
			const directory = `${this.#own.name}/`;
			return {
				kind: "error",
				text: `"${specifier}": a single-file plugin imports only host packages (the app's API); make it a directory "${directory}"`,
			};
		}
		if (isBuiltin(specifier)) {
			if (!browser) return { kind: "external" };
			return { kind: "error", text: `"${specifier}": a Node builtin in a browser build` };
		}
		if (specifier.endsWith("?url")) {
			if (browser) return { kind: "path", path: specifier.slice(0, -"?url".length), asset: true };
			return { kind: "error", text: `"${specifier}": assets by URL are for browser builds (${PLUGIN_FILE_HINT})` };
		}
		if (this.#fromPackage(importer)) return { kind: "dependency", of: importer };
		// A stylesheet's `url()` names an asset of the plugin (served under `publicPath`).
		const asset = kind === "url-token" && browser;
		if (specifier.startsWith(".") || isAbsolute(specifier)) return { kind: "path", path: specifier, asset };
		const name = packageName(specifier);
		if (this.#own.package?.external.includes(name) === true) {
			if (!browser) return { kind: "external" };
			return { kind: "error", text: `"${specifier}": chord.external packages are for Node builds` };
		}
		const read = await this.#ownerOf(importer);
		if (read.kind === "invalid") return { kind: "error", text: `"${specifier}": ${read.error}` };
		if (read.kind === "owner" && read.owner.dependencies.includes(name))
			return { kind: "package", within: read.owner.within };
		const where =
			read.kind === "none" ? `no package.json above ${this.#shown(importer)}` : this.#shown(read.owner.file);
		return { kind: "error", text: `"${specifier}": neither a host package nor in the dependencies of ${where}` };
	}

	/**
	 * An import of the app's API or of Chord when the app has an API (slice 12 §1): a listed version the kind provides
	 * is external (its version recorded); a file the API publishes (`ApiFiles`) is a copy (its version recorded too); an
	 * unlisted version, a module the kind lacks and Chord itself are refused. `undefined` for any other specifier.
	 */
	#apiImport(specifier: string, importer: string): Resolution | undefined {
		const api = this.#options.api;
		if (api === undefined) return undefined;
		const newest = `${api.name}/${api.versions[0]}`;
		if (packageName(specifier) === CHORD_PACKAGE) {
			return {
				kind: "error",
				text: `"${specifier}": plugins import Chord through the app's API ("${newest}"), never directly`,
			};
		}
		if (specifier !== api.name && !specifier.startsWith(`${api.name}/`)) return undefined;
		const provided = `this app provides ${api.versions.join(", ")}`;
		const version = specifier.slice(api.name.length + 1).split("/")[0]!;
		if (version === "") {
			return { kind: "error", text: `"${specifier}": import a version of the app's API (${provided})` };
		}
		if (!api.versions.includes(version)) {
			return { kind: "error", text: `"${specifier}": ${api.name}/${version} is not available: ${provided}` };
		}
		const hosted = this.#hostPackages.has(specifier);
		// The API's published files when `specifier` names one of them (no host package, no API module of its own).
		const published =
			hosted || api.files === undefined || this.#apiModule(api.name, specifier, version, api.files)
				? undefined
				: api.files;
		if (!hosted && published === undefined) {
			return { kind: "error", text: `"${specifier}": not available to ${this.#kind} facets` };
		}
		if (!this.#versions.has(version)) this.#versions.set(version, importer);
		if (published === undefined) return { kind: "external" };
		return { kind: "api-file", subpath: `.${specifier.slice(api.name.length)}`, files: published };
	}

	/**
	 * Whether `specifier` (of API `name`, version `version`) names one of the API's own modules: the version's, or
	 * `files.modules`'.
	 */
	#apiModule(name: string, specifier: string, version: string, files: ApiFiles): boolean {
		const rest = specifier.slice(name.length + 1 + version.length + 1);
		return rest === "" || files.modules.includes(rest);
	}

	/**
	 * The file an import of the published API subpath `specifier` copies: from the API package's own `exports` under the
	 * files' conditions (`publishedExports`), never the importer's node_modules or the build's conditions, so every
	 * plugin copies the running app's file and its other imports resolve as without `files`.
	 */
	async #publishedFile(
		specifier: string,
		{ subpath, files }: Extract<Resolution, { kind: "api-file" }>,
	): Promise<{ path: string } | { errors: { text: string }[] }> {
		this.#published ??= publishedExports(files.dir, files.conditions ?? []);
		const target = (await this.#published)(subpath);
		// The real file, as esbuild resolves links; a pattern's target that names no file resolves to nothing.
		const path = target === undefined ? undefined : await realpath(target).catch(() => undefined);
		if (path === undefined) return { errors: [{ text: `Could not resolve "${specifier}"` }] };
		const checked = this.#checkFile(path, specifier);
		return checked === undefined ? { path } : { errors: [{ text: checked }] };
	}

	/** `file` as an error names it: relative to the plugin's directory. */
	#shown(file: string): string {
		return relative(this.#own.dir, file).split(sep).join("/");
	}

	/**
	 * Why the source file `path` (resolved from an import of `specifier`) may not be inlined: outside the plugin's root,
	 * or in a `node_modules` no dependency check admitted; `undefined` when it may (a file of the root outside the
	 * plugin is recorded as copied).
	 */
	#checkFile(path: string, specifier: string): string | undefined {
		const to = this.#place(path);
		if (to.kind === "own") return undefined;
		if (to.kind === "copied") {
			this.#copied.add(path);
			return undefined;
		}
		if (to.kind === "package" || inside(this.#own.root, path)) {
			return `"${specifier}": a package's file, imported by path (import it by its name, from a package.json's dependencies)`;
		}
		const api = this.#options.api;
		const base = api === undefined ? "a host package" : `the app's API ("${api.name}/${api.versions[0]}")`;
		return `"${specifier}": outside the plugin's root (base code is reached through ${base}, other repositories' plugins through dependencies)`;
	}

	/** Where `path` (a real path) lies (see `Place`). */
	#place(path: string): Place {
		if (this.#admitted.has(path)) return { kind: "package" };
		const within = inside(this.#own.dir, path) ? this.#own.dir : (this.#regionOf(path) ?? this.#publishedIn(path));
		// A file under a `node_modules` no check admitted is no source file of the plugin or its root.
		if (within === undefined || relative(within, path).split(sep).includes("node_modules"))
			return { kind: "outside" };
		return within === this.#own.dir ? { kind: "own" } : { kind: "copied" };
	}

	/**
	 * The API package's directory when `path` lies in it (a file the API publishes, or one such a file imports by
	 * relative path: a copy, wherever the package lies, a checkout or an install).
	 */
	#publishedIn(path: string): string | undefined {
		const dir = this.#options.api?.files?.dir;
		return dir !== undefined && inside(dir, path) ? dir : undefined;
	}

	/** The part of the plugin's root `path` lies in: the root's real path, or a repository linked into it. */
	#regionOf(path: string): string | undefined {
		if (inside(this.#own.root, path)) return this.#own.root;
		return this.#linked.find((repo) => inside(repo, path));
	}

	/**
	 * The `package.json` owning `file`: the nearest one at or above its directory inside its repository (the
	 * plugin's own repository, else the folder of the root it lies in, or the root when the root is one repository),
	 * with the `node_modules` directories up to its install top; none, or why it can't be read.
	 */
	#ownerOf(file: string): Promise<OwnerRead> {
		const dir = dirname(file);
		let owner = this.#owners.get(dir);
		if (owner === undefined) {
			const repository = this.#repositoryOf(dir);
			owner =
				repository === undefined
					? Promise.resolve({ kind: "none" })
					: packageAbove(dir, repository).then((read): OwnerRead => {
							if (read.kind === "problem") return { kind: "invalid", error: read.error };
							return read.package === undefined
								? { kind: "none" }
								: { kind: "owner", owner: this.#ownerFor(read.package) };
						});
			this.#owners.set(dir, owner);
		}
		return owner;
	}

	/** The one `Owner` of package `found` in this build (see `#ownersByPackage`). */
	#ownerFor(found: PluginPackage): Owner {
		let owner = this.#ownersByPackage.get(found.dir);
		if (owner === undefined) {
			owner = ownerOf(found);
			this.#ownersByPackage.set(found.dir, owner);
		}
		return owner;
	}

	/** The repository `dir` lies in (see `#ownerOf`), or `undefined` outside the plugin's root. */
	#repositoryOf(dir: string): string | undefined {
		const { repo, root } = this.#own;
		if (dir === repo || inside(repo, dir)) return repo;
		const linked = this.#linked.find((each) => dir === each || inside(each, dir));
		if (linked !== undefined) return linked;
		if (repo === root || !inside(root, dir)) return undefined;
		const [first, second] = relative(root, dir).split(sep);
		return first!.startsWith("@") && second !== undefined ? join(root, first!, second) : join(root, first!);
	}
}

/** `found` as an owner: its file, dependencies and `node_modules` directories, its directory's up to its top's. */
function ownerOf(found: PluginPackage): Owner {
	const modules = [join(found.dir, "node_modules")];
	for (let at = found.dir; inside(found.top, at); ) {
		at = dirname(at);
		modules.push(join(at, "node_modules"));
	}
	return {
		file: join(found.dir, "package.json"),
		dependencies: found.dependencies,
		within: { modules, top: found.top },
	};
}

/** The error of a bare import resolving outside the `node_modules` its `package.json` installs to (`at`: where). */
function outsideModules(specifier: string, at: string): string {
	return `"${specifier}": resolves outside the node_modules its package.json installs to (${at})`;
}

/** One build error as `file:line:column: text`, its file relative to the plugin, with the hint where it applies. */
function describe(plugin: Plugin, message: Message): string {
	let text = message.text;
	if (message.id === "empty-import-meta") {
		text = NO_MODULE_IDENTITY;
	} else if (text.startsWith("Top-level await")) {
		text = "a plugin script has no top-level await (a facet declares synchronously)";
	} else {
		// A name a host package lacks: the package by its specifier, not its stub's namespace.
		text = text.replaceAll(`"${HOST_STUB}:`, '"').replaceAll(`"${RELEASED}:`, '"');
	}
	const location = message.location;
	if (location === null || location === undefined) return text;
	const file = isAbsolute(location.file) ? relative(plugin.dir, location.file) : location.file;
	return `${file}:${location.line}:${location.column + 1}: ${text}`;
}
