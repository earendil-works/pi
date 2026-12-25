// Discovery (slice 7c §1, slice 12 §2, §4; decision "A plugin is a folder of a repository"): the plugins under the
// app's roots, found by listing each root and reading only `package.json` files. A root whose own `package.json` has
// `chord.plugins` is one repository; else every folder at its top is one (a top folder `@scope` holds repositories, as
// `node_modules` does). A repository's plugins are the folders its `chord.plugins` lists (paths, globs, `!`), each with
// its facet files at its top; without a list it is one plugin, its facet files at its top or in `src/`. Files named
// `<name>.<kind>.<ext>` at the top of a root that is no repository are single-file plugins grouped by name. A plugin is
// known by its folder's path inside its root (`acme-suite/polls`): its name, the first root's winning. Its dependencies
// are those of the nearest `package.json` at or above its facet files inside its repository, installed at that file's
// install top. Plugins never overlap (a root inside another root's plugin): the earlier root's plugin is kept. Roots of
// one stack (`PluginRoot.stack`, a Pi's own plugins over the shared ones) shadow: the more specific root's plugin of a
// name, or its broken folder of that name, wins it, and the other is listed apart from problems. Nothing parses or runs
// plugin code. A call that finds no descriptor (EMFILE, ENFILE) observed nothing: it is never taken for
// a missing entry or an invalid manifest, and the root it was listing has no answer.

import type { Dirent, Stats } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Context } from "../../context/index.ts";
import { isPluginName } from "../../host/staging.ts";
import { outOfDescriptors } from "../files/content-reads.ts";
import { contentHash } from "./base-inputs.ts";

/**
 * A root plugins are listed in: a path (a source root), or a path marked `required` (its discovery problems, a
 * missing root among them, are fatal at `load`, and its plugins are required unless the app's `select` says otherwise)
 * and `installed` (shipped with the app, which changes it only by an upgrade that restarts: listed once by
 * the plugins component, never watched, never read at an apply; D26, D210), with `only` some of its folders, in a
 * `stack`. Chord infers none of them from the path.
 */
export type PluginRoot =
	| string
	| {
			readonly path: string;
			readonly required?: boolean;
			readonly installed?: boolean;
			/**
			 * Discover just these plugin folders by name (`notes`, `suite/polls`); a missing one is a problem. A folder left
			 * out is not discovered: it neither holds nor claims a name (a broken repository claims only the selected names
			 * it covers).
			 */
			readonly only?: readonly string[];
			/**
			 * The stack this root belongs to: of roots in one stack, the earlier is more specific. A plugin whose name an
			 * earlier root of its stack holds or claims (a plugin, or a broken folder of that name) is shadowed: not loaded,
			 * listed apart from problems. Between roots of different stacks, or without one, a taken name stays a problem, and
			 * a claim acts within its stack only (a later root of another stack, or of none, keeps a name only claimed). A
			 * string, so an app can keep groups that never shadow each other.
			 */
			readonly stack?: string;
	  };

/** Whether `root` is marked `installed`. */
export function installedRoot(root: PluginRoot): boolean {
	return typeof root !== "string" && root.installed === true;
}

/**
 * The `package.json` a plugin's dependencies come from: its real directory, the install top (where `npm install` runs:
 * the workspace top inside the repository that lists it, else its own directory), its `dependencies` and
 * `chord.external` packages, and the hash of what an install reads: its bytes as discovery parsed them, with its
 * install top's when that is another `package.json` (a workspace's `overrides`); what the watcher compares a later
 * discovery with: a change asks for an install. Plain data.
 */
export type PluginPackage = {
	readonly dir: string;
	readonly top: string;
	readonly dependencies: readonly string[];
	readonly external: readonly string[];
	readonly hash: string;
};

/** A plugin on disk: its name, its real directory, its root and repository, its facet files and its package. */
export type Plugin = {
	/** Its folder's path inside its root (`notes`, `acme-suite/polls`, `@acme/polls`); a single-file plugin's stem. */
	readonly name: string;
	/** Its folder's real path (symlinks followed); a single-file plugin's is its root's. */
	readonly dir: string;
	/** The real path of the root it was found in: relative imports between plugins stay within it. */
	readonly root: string;
	/** The real path of its repository (the root itself when the root is one); a single-file plugin's is its root's. */
	readonly repo: string;
	/**
	 * Whether its build, evaluation or setup failing at `load` rejects the load: the app's choice
	 * (`PluginsOptions.select`), else its root's.
	 */
	readonly required: boolean;
	/** A folder of a repository, or files at a root's top (`hello.server.ts`): host packages only, no files. */
	readonly layout: "directory" | "file";
	/** Its facet files by kind, absolute paths: at its folder's top or in its `src/`. */
	readonly facets: Readonly<Record<string, string>>;
	/** The `package.json` its dependencies come from; none for a single-file plugin or a repository without one. */
	readonly package: PluginPackage | undefined;
};

/**
 * A root, directory or file that is not a plugin, a plugin left out, or a required root missing, and why; with the
 * root it is in (a required root's problems make `plugins.load` reject).
 */
export type DiscoveryProblem = {
	readonly path: string;
	readonly error: string;
	/** The real path of the root whose listing reported it (a merge problem: the losing plugin's root). */
	readonly root: string;
	readonly required: boolean;
	/**
	 * The top-level entry of that root it came from: a repository folder or a link (`acme-polls`, `@acme/polls`), or a
	 * single-file plugin's name; none for a root that is one repository or a problem at the root itself.
	 */
	readonly entry?: string;
	/** What it claims in its root's stack, when it is a folder that would have been a plugin or a repository. */
	readonly claim?: NameClaim;
};

/**
 * What a broken folder claims in its stack: exactly its name, or a repository's name and every name below it (`""`: a
 * root that is one repository, visited for selected names: those).
 */
export type NameClaim = { readonly kind: "exact" | "repository"; readonly name: string };

/** A plugin a more specific root of its stack shadows: not loaded, no problem; `by`: the path holding the name. */
export type ShadowedPlugin = { readonly plugin: Plugin; readonly by: string };

/** What discovery found: the plugins by name, those shadowed by specificity, and the paths it reported. */
export type Discovery = {
	readonly plugins: readonly Plugin[];
	readonly shadowed: readonly ShadowedPlugin[];
	readonly problems: readonly DiscoveryProblem[];
};

/** The app's choice for a discovered plugin: it loads (required or not), or it is excluded (`reason`: display text). */
export type PluginChoice =
	| { readonly kind: "load"; readonly required: boolean }
	| { readonly kind: "exclude"; readonly reason: string };

/** A plugin discovery found and the app excluded (`PluginsOptions.select`): absent on every host, never built. */
export type ExcludedPlugin = { readonly plugin: Plugin; readonly reason: string };

/**
 * The plugins component's discovery: `Discovery`, its plugins split by the app's choices, and the map `select` answered
 * for it (by identity; `undefined` without a hook), so the app pairs its own judgement with the discovery installed.
 */
export type PluginsDiscovery = Discovery & {
	readonly excluded: readonly ExcludedPlugin[];
	readonly choices: ReadonlyMap<string, PluginChoice> | undefined;
};

/** The plugins component's discovery before its first: nothing found. */
export const NO_DISCOVERY: PluginsDiscovery = {
	plugins: [],
	shadowed: [],
	problems: [],
	excluded: [],
	choices: undefined,
};

/**
 * `discovery` split by `choices` (by name): an excluded plugin moves to `excluded`; a loaded one takes the requiredness
 * chosen (a new record only when it differs); one `choices` does not name loads as its root says. Both lists keep
 * discovery's order.
 */
export function chooseAmong(discovery: Discovery, choices: ReadonlyMap<string, PluginChoice>): PluginsDiscovery {
	const plugins: Plugin[] = [];
	const excluded: ExcludedPlugin[] = [];
	for (const plugin of discovery.plugins) {
		const choice = choices.get(plugin.name);
		if (choice?.kind === "exclude") excluded.push({ plugin, reason: choice.reason });
		else if (choice === undefined || choice.required === plugin.required) plugins.push(plugin);
		else plugins.push({ ...plugin, required: choice.required });
	}
	return { ...discovery, plugins, excluded, choices };
}

/** What discovery takes besides the roots: the app's facet kinds (`["server", "worker", "web", "tui"]`). */
export type DiscoveryOptions = { readonly kinds: readonly string[] };

/** `node:fs/promises`' calls, run as they are. */
const NODE_IO = discoveryIo((call) => call());

/**
 * Lists every root: its repositories' plugins and its single-file plugins. Reported, not plugins: a repository with
 * no plugin found, an invalid `package.json` or `chord.plugins`, a listed folder without a facet file, a folder whose
 * path is no plugin name, two files of one facet kind, a name an earlier root has already (but one of its stack:
 * shadowed), a plugin inside or around an earlier one's directory (or files); a single-file plugin named like a plugin
 * of its root loses to it; a required root that does not exist. With `only`, just the named folders (no single-file
 * plugins), a name that is no plugin folder reported. A missing root that is not required is empty. Plugins sorted by
 * name. Rejects with Node's error when a call found no descriptor (EMFILE, ENFILE): what it could not read is no
 * answer.
 */
export async function discoverPlugins(
	roots: readonly PluginRoot[],
	options: DiscoveryOptions,
	context: Context,
): Promise<Discovery> {
	const listings: RootDiscovery[] = [];
	for (const root of roots) {
		const listed = await listPluginRoot(root, options, NODE_IO, context);
		if (listed.kind === "unknown") throw listed.error;
		listings.push({ ...listed.listing, stack: stackOf(root) });
	}
	return mergeRootListings(listings);
}

/**
 * The filesystem calls discovery makes, each answering as `node:fs/promises`' does; one that found no descriptor
 * (EMFILE, ENFILE) rejects with `UnknownRead`: nothing was observed at its path (D207).
 */
export type DiscoveryIo = {
	readonly readdir: (path: string) => Promise<string[]>;
	readonly readdirTyped: (path: string) => Promise<Dirent[]>;
	readonly stat: (path: string) => Promise<Stats>;
	readonly realpath: (path: string) => Promise<string>;
	readonly readFile: (path: string) => Promise<Buffer>;
};

/**
 * `node:fs/promises`' calls as a `DiscoveryIo`, each run through `run`: the plugins component's runs each with a
 * descriptor of the watcher's limiter under the build's context (D207); `discoverPlugins` runs them as they are.
 */
export function discoveryIo(run: <T>(call: () => Promise<T>) => Promise<T>): DiscoveryIo {
	const through =
		<T>(call: (path: string) => Promise<T>) =>
		async (path: string): Promise<T> => {
			try {
				return await run(() => call(path));
			} catch (error) {
				throw outOfDescriptors(error) ? new UnknownRead(path, error) : error;
			}
		};
	return {
		readdir: through((path) => readdir(path)),
		readdirTyped: through((path) => readdir(path, { withFileTypes: true })),
		stat: through((path) => stat(path)),
		realpath: through((path) => realpath(path)),
		readFile: through((path) => readFile(path)),
	};
}

/**
 * One root's complete listing: what it found, whether the root is one repository (its own `chord.plugins`), and the
 * plugin folders it selected (`PluginRoot.only`; `undefined`: every folder).
 */
export type ListedRoot = {
	readonly discovery: Discovery;
	readonly oneRepository: boolean;
	readonly selection: Selection | undefined;
};

/** A root's `only`: its names, and the names of each repository (by its name: a first segment, two for `@scope`). */
export type Selection = {
	readonly names: ReadonlySet<string>;
	readonly byRepository: ReadonlyMap<string, readonly string[]>;
};

/** `only` as a `Selection`, made once per listing. */
function selectionOf(only: readonly string[]): Selection {
	const byRepository = new Map<string, string[]>();
	for (const name of only) {
		const repository = repositoryOf(name);
		const names = byRepository.get(repository);
		if (names === undefined) byRepository.set(repository, [name]);
		else names.push(name);
	}
	return { names: new Set(only), byRepository };
}

/** The repository a plugin name lies in, in a root of repositories: its first segment (two for `@scope/name`). */
function repositoryOf(name: string): string {
	return name
		.split("/")
		.slice(0, name.startsWith("@") ? 2 : 1)
		.join("/");
}

/**
 * One root's discovery: complete, or without an answer (`unknown`: a call at `path` found no descriptor, `error`
 * Node's; nothing the listing saw counts).
 */
export type RootListing =
	| { readonly kind: "listed"; readonly listing: ListedRoot }
	| { readonly kind: "unknown"; readonly path: string; readonly error: unknown };

/**
 * The discovery of one root (`discoverPlugins` merges the roots' in order) through `io`: what every build lists again
 * but an installed root's (D191, D210).
 */
export async function listPluginRoot(
	root: PluginRoot,
	options: DiscoveryOptions,
	io: DiscoveryIo,
	context: Context,
): Promise<RootListing> {
	const { path, required = false, only } = typeof root === "string" ? { path: root } : root;
	try {
		return { kind: "listed", listing: await listRoot(path, required, only, options.kinds, io, context) };
	} catch (error) {
		if (!(error instanceof UnknownRead)) throw error;
		return { kind: "unknown", path: error.path, error: error.cause };
	}
}

/** A call of discovery's that found no descriptor (EMFILE, ENFILE): nothing was observed at `path`. */
class UnknownRead extends Error {
	readonly path: string;

	constructor(path: string, cause: unknown) {
		super(`plugins: no descriptor to read ${path}`, { cause });
		this.path = path;
	}
}

/** The stack `root` belongs to, if any. */
export function stackOf(root: PluginRoot): string | undefined {
	return typeof root === "string" ? undefined : root.stack;
}

/** One root's listing and the stack of its root (`PluginRoot.stack`), in roots order. */
export type RootDiscovery = ListedRoot & { readonly stack: string | undefined };

/**
 * The roots' discoveries merged in order (`discoverPlugins`' rules for names and paths two roots have): a plugin whose
 * name an earlier root of its stack holds or claims is shadowed, one whose name another kept plugin holds or whose
 * paths overlap one kept or shadowed is a problem (one owner per path, a shadow's too).
 */
export function mergeRootListings(listings: readonly RootDiscovery[]): Discovery {
	const plugins = new Map<string, { readonly plugin: Plugin; readonly rootIndex: number }>();
	const shadowed: ShadowedPlugin[] = [];
	const problems: DiscoveryProblem[] = [];
	const owners = new PathOwners();
	const claims = new Map<string, StackClaims>();
	for (const [rootIndex, { discovery, stack, oneRepository, selection }] of listings.entries()) {
		problems.push(...discovery.problems);
		const claimed = stack === undefined ? undefined : claims.get(stack);
		for (const plugin of discovery.plugins) {
			const held = plugins.get(plugin.name);
			const ofStack =
				held !== undefined &&
				held.rootIndex < rootIndex &&
				stack !== undefined &&
				listings[held.rootIndex]!.stack === stack;
			const error = held !== undefined && !ofStack ? taken(plugin, held.plugin) : overlap(plugin, owners);
			if (error !== undefined) {
				problems.push({
					path: pathOf(plugin),
					error,
					root: plugin.root,
					required: plugin.required,
					...entryOf(plugin.name, oneRepository),
				});
				continue;
			}
			const by = ofStack ? pathOf(held.plugin) : claimed?.claiming(plugin.name);
			owners.add(plugin);
			if (by !== undefined) shadowed.push({ plugin, by });
			else plugins.set(plugin.name, { plugin, rootIndex });
		}
		// A root's claims count for the later roots of its stack only, never for a neighbour in its own listing.
		if (stack === undefined) continue;
		const stackClaims = claimed ?? new StackClaims();
		claims.set(stack, stackClaims);
		for (const problem of discovery.problems) {
			if (problem.claim === undefined) continue;
			for (const claim of selectedClaims(problem.claim, selection)) stackClaims.add(claim, problem.path);
		}
	}
	const sorted = [...plugins.values()]
		.map(({ plugin }) => plugin)
		.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	return { plugins: sorted, shadowed, problems };
}

/**
 * The names a stack's earlier roots claim with broken folders (`NameClaim`), each with the claiming problem's path: a
 * repository claim covers its name and every name below it (`suite` covers `suite/polls`, `@acme/polls` never
 * `@acme/polls2`).
 */
class StackClaims {
	readonly #exact = new Map<string, string>();
	readonly #repositories = new Map<string, string>();

	/**
	 * Adds `claim`, made by the problem at `path`, of a root later than every claim so far: the earliest claim covering a
	 * name is kept (an exact claim an earlier repository claim covers adds nothing).
	 */
	add(claim: NameClaim, path: string): void {
		if (claim.kind === "repository") {
			if (!this.#repositories.has(claim.name)) this.#repositories.set(claim.name, path);
		} else if (!this.#exact.has(claim.name) && this.#repository(claim.name) === undefined) {
			this.#exact.set(claim.name, path);
		}
	}

	/** The path of the earliest problem claiming `name`, if one does. */
	claiming(name: string): string | undefined {
		return this.#exact.get(name) ?? this.#repository(name);
	}

	/** The path of the problem whose repository claim covers `name`, if one does. */
	#repository(name: string): string | undefined {
		if (this.#repositories.size === 0) return undefined;
		for (let end = name.indexOf("/"); ; end = name.indexOf("/", end + 1)) {
			const by = this.#repositories.get(end === -1 ? name : name.slice(0, end));
			if (by !== undefined || end === -1) return by;
		}
	}
}

/**
 * What `claim` claims in its stack when its root selected `only` folders: a repository claim only the selected names it
 * covers, each exactly (a folder left out holds and claims no name), an exact claim only a selected name.
 */
function selectedClaims(claim: NameClaim, selection: Selection | undefined): readonly NameClaim[] {
	if (selection === undefined) return [claim];
	if (claim.kind === "exact") return selection.names.has(claim.name) ? [claim] : [];
	const names = claim.name === "" ? selection.names : (selection.byRepository.get(claim.name) ?? []);
	return [...names].map((name): NameClaim => ({ kind: "exact", name }));
}

/**
 * A problem's `entry` for plugin name `name` in a root's listing: its first segment (two for `@scope/name`), unless the
 * root is `oneRepository` (a single-file plugin's name is one segment).
 */
function entryOf(name: string, oneRepository: boolean): { readonly entry?: string } {
	return oneRepository ? {} : { entry: repositoryOf(name) };
}

/**
 * The plugins of the repository in `dir`, a folder of root `at.root` named `name` there (`acme-suite`, `@acme/polls`),
 * and its problems: what `installPlugin` checks a repository with before it moves it into a root.
 */
export async function discoverRepository(
	dir: string,
	name: string,
	at: RootContext,
	context: Context,
): Promise<Discovery> {
	context.abortSignal?.throwIfAborted();
	let found: readonly Found[];
	try {
		found = await repositoryAt(await NODE_IO.realpath(dir), name, at, new Manifests(NODE_IO));
	} catch (error) {
		// No descriptor: Node's error, as `discoverPlugins` rejects with it.
		throw error instanceof UnknownRead ? error.cause : error;
	}
	// The rules a root's listing applies between its plugins (one owner per path, one plugin per name), so an install
	// refuses what discovery would leave out.
	const discovery = { plugins: pluginsOf(found), shadowed: [], problems: problemsOf(found, at, undefined) };
	return mergeRootListings([{ discovery, oneRepository: false, selection: undefined, stack: undefined }]);
}

/**
 * Where a root's plugins are listed from, and what each records: its root's real path, requiredness, the kinds.
 */
export type RootContext = { readonly root: string; readonly required: boolean; readonly kinds: readonly string[] };

/** The key of `plugin`'s facet of `kind`, `plugin\u0000kind`: how builds and their records of a facet are keyed. */
export function facetKey(plugin: string, kind: string): string {
	return `${plugin}\u0000${kind}`;
}

/**
 * The plugins of `discovery` holding their names: the chosen and the excluded ones (what is installed is kept by name,
 * whether or not it loads).
 */
export function nameHolders(discovery: PluginsDiscovery): Plugin[] {
	return [...discovery.plugins, ...discovery.excluded.map(({ plugin }) => plugin)];
}

/**
 * The plugins of a discovery that own paths: its name `holders` (`nameHolders`) and its `shadowed` ones (their folders
 * are on disk: a copy of one's file is still its root's, an edit inside one is no edit of another plugin's).
 */
export function pathOwners(holders: readonly Plugin[], shadowed: readonly ShadowedPlugin[]): Plugin[] {
	return [...holders, ...shadowed.map(({ plugin }) => plugin)];
}

/** The facets `discovery` found, each by its `facetKey`. */
export function facetKeys(discovery: Discovery): Set<string> {
	const keys = new Set<string>();
	for (const plugin of discovery.plugins) {
		for (const kind of Object.keys(plugin.facets)) keys.add(facetKey(plugin.name, kind));
	}
	return keys;
}

/**
 * Whether two records of one plugin build the same: the same root and requiredness, the app's choice or its root's (the
 * import rules and `load`'s depend on them: a plugin another root wins now is built again, one whose requiredness
 * changed once, so the current set carries the new record to a host's `load`), directory, repository, layout, facet
 * files (else its code moved) and the folder of its `package.json` (else its imports resolve elsewhere).
 */
export function samePlugin(before: Plugin, after: Plugin): boolean {
	if (before.root !== after.root || before.required !== after.required) return false;
	if (before.dir !== after.dir || before.repo !== after.repo || before.layout !== after.layout) return false;
	if (before.package?.dir !== after.package?.dir || before.package?.top !== after.package?.top) return false;
	const kinds = Object.keys(before.facets);
	if (kinds.length !== Object.keys(after.facets).length) return false;
	return kinds.every((kind) => before.facets[kind] === after.facets[kind]);
}

/** The facet files' extensions, in no order of preference: two files of one kind are reported. */
export const FACET_EXTENSIONS: readonly string[] = [".ts", ".tsx", ".js", ".mjs"];

/** The folder a repository without `chord.plugins` keeps its facet files in when its top has none. */
export const SOURCE_FOLDER = "src";

/** The plugins of one root, repositories' first, and its problems, read through `io`. */
async function listRoot(
	path: string,
	required: boolean,
	only: readonly string[] | undefined,
	kinds: readonly string[],
	io: DiscoveryIo,
	context: Context,
): Promise<ListedRoot> {
	const selection = only === undefined ? undefined : selectionOf(only);
	const entries = await entriesOf(path, io);
	if (entries === undefined && required) {
		const problem = { path, error: "the required root does not exist", root: path, required };
		return { discovery: { plugins: [], shadowed: [], problems: [problem] }, oneRepository: false, selection };
	}
	const root = entries === undefined ? path : await io.realpath(path);
	const at = { root, required, kinds };
	const manifests = new Manifests(io);
	const own = entries === undefined ? undefined : listingOf(await manifests.of(root));
	// A root's package.json that can't be read says nothing of its folders: none is taken under another rule.
	if (own?.kind === "invalid") {
		const problems = [{ path: root, error: own.error, root, required }];
		return { discovery: { plugins: [], shadowed: [], problems }, oneRepository: false, selection };
	}
	const picking = selection === undefined ? undefined : { selection, missing: new Set(selection.names) };
	// A root that is one repository with nothing selected is not visited: its listing isn't read.
	const listed =
		own?.kind !== "listed"
			? undefined
			: selection?.names.size === 0
				? []
				: await manifestPlugins(root, "", own.listed, at, manifests, picking);
	const { plugins, problems } =
		listed === undefined
			? await repositoryPlugins(entries?.dirs ?? [], at, manifests, context, picking)
			: { plugins: pluginsOf(listed), problems: problemsOf(listed, at, undefined) };
	const oneRepository = listed !== undefined;
	if (picking !== undefined) {
		for (const name of picking.missing) {
			const error = `only: "${name}" is not a plugin folder of this root`;
			problems.push({ path: root, root, required, error, ...entryOf(name, oneRepository) });
		}
		return { discovery: { plugins, shadowed: [], problems }, oneRepository, selection };
	}
	if (entries === undefined || oneRepository) {
		return { discovery: { plugins, shadowed: [], problems }, oneRepository, selection };
	}
	const files = singleFilePlugins(entries.files, at);
	problems.push(...files.problems);
	for (const plugin of files.plugins) {
		const other = plugins.find((each) => each.name === plugin.name);
		if (other === undefined) plugins.push(plugin);
		else problems.push({ path: pathOf(plugin), error: taken(plugin, other), root, required, entry: plugin.name });
	}
	return { discovery: { plugins, shadowed: [], problems }, oneRepository: false, selection };
}

/**
 * The plugins of a root of repositories and their problems, each from its repository's `entry`, visiting just the
 * repositories of selected folders with `only`.
 */
async function repositoryPlugins(
	dirs: readonly ListedDir[],
	at: RootContext,
	manifests: Manifests,
	context: Context,
	picking?: Picking,
): Promise<{ plugins: Plugin[]; problems: DiscoveryProblem[] }> {
	const plugins: Plugin[] = [];
	const problems: DiscoveryProblem[] = [];
	for (const { real, name } of await repositoriesOf(dirs, manifests.io, context)) {
		if (picking !== undefined && !picking.selection.byRepository.has(name)) continue;
		const found = await repositoryAt(real, name, at, manifests, picking);
		plugins.push(...pluginsOf(found));
		problems.push(...problemsOf(found, at, name));
	}
	return { plugins, problems };
}

/**
 * The repositories among a root's top folders `dirs` (each by its name and real path): a folder, or the folders inside
 * a scope folder `@scope` (named `@scope/name`, as `node_modules` holds scoped packages).
 */
async function repositoriesOf(
	dirs: readonly ListedDir[],
	io: DiscoveryIo,
	context: Context,
): Promise<readonly ListedDir[]> {
	const repositories: ListedDir[] = [];
	for (const dir of dirs) {
		context.abortSignal?.throwIfAborted();
		if (!dir.name.startsWith("@")) {
			repositories.push(dir);
			continue;
		}
		for (const inner of (await entriesOf(dir.real, io))?.dirs ?? []) {
			repositories.push({ name: `${dir.name}/${inner.name}`, real: inner.real });
		}
	}
	return repositories;
}

/** A plugin found, or why a directory is none (and the name it claims in its root's stack, if it claims one). */
type Found =
	| { readonly kind: "plugin"; readonly plugin: Plugin }
	| { readonly kind: "problem"; readonly path: string; readonly error: string; readonly claim?: NameClaim };

/** The plugins among `found`. */
function pluginsOf(found: readonly Found[]): Plugin[] {
	return found.flatMap((each) => (each.kind === "plugin" ? [each.plugin] : []));
}

/** The problems among `found`, each in the root of `at`, from its top-level `entry` (none: a root that is one). */
function problemsOf(found: readonly Found[], at: RootContext, entry: string | undefined): DiscoveryProblem[] {
	return found.flatMap((each): DiscoveryProblem[] => {
		if (each.kind !== "problem") return [];
		const { path, error, claim } = each;
		return [
			{
				path,
				error,
				...rootOf(at),
				...(entry === undefined ? {} : { entry }),
				...(claim === undefined ? {} : { claim }),
			},
		];
	});
}

/** Why `plugin` loses to `other`, kept already with its name. */
function taken(plugin: Plugin, other: Plugin): string {
	return `plugin "${plugin.name}" is in ${other.dir} already`;
}

/**
 * Why `plugin` loses to a plugin whose paths `owners` holds, or `undefined`: its directory (a single-file plugin: its
 * files) lies inside or around one kept or shadowed (overlapping roots). Plugins never overlap, so every path has one
 * owner, for builds and the watcher alike.
 */
function overlap(plugin: Plugin, owners: PathOwners): string | undefined {
	const overlapped = owners.overlapping(plugin);
	if (overlapped === undefined) return undefined;
	return `plugin "${plugin.name}" overlaps plugin "${overlapped.name}" (${pathOf(overlapped)}): plugins never lie inside one another`;
}

/**
 * The paths of the plugins kept or shadowed so far: a directory plugin's directory, a single-file plugin's files
 * (single-file plugins share their root, never a file: one file reached through two roots, a root and a link to it, has
 * one owner). A check walks the new plugin's paths' ancestors, never the plugins. A walk stops at a `node_modules`
 * folder: nothing in one is part of the plugin around it (never a source, never watched), so a plugin installed in
 * another's dependencies (an app's built-ins in a plugin author's `node_modules`) lies inside no plugin.
 */
class PathOwners {
	/** The kept directory plugins by directory. */
	readonly #directories = new Map<string, Plugin>();
	/** The kept single-file plugins by file. */
	readonly #files = new Map<string, Plugin>();
	/** Every proper ancestor of a kept path, with a plugin below it. */
	readonly #above = new Map<string, Plugin>();

	/** A kept plugin one of whose paths lies inside or around one of `plugin`'s (or is it), if any. */
	overlapping(plugin: Plugin): Plugin | undefined {
		for (const path of pathsOf(plugin)) {
			// A plugin below a directory, or one at the very file.
			const held = plugin.layout === "directory" ? this.#above.get(path) : this.#files.get(path);
			if (held !== undefined) return held;
			for (let at = path; ; at = dirname(at)) {
				const owner = this.#directories.get(at);
				if (owner !== undefined) return owner;
				if (at === dirname(at) || basename(at) === "node_modules") break;
			}
		}
		return undefined;
	}

	/** Keeps `plugin`'s paths. */
	add(plugin: Plugin): void {
		if (plugin.layout === "directory") this.#directories.set(plugin.dir, plugin);
		for (const path of pathsOf(plugin)) {
			if (plugin.layout === "file") this.#files.set(path, plugin);
			// An ancestor known already has its own ancestors known too.
			for (let at = dirname(path); !this.#above.has(at); at = dirname(at)) {
				this.#above.set(at, plugin);
				if (at === dirname(at) || basename(at) === "node_modules") break;
			}
		}
	}
}

/** The paths `plugin` owns: its directory, or a single-file plugin's files. */
function pathsOf(plugin: Plugin): readonly string[] {
	return plugin.layout === "directory" ? [plugin.dir] : Object.values(plugin.facets);
}

/** The plugin's path to report: its directory, or a single-file plugin's first facet file. */
function pathOf(plugin: Plugin): string {
	return plugin.layout === "directory" ? plugin.dir : Object.values(plugin.facets)[0]!;
}

/** A directory listed: its name where it was listed, and its real path. */
type ListedDir = { readonly name: string; readonly real: string };

/**
 * The directories (by name and real path) and plain files directly under `path`, in name order; `undefined` when it
 * does not exist. Hidden entries and `node_modules` are not plugins.
 */
async function entriesOf(path: string, io: DiscoveryIo): Promise<{ dirs: ListedDir[]; files: string[] } | undefined> {
	let names: string[];
	try {
		names = (await io.readdir(path)).sort();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
	const dirs: ListedDir[] = [];
	const files: string[] = [];
	for (const name of names) {
		if (name.startsWith(".") || name === "node_modules") continue;
		const entry = join(path, name);
		// `stat` follows a symlink: a linked plugin directory is listed by its real path.
		const info = await io.stat(entry).catch(unlessUnknown);
		if (info?.isDirectory() === true) dirs.push({ name, real: await io.realpath(entry) });
		else if (info?.isFile() === true) files.push(name);
	}
	return { dirs, files };
}

/** A call's failure as nothing there (`undefined`), unless it found no descriptor: that observed nothing; rethrown. */
function unlessUnknown(error: unknown): undefined {
	if (error instanceof UnknownRead) throw error;
	return undefined;
}

/** A `package.json`: missing, unreadable (why), or its value (a trust boundary, checked where it is read). */
type Manifest =
	| { readonly kind: "missing" }
	| { readonly kind: "invalid"; readonly error: string }
	| { readonly kind: "read"; readonly value: unknown; readonly hash: string };

/**
 * What one listing reads through `io`, each `package.json` once: a repository's is every one of its plugins'.
 */
class Manifests {
	readonly io: DiscoveryIo;
	readonly #read = new Map<string, Promise<Manifest>>();

	constructor(io: DiscoveryIo) {
		this.io = io;
	}

	/**
	 * The `package.json` of `dir`, with the hash of the bytes parsed; a read that found no descriptor rejects (it
	 * observed nothing: no missing or invalid manifest).
	 */
	of(dir: string): Promise<Manifest> {
		let read = this.#read.get(dir);
		if (read === undefined) {
			read = manifestOf(dir, this.io);
			this.#read.set(dir, read);
		}
		return read;
	}
}

/** `dir`'s `package.json` (see `Manifests.of`). */
async function manifestOf(dir: string, io: DiscoveryIo): Promise<Manifest> {
	try {
		const bytes = await io.readFile(join(dir, "package.json"));
		return { kind: "read", value: JSON.parse(bytes.toString("utf8")), hash: contentHash(bytes) };
	} catch (error) {
		if (error instanceof UnknownRead) throw error;
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
		return { kind: "invalid", error: `package.json: ${(error as Error).message}` };
	}
}

/**
 * What a directory's own `package.json` says of plugins: it lists them (`chord.plugins`, the value as written), it is
 * missing or lists none, or it can't be read (why).
 */
export type PluginListing =
	| { readonly kind: "listed"; readonly listed: unknown }
	| { readonly kind: "unlisted" }
	| { readonly kind: "invalid"; readonly error: string };

/**
 * Whether `dir`'s own `package.json` lists plugins: the one rule discovery, `installPlugin` and `testPlugin` read a
 * repository or a root by. Rejects with Node's error when the read found no descriptor.
 */
export async function pluginListing(dir: string): Promise<PluginListing> {
	try {
		return listingOf(await manifestOf(dir, NODE_IO));
	} catch (error) {
		throw error instanceof UnknownRead ? error.cause : error;
	}
}

/** A manifest's `chord.plugins` (a trust boundary: the value is checked by `manifestPlugins`). */
function listingOf(manifest: Manifest): PluginListing {
	if (manifest.kind === "invalid") return { kind: "invalid", error: manifest.error };
	if (manifest.kind === "missing") return { kind: "unlisted" };
	const listed = (manifest.value as { chord?: { plugins?: unknown } } | null)?.chord?.plugins;
	return listed === undefined ? { kind: "unlisted" } : { kind: "listed", listed };
}

/**
 * The plugins of the repository in `dir` (a real path), named `name` in its root: its `chord.plugins` folders; without
 * a list itself, its facet files at its top or in `src/`; else a problem claiming the repository's names.
 */
async function repositoryAt(
	dir: string,
	name: string,
	at: RootContext,
	manifests: Manifests,
	picking?: Picking,
): Promise<Found[]> {
	const claim: NameClaim = { kind: "repository", name };
	const own = listingOf(await manifests.of(dir));
	if (own.kind === "invalid") {
		accountFor(name, picking);
		return [{ kind: "problem", path: dir, error: own.error, claim }];
	}
	if (own.kind === "listed") return manifestPlugins(dir, name, own.listed, at, manifests, picking);
	const top = await facetsIn(dir, at.kinds, manifests.io);
	const facets = top.kind === "none" ? await facetsIn(join(dir, SOURCE_FOLDER), at.kinds, manifests.io) : top;
	// A repository with no plugin is broken whichever of its names are selected: its problem claims them.
	if (facets.kind === "none") {
		accountFor(name, picking);
		return [{ kind: "problem", path: dir, error: "no plugin found: list your plugins in chord.plugins", claim }];
	}
	// It is one plugin named as the repository: one name below it is no folder of it.
	if (picking !== undefined && !picking.missing.delete(name)) return [];
	const found = claiming(await pluginAt(dir, name, facets, dir, at, manifests), claim);
	if (found.kind === "problem") accountFor(name, picking);
	return [found];
}

/**
 * A listing's selection under way (`PluginRoot.only`): the names selected, and those no plugin or problem accounted for
 * yet.
 */
type Picking = { readonly selection: Selection; readonly missing: Set<string> };

/**
 * Takes the selected names of repository `name` (`""`: the root itself, every one) out of `picking.missing`: its problem
 * accounts for them.
 */
function accountFor(name: string, picking: Picking | undefined): void {
	if (picking === undefined) return;
	const names = name === "" ? picking.selection.names : (picking.selection.byRepository.get(name) ?? []);
	for (const each of names) picking.missing.delete(each);
}

/** `found` claiming `claim` when it is a problem (`undefined`: it claims nothing). */
function claiming(found: Found, claim: NameClaim | undefined): Found {
	return found.kind === "problem" && claim !== undefined ? { ...found, claim } : found;
}

/** The facet files at a folder's top: none (or no folder), them by kind, or two of one kind (why it is no plugin). */
type Facets =
	| { readonly kind: "none" }
	| { readonly kind: "facets"; readonly facets: Readonly<Record<string, string>> }
	| { readonly kind: "twice"; readonly error: string };

/** The facet files of `kinds` at `dir`'s top. */
async function facetsIn(dir: string, kinds: readonly string[], io: DiscoveryIo): Promise<Facets> {
	let names: string[];
	try {
		names = await io.readdir(dir);
	} catch (error) {
		if (error instanceof UnknownRead) throw error;
		return { kind: "none" };
	}
	const files = new Set(names);
	const facets: Record<string, string> = {};
	for (const kind of kinds) {
		const named = FACET_EXTENSIONS.map((extension) => `${kind}${extension}`).filter((file) => files.has(file));
		if (named.length > 1) return { kind: "twice", error: `two ${kind} facets: ${named.join(", ")}` };
		if (named.length === 1) facets[kind] = join(dir, named[0]!);
	}
	return Object.keys(facets).length === 0 ? { kind: "none" } : { kind: "facets", facets };
}

/**
 * The plugins `chord.plugins` (`listed`: folders of the repository, as paths, globs and `!` exclusions, as pi's
 * `pi.extensions`) of the repository in `dir`, named `name` in its root (`""`: the root itself), names: each a folder
 * with its facet files at its top (the repository itself when listed as `.`). A manifest that is no list of strings, an
 * entry or a link leaving the repository, a listed path that is no directory or has no facet file, and a listing of
 * nothing are problems.
 */
async function manifestPlugins(
	dir: string,
	name: string,
	listed: unknown,
	at: RootContext,
	manifests: Manifests,
	picking?: Picking,
): Promise<Found[]> {
	const io = manifests.io;
	// A repository's problem claims its names; the root's own (`name` "") only the names a selection visited it for.
	const claim: NameClaim | undefined = name !== "" || picking !== undefined ? { kind: "repository", name } : undefined;
	const problem = (error: string): Found[] => {
		accountFor(name, picking);
		return [claiming({ kind: "problem", path: dir, error: `package.json: chord.plugins ${error}` }, claim)];
	};
	if (!Array.isArray(listed) || !listed.every((each) => typeof each === "string")) {
		return problem("is not a list of plugin folders");
	}
	const entries = listed as readonly string[];
	const excludes = entries.filter((each) => each.startsWith("!")).map((each) => posix(each.slice(1)));
	const folders = new Set<string>();
	for (const entry of entries.filter((each) => !each.startsWith("!"))) {
		const matched = /[*?]/.test(entry) ? await globFolders(dir, posix(entry), io) : [resolve(dir, entry)];
		for (const folder of matched) {
			if (!within(dir, folder)) return problem(`"${entry}" leaves the repository`);
			const rest = relative(dir, folder);
			if (!excludes.some((exclude) => matchesGlob(posix(rest) || ".", exclude))) folders.add(folder);
		}
	}
	// A listing broken as a whole is the repository's problem, whatever `only` selects of it: it claims them all.
	// One plugin inside another's directory would make the outer one's imports of it its own files, not copies.
	const listedFolders = [...folders].sort();
	const byKey = new Map(listedFolders.map((folder) => [pathKey(folder), folder]));
	for (const inner of listedFolders) {
		const outer = listedAbove(inner, dir, byKey);
		if (outer !== undefined) {
			const shown = (folder: string) => posix(relative(dir, folder)) || ".";
			return problem(`lists "${shown(inner)}" inside the listed "${shown(outer)}"`);
		}
	}
	if (folders.size === 0) return problem("lists no plugin folder");
	const nameOf = (folder: string) => [name, posix(relative(dir, folder))].filter((part) => part !== "").join("/");
	// Select by the listed path (not a link's target), before even a broken folder can give a problem; a valid listing
	// `only` takes nothing of claims nothing.
	const sorted =
		picking === undefined ? listedFolders : listedFolders.filter((folder) => picking.missing.delete(nameOf(folder)));
	const found: Found[] = [];
	for (const folder of sorted) {
		const named = nameOf(folder);
		// A listed folder that is no plugin claims exactly its name.
		const exact: NameClaim | undefined = named === "" ? undefined : { kind: "exact", name: named };
		found.push(claiming(await listedFolder(folder, named, dir, at, manifests), exact));
	}
	return found;
}

/** The plugin in `folder`, listed in the `chord.plugins` of repository `dir` and named `named`, or why it is none. */
async function listedFolder(
	folder: string,
	named: string,
	dir: string,
	at: RootContext,
	manifests: Manifests,
): Promise<Found> {
	const io = manifests.io;
	const info = await io.stat(folder).catch(unlessUnknown);
	if (info?.isDirectory() !== true) {
		return { kind: "problem", path: folder, error: "listed in chord.plugins, not a directory" };
	}
	const real = await io.realpath(folder);
	if (!within(dir, real)) {
		return { kind: "problem", path: folder, error: "listed in chord.plugins, links out of the repository" };
	}
	const facets = await facetsIn(real, at.kinds, io);
	if (facets.kind === "none")
		return { kind: "problem", path: real, error: "listed in chord.plugins, has no facet file" };
	return pluginAt(real, named, facets, dir, at, manifests);
}

/**
 * The outermost of a repository `dir`'s listed folders (`byKey`: each by its `pathKey`) that `folder` lies inside, if
 * any, as listed: its parents up to `dir` looked up, not every pair of folders compared.
 */
function listedAbove(folder: string, dir: string, byKey: ReadonlyMap<string, string>): string | undefined {
	const top = pathKey(dir);
	if (pathKey(folder) === top) return undefined;
	let outer: string | undefined;
	for (let at = dirname(folder); ; at = dirname(at)) {
		const key = pathKey(at);
		outer = byKey.get(key) ?? outer;
		if (key === top || at === dirname(at)) return outer;
	}
}

/** A path's key for a lookup among paths: on Windows, whose paths ignore case, lowercased; elsewhere itself. */
function pathKey(path: string): string {
	return sep === "\\" ? path.toLowerCase() : path;
}

/** `path` with `/` separators and no leading `./` (as manifests and globs write paths). */
function posix(path: string): string {
	return path.split(sep).join("/").replace(/^\.\//, "");
}

/**
 * Whether `path` lies inside directory `dir` (both absolute; not `dir` itself, however spelled): a `..` component
 * leaves it, a name starting with `..` (`..generated`) does not.
 */
export function inside(dir: string, path: string): boolean {
	const rest = relative(dir, path);
	return rest !== "" && !leaves(rest);
}

/**
 * Whether `path` is directory `dir` (however spelled: a trailing separator, a case the platform ignores) or inside it.
 */
export function within(dir: string, path: string): boolean {
	return !leaves(relative(dir, path));
}

/**
 * Whether `rest`, a path relative to a directory, leaves it: a `..` component (not a name starting with `..`) or
 * another root.
 */
function leaves(rest: string): boolean {
	return rest === ".." || rest.startsWith(`..${sep}`) || isAbsolute(rest);
}

/**
 * Whether the `/`-separated `path` matches the glob `pattern` as npm's workspaces and pi's manifests read one: `*` and
 * `?` within one segment, `**` across segments, `[...]` classes (`[!...]` negated) and `{a,b}` alternatives, nested
 * (`node:path`'s `matchesGlob` is experimental in Node 22, Chord's floor); anything else literal.
 */
export function matchesGlob(path: string, pattern: string): boolean {
	return alternativesOf(pattern).some((each) => globExpression(each).test(path));
}

/** `pattern` with its first `{a,b}` group (and those in its parts) expanded; a group without a `,` stays as written. */
function alternativesOf(pattern: string): string[] {
	for (let open = pattern.indexOf("{"); open !== -1; open = pattern.indexOf("{", open + 1)) {
		const parts: string[] = [];
		let depth = 0;
		let from = open + 1;
		for (let at = open; at < pattern.length; at++) {
			const char = pattern[at];
			if (char === "{") depth++;
			else if (char === "}" && --depth === 0) {
				parts.push(pattern.slice(from, at));
				if (parts.length === 1) break;
				const [before, after] = [pattern.slice(0, open), pattern.slice(at + 1)];
				return parts.flatMap((part) => alternativesOf(`${before}${part}${after}`));
			} else if (char === "," && depth === 1) {
				parts.push(pattern.slice(from, at));
				from = at + 1;
			}
		}
	}
	return [pattern];
}

/** The regular expression of a glob without `{}` groups (see `matchesGlob`). */
function globExpression(pattern: string): RegExp {
	let source = "";
	for (let at = 0; at < pattern.length; at++) {
		const char = pattern[at]!;
		const close = char === "[" ? pattern.indexOf("]", at + 2) : -1;
		if (pattern.startsWith("**/", at)) {
			source += "(?:.*/)?";
			at += 2;
		} else if (pattern.startsWith("**", at)) {
			source += ".*";
			at += 1;
		} else if (char === "*") source += "[^/]*";
		else if (char === "?") source += "[^/]";
		else if (close !== -1) {
			const body = pattern
				.slice(at + 1, close)
				.replace(/^!/, "^")
				.replace(/[\\\]]/g, "\\$&");
			source += `[${body}]`;
			at = close;
		} else source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`^${source}$`);
}

/** How deep a glob of `chord.plugins` looks for folders (links followed included). */
const GLOB_DEPTH = 6;

/**
 * The folders under repository `dir` (a real path; hidden ones and `node_modules` skipped, `GLOB_DEPTH` deep) whose
 * path matches `pattern`, each by the path it was matched at. A folder is read only while a segment left in `pattern`
 * may match below it (a plain `*` reads the top alone); a link to a directory inside the repository is followed like
 * one, never into a directory on its own path (a cycle), a link out of it only matched (`manifestPlugins` reports it).
 */
async function globFolders(dir: string, pattern: string, io: DiscoveryIo): Promise<string[]> {
	const found: string[] = [];
	const segments = pattern.split("/");
	const walk = async (at: string, chain: ReadonlySet<string>, depth: number): Promise<void> => {
		let entries: Dirent[];
		try {
			entries = await io.readdirTyped(at);
		} catch (error) {
			// Gone or unreadable: nothing to match there; no descriptor: nothing observed.
			if (error instanceof UnknownRead) throw error;
			return;
		}
		for (const entry of entries) {
			if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
			const path = join(at, entry.name);
			const linked = entry.isSymbolicLink() && (await io.stat(path).catch(unlessUnknown))?.isDirectory() === true;
			if (!entry.isDirectory() && !linked) continue;
			const rest = posix(relative(dir, path));
			if (matchesGlob(rest, pattern)) found.push(path);
			if (depth >= GLOB_DEPTH || !mayMatchBelow(rest, segments)) continue;
			const real = linked ? await io.realpath(path) : path;
			if (chain.has(real) || !within(dir, real)) continue;
			await walk(path, new Set([...chain, real]), depth + 1);
		}
	};
	await walk(dir, new Set([dir]), 1);
	return found;
}

/** Whether a path below `path` (`/`-separated) may match the glob of `segments`: its segments match them so far. */
function mayMatchBelow(path: string, segments: readonly string[]): boolean {
	const parts = path.split("/");
	for (let at = 0; at < parts.length; at++) {
		const segment = segments[at];
		if (segment === undefined) return false;
		if (segment.includes("**")) return true;
		if (!matchesGlob(parts[at]!, segment)) return false;
	}
	return segments.length > parts.length;
}

/**
 * The plugin in `dir` (its folder's real path) named `name`, with `facets` (or why it is none) and `repository`'s
 * real path, its package read from the nearest `package.json` at or above its facet files inside the repository.
 */
async function pluginAt(
	dir: string,
	name: string,
	facets: Facets & { readonly kind: "facets" | "twice" },
	repository: string,
	at: RootContext,
	manifests: Manifests,
): Promise<Found> {
	const problem = (error: string): Found => ({ kind: "problem", path: dir, error });
	if (!isPluginName(name)) {
		return problem(`"${name}" is no plugin name: rename the folder (letters, digits, ".", "_", "-")`);
	}
	if (facets.kind === "twice") return problem(facets.error);
	const from = dirname(Object.values(facets.facets)[0]!);
	const read = await packageOf(from, repository, manifests);
	if (read.kind === "problem") return problem(read.error);
	const plugin: Plugin = {
		name,
		dir,
		root: at.root,
		repo: repository,
		required: at.required,
		layout: "directory",
		facets: facets.facets,
		package: read.package,
	};
	return { kind: "plugin", plugin };
}

/**
 * The package of the nearest `package.json` at or above `from` inside `repository` (none: `undefined`), with its
 * install top: the nearest `package.json` above it inside the repository whose `workspaces` lists it, else its own
 * directory. An invalid `package.json`, `dependencies` or `chord.external` is a problem.
 */
async function packageOf(
	from: string,
	repository: string,
	manifests: Manifests,
): Promise<{ readonly kind: "package"; readonly package: PluginPackage | undefined } | ProblemOf> {
	for (let dir = from; ; dir = dirname(dir)) {
		const manifest = await manifests.of(dir);
		if (manifest.kind === "invalid") return { kind: "problem", error: manifest.error };
		if (manifest.kind === "read") {
			// A trust boundary: a repository's own `package.json`.
			const { dependencies, chord } = (manifest.value ?? {}) as {
				readonly dependencies?: unknown;
				readonly chord?: { readonly external?: unknown };
			};
			const external = chord?.external ?? [];
			if (!Array.isArray(external) || !external.every((each) => typeof each === "string")) {
				return { kind: "problem", error: "package.json: chord.external is not a list of package names" };
			}
			const packages = typeof dependencies === "object" && dependencies !== null ? Object.keys(dependencies) : [];
			const top = await installTop(dir, repository, manifests);
			const above = top === dir ? undefined : await manifests.of(top);
			const hash = packageHash(manifest.hash, above?.kind === "read" ? above.hash : undefined);
			return { kind: "package", package: { dir, top, dependencies: packages, external, hash } };
		}
		if (!inside(repository, dir)) return { kind: "package", package: undefined };
	}
}

/**
 * The hash of what an install of a package reads: its `package.json`'s bytes' hash (`own`), with its install top's
 * (`top`) when that is another file (a workspace's `overrides`: its bytes are part of what was installed).
 */
export function packageHash(own: string, top: string | undefined): string {
	return top === undefined ? own : contentHash(Buffer.from(`${own}:${top}`));
}

/**
 * The `PluginPackage.hash` of a package whose `package.json` holds the bytes `own`, with `top` those of its install
 * top's when that is another file: an app that reads the files compares its bytes with what discovery read.
 */
export function packageHashOf(own: Uint8Array, top: Uint8Array | undefined): string {
	return packageHash(contentHash(own), top === undefined ? undefined : contentHash(top));
}

/** Why a plugin is none. */
type ProblemOf = { readonly kind: "problem"; readonly error: string };

/**
 * The package of the nearest `package.json` at or above directory `from` inside `repository` (`undefined`: none), as
 * discovery reads a plugin's: what a build checks a bare import from a file of `from` against.
 */
export async function packageAbove(
	from: string,
	repository: string,
): Promise<{ readonly kind: "package"; readonly package: PluginPackage | undefined } | ProblemOf> {
	try {
		return await packageOf(from, repository, new Manifests(NODE_IO));
	} catch (error) {
		// No descriptor: Node's error, as `discoverPlugins` rejects with it.
		throw error instanceof UnknownRead ? error.cause : error;
	}
}

/**
 * Where the package in `dir` is installed: the nearest directory above it inside `repository` whose `package.json`
 * lists it in `workspaces` (a list of globs, or `{ packages }`, matched as npm does: `workspaceMember`), else
 * `dir` itself.
 */
async function installTop(dir: string, repository: string, manifests: Manifests): Promise<string> {
	for (let above = dir; inside(repository, above); ) {
		above = dirname(above);
		const manifest = await manifests.of(above);
		if (manifest.kind !== "read") continue;
		// A trust boundary: a workspace top's own `package.json`, read only for its `workspaces`.
		const workspaces = (manifest.value as { workspaces?: unknown } | null)?.workspaces;
		const globs = Array.isArray(workspaces) ? workspaces : (workspaces as { packages?: unknown })?.packages;
		if (!Array.isArray(globs)) continue;
		if (workspaceMember(posix(relative(above, dir)), globs)) return above;
	}
	return dir;
}

/**
 * Whether the package at `path` (relative to a workspace top, `/`-separated) is a member by the top's `workspaces`
 * `globs`, by npm's own rule, ported from `@npmcli/map-workspaces` (`appendNegatedPatterns`): each pattern loses a
 * leading `./` or `/` (and here a trailing `/`); an odd number of `!` negates it; a pattern undoes the earlier
 * negations its text matches (a later `plugins/reader` re-includes what `!plugins/reader` took, a broader `plugins/*`
 * does not); the negations left drop the patterns whose text they match and exclude every path they match.
 */
function workspaceMember(path: string, globs: readonly unknown[]): boolean {
	const patterns: string[] = [];
	let negated: string[] = [];
	for (const glob of globs) {
		if (typeof glob !== "string") continue;
		const bangs = /^!*/.exec(glob)![0].length;
		const pattern = posix(glob.slice(bangs))
			.replace(/^\.?\/+/, "")
			.replace(/\/+$/, "");
		if (bangs % 2 === 1) negated.push(pattern);
		else {
			negated = negated.filter((each) => !matchesGlob(pattern, each));
			patterns.push(pattern);
		}
	}
	const kept = patterns.filter((pattern) => !negated.some((each) => matchesGlob(pattern, each)));
	return kept.some((pattern) => matchesGlob(path, pattern)) && !negated.some((each) => matchesGlob(path, each));
}

/**
 * The single-file plugins among a root's top files: `<name>.<kind>.<ext>` with `<kind>` one of the app's kinds and
 * `<ext>` a facet extension, grouped by `<name>` (a plugin name of one segment, else reported; two files of one kind
 * reported). Other files are not plugins.
 */
function singleFilePlugins(
	files: readonly string[],
	at: RootContext,
): { readonly plugins: readonly Plugin[]; readonly problems: readonly DiscoveryProblem[] } {
	const groups = new Map<string, Map<string, string[]>>();
	for (const file of files) {
		const parsed = singleFileName(file, at.kinds);
		if (parsed === undefined) continue;
		const kinds = groups.get(parsed.name) ?? new Map<string, string[]>();
		groups.set(parsed.name, kinds);
		kinds.set(parsed.kind, [...(kinds.get(parsed.kind) ?? []), file]);
	}
	const plugins: Plugin[] = [];
	const problems: DiscoveryProblem[] = [];
	for (const [name, kinds] of groups) {
		const first = join(at.root, [...kinds.values()][0]![0]!);
		if (!isPluginName(name) || name.startsWith("@")) {
			problems.push({ path: first, error: `"${name}" is no plugin name`, ...rootOf(at), entry: name });
			continue;
		}
		const twice = [...kinds].find(([, named]) => named.length > 1);
		if (twice !== undefined) {
			const error = `two ${twice[0]} facets: ${twice[1].join(", ")}`;
			// Claims exactly its name: a repository of a later root holding `name/polls` is no copy of it.
			problems.push({ path: first, error, ...rootOf(at), entry: name, claim: { kind: "exact", name } });
			continue;
		}
		const facets = Object.fromEntries([...kinds].map(([kind, [file]]) => [kind, join(at.root, file!)]));
		const record = { root: at.root, repo: at.root, required: at.required, package: undefined };
		plugins.push({ name, dir: at.root, layout: "file", facets, ...record });
	}
	return { plugins, problems };
}

/** The plugin name and kind of a single-file plugin's file name (`hello.server.ts`), or `undefined` for another file. */
function singleFileName(
	file: string,
	kinds: readonly string[],
): { readonly name: string; readonly kind: string } | undefined {
	const extension = FACET_EXTENSIONS.find((each) => file.endsWith(each));
	if (extension === undefined) return undefined;
	const stem = file.slice(0, -extension.length);
	const dot = stem.lastIndexOf(".");
	if (dot <= 0) return undefined;
	const kind = stem.slice(dot + 1);
	return kinds.includes(kind) ? { name: stem.slice(0, dot), kind } : undefined;
}

/** A problem's root fields for a root's context. */
function rootOf(at: RootContext): { readonly root: string; readonly required: boolean } {
	return { root: at.root, required: at.required };
}
