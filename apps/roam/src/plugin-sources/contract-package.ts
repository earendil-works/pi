// Which Pi Roam a plugin was written for, and that version's package (`ContractPackages`): a plugin imports the built-in
// plugins' contracts as it does any other plugin's, from the package in its own `node_modules`; one that has none there
// gets the version its `package.json` names (`writtenFor`). One rule for a fetched plugin, a plugin in a folder and a
// package installed for one. Each version is npm's whole package, fetched once into a folder of this Pi
// (`<data>/pi-roam-packages/<version>`), its scripts never run and its dependencies left out: what a build reads of it
// imports itself and the running Pi's modules alone. Nothing is ever written into a plugin. A version above the running
// one gives the running one's.
//
// A version is there before it is needed: an install fetches it before it answers, `pi-roam restart` before it stops
// the server it replaces. One that isn't there when a build needs it is fetched then, in one short attempt: a build
// waits for no network that is gone. It fails with why, and the version is asked for again and again (`keepFetching`).

import { type Dirent, existsSync, statSync, utimesSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, parse, relative, sep } from "node:path";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import {
	fetchPlugin,
	type InstalledPackage,
	installedPackage,
	type PackageAnswer,
	type PackageAsked,
} from "@earendil-works/chord/plugins";
import { awaitWithContext, BACKGROUND_CONTEXT, sleep, type WrittenFor } from "@earendil-works/pi-roam/v1";
import semver from "semver";
import { INSTALLED, PLUGIN_API_FILES, version as piRoamVersion } from "../install.ts";
import { nodeNpm, npmReason } from "./commands.ts";
import { PI_ROAM_PACKAGE } from "./versions.ts";

/** The first version whose contracts a plugin is given: one written for an earlier Pi Roam, or for none, gets these. */
export const FIRST_CONTRACTS = "1.12.0";

/** Why a version of Pi Roam's package isn't here, in words for a person. */
export class ContractsMissing extends Error {}

/** A plugin's facet files, its repository and its root, as discovery found them. */
export type PluginAt = {
	readonly facets: Readonly<Record<string, string>>;
	readonly repo: string;
	readonly root: string;
};

/** A version builds lack: the repositories that need it, why, and whether one tried it since a person asked (`askAgain`). */
type Lacking = { readonly repositories: Set<string>; error: ContractsMissing; tried: boolean };

/**
 * The Pi Roam that runs: its version and its package's real directory; `shipped` unless it is a checkout, whose files
 * may have moved on since the version it says.
 */
export type RunningPackage = { readonly version: string; readonly dir: string; readonly shipped: boolean };

/** How the packages are kept and fetched. */
export type ContractPackagesOptions = {
	readonly running: RunningPackage;
	/** The folder of the versions, each in one named by it. */
	readonly store: string;
	/** How npm runs (`[node, npm-cli.js]`); undefined where this Pi has none. */
	readonly npm: readonly string[] | undefined;
	/** Told why a build lacked one. */
	readonly log?: (line: string) => void;
	/** How long after a failed fetch a version is asked for again, twice as long each time (a minute unless given). */
	readonly againMs?: number;
};

/** The versions of Pi Roam's package this Pi's plugins were written for. */
export class ContractPackages {
	readonly #options: ContractPackagesOptions;
	/** The fetch of each version under way. */
	readonly #fetching = new Map<string, Promise<void>>();
	/** Each version a build lacked and the repositories that did, with its last failure. */
	readonly #lacking = new Map<string, Lacking>();
	/** The versions a build took since the start. */
	readonly #taken = new Set<string>();
	#lacks = Promise.withResolvers<void>();

	constructor(options: ContractPackagesOptions) {
		this.#options = options;
	}

	/** The package for the files of a plugin's folder, as a build asks (`ApiFiles.packageFor`): see the file's head. */
	readonly packageFor = async (asked: PackageAsked): Promise<PackageAnswer> => {
		const { version, from } = await this.#contractsOf(asked);
		if (from !== "store")
			return { kind: "found", dir: from === "running" ? this.#options.running.dir : asked.installed!.dir };
		if (this.has(version)) return this.#found(version);
		const missing = (error: ContractsMissing): PackageAnswer => ({ kind: "missing", why: error.message });
		let lacking = this.#lacking.get(version);
		lacking?.repositories.add(asked.repository);
		// `keepFetching` asks for it: no build waits for the same network again until a person asks.
		if (lacking?.tried === true) return missing(lacking.error);
		const deadline = withAbortSignal(AbortSignal.timeout(BUILD_MS), BACKGROUND_CONTEXT);
		try {
			await this.fetch(version, deadline, 0);
			return this.#found(version);
		} catch (thrown) {
			const late = deadline.abortSignal?.aborted === true;
			const error = late ? this.#missing(version, "it took too long") : thrown;
			if (!(error instanceof ContractsMissing)) throw error;
			// Several builds waited: each adds its repository to the one entry.
			lacking = this.#lacking.get(version);
			if (lacking === undefined) {
				lacking = { repositories: new Set(), error, tried: true };
				this.#lacking.set(version, lacking);
				this.#options.log?.(error.message);
				this.#lacks.resolve();
			}
			lacking.repositories.add(asked.repository);
			lacking.error = error;
			lacking.tried = true;
			return missing(error);
		}
	};

	/**
	 * The versions the builds of `plugins` need here: read from the text of every file their facets reach by relative
	 * imports, in their folder or beside it, and of the packages installed for them that those name.
	 */
	async neededBy(plugins: readonly PluginAt[]): Promise<ReadonlySet<string>> {
		const needed = new Set<string>();
		const seen = new Set<string>();
		const need = async (from: string, repository: string) => {
			const installed = await installedPackage(from, repository, PI_ROAM_PACKAGE);
			const { version, from: where } = await this.#contractsOf({ from, repository, installed });
			if (where === "store") needed.add(version);
		};
		for (const { facets, repo: own, root } of plugins) {
			const pending = Object.values(facets);
			for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
				if (seen.has(file)) continue;
				seen.add(file);
				const from = dirname(file);
				// Beside its repository lies another plugin's, which a build reads too; nothing else is a build's to read.
				const repo = inside(own, from) ? own : repositoryIn(root, from);
				if (repo === undefined) continue;
				const text = await readFile(file, "utf8").catch(() => "");
				for (const [, specifier] of text.matchAll(IMPORTED)) {
					if (specifier!.startsWith(".")) pending.push(...sourceAt(join(from, specifier!)));
					else if (CONTRACT.test(specifier!)) await need(from, repo);
					else if (!specifier!.startsWith(PI_ROAM_PACKAGE)) {
						const name = specifier!
							.split("/")
							.slice(0, specifier!.startsWith("@") ? 2 : 1)
							.join("/");
						const dependency = await installedPackage(from, repo, name);
						// One linked from elsewhere lies in no repository of the root: a build gives it the running Pi's.
						if (dependency === undefined || !inside(repo, dependency.dir) || seen.has(dependency.dir)) continue;
						seen.add(dependency.dir);
						if (await importsContracts(dependency.dir)) await need(dependency.dir, repo);
					}
				}
			}
		}
		return needed;
	}

	/** Whether `version` is here. */
	has(version: string): boolean {
		return existsSync(join(this.#dir(version), "package.json"));
	}

	/** The next build that lacks a version asks for it again, which one that lacked it just now doesn't: a person's. */
	askAgain(): void {
		for (const lacking of this.#lacking.values()) lacking.tried = false;
	}

	/**
	 * Has `version` here, fetched from npm once (`retries`: how often npm tries again by itself, its own number unless
	 * given); rejects with why it can't be had (`ContractsMissing`).
	 */
	async fetch(version: string, context: Context, retries?: number): Promise<void> {
		for (;;) {
			if (this.has(version)) return;
			const other = this.#fetching.get(version);
			if (other === undefined) break;
			const failed = await awaitWithContext(
				other.then(
					() => undefined,
					(error: unknown) => error,
				),
				context,
			);
			// Its failure is this one's too; one that ended with its caller leaves it to this one.
			if (failed instanceof ContractsMissing) throw failed;
		}
		const fetching = this.#fetch(version, context, retries);
		this.#fetching.set(version, fetching);
		try {
			await fetching;
		} finally {
			this.#fetching.delete(version);
		}
	}

	async #fetch(version: string, context: Context, retries: number | undefined): Promise<void> {
		const { npm, store } = this.#options;
		const missing = (why: string) => this.#missing(version, why);
		if (npm === undefined) throw missing("this Pi has no npm");
		let aside: string | undefined;
		try {
			await mkdir(store, { recursive: true });
			// Fetched aside and renamed: a version's folder is whole.
			aside = await mkdtemp(join(store, ".new-"));
			const whole = join(aside, "package");
			await fetchPlugin(
				{ kind: "npm", npm: PI_ROAM_PACKAGE, version },
				whole,
				withAbortSignal(AbortSignal.timeout(FETCH_MS), context),
				{ npmCommand: retries === undefined ? npm : [...npm, `--fetch-retries=${retries}`] },
			);
			const { name, version: got } = ((await manifestIn(whole)) ?? {}) as {
				readonly name?: unknown;
				readonly version?: unknown;
			};
			if (name !== PI_ROAM_PACKAGE || got !== version) throw missing(`it gave ${String(name)}@${String(got)}`);
			await rename(whole, this.#dir(version)).catch((error: unknown) => {
				// Another process with the same folder was first.
				if (!this.has(version)) throw error;
			});
		} catch (error) {
			if (error instanceof ContractsMissing) throw error;
			if (error instanceof Error && error.name === "TimeoutError") throw missing("it took too long");
			context.abortSignal?.throwIfAborted();
			// npm's, or the disk's: full, or not this Pi's to write.
			const said = error instanceof Error ? error.message : String(error);
			throw missing(npmReason(said) ?? said);
		} finally {
			if (aside !== undefined) await rm(aside, { recursive: true, force: true }).catch(() => {});
		}
	}

	/**
	 * Fetches the versions builds lacked until `own` ends, again and again, later each time; `here` is told the
	 * repositories whose plugins can be built once one is there, whoever fetched it.
	 */
	async keepFetching(here: (repositories: ReadonlySet<string>) => Promise<void>, own: Context): Promise<void> {
		const first = this.#options.againMs ?? AGAIN_MS;
		for (let wait = first; ; wait = Math.min(wait * 2, AGAIN_MAX_MS)) {
			if (this.#lacking.size === 0) {
				this.#lacks = Promise.withResolvers();
				await awaitWithContext(this.#lacks.promise, own);
				wait = first;
			}
			await sleep(wait, own);
			for (const [version, lacking] of this.#lacking) {
				try {
					await this.fetch(version, own);
				} catch (error) {
					if (!(error instanceof ContractsMissing)) throw error;
					lacking.error = error;
					continue;
				}
				this.#lacking.delete(version);
				await here(lacking.repositories);
			}
		}
	}

	/** Deletes the versions no build took for `UNUSED_MS`, and what an interrupted fetch left: once a start has built. */
	async sweep(): Promise<void> {
		for (const name of await readdir(this.#options.store).catch(() => [])) {
			if (this.#taken.has(name) || this.#fetching.has(name)) continue;
			const dir = join(this.#options.store, name);
			const age = Date.now() - (await stat(dir)).mtimeMs;
			if (age > (name.startsWith(".") ? FETCH_MS * 2 : UNUSED_MS)) await rm(dir, { recursive: true, force: true });
		}
	}

	/** `version`'s package, here: its folder says when one was last taken. */
	#found(version: string): PackageAnswer {
		const dir = this.#dir(version);
		if (!this.#taken.has(version)) {
			this.#taken.add(version);
			const now = new Date();
			try {
				utimesSync(dir, now, now);
			} catch {
				// A folder this Pi may only read keeps its time: it is fetched again should a sweep take it.
			}
		}
		return { kind: "found", dir };
	}

	/** What the plugin in folder `dir` of `repository` gets, for a person: `names` also where it names one and has another. */
	async shown(dir: string, repository: string): Promise<WrittenFor> {
		const installed = await installedPackage(dir, repository, PI_ROAM_PACKAGE);
		const { from: _from, ...found } = await this.#contractsOf({ from: dir, repository, installed });
		if (found.by !== "node_modules") return found;
		const named = await namedBy(chainOf(dir, repository));
		return named?.exact === true && named.version !== found.version ? { ...found, names: named.version } : found;
	}

	/**
	 * The Pi Roam whose contracts the files of a folder get (the file's head), given what their `node_modules` have, and
	 * where that package is. Never a newer one than runs: a plugin that says it works here works with what this Pi has,
	 * and would ask it for versions it doesn't serve. The running one is here already, where it is what npm has of it.
	 */
	async #contractsOf({
		from,
		repository,
		installed,
	}: PackageAsked): Promise<WrittenFor & { readonly from: "node_modules" | "running" | "store" }> {
		const { running } = this.#options;
		const has = givesContracts(installed);
		const wants: WrittenFor = has
			? { version: installed.version, by: "node_modules", names: null }
			: await writtenFor(from, repository);
		if (semver.gt(wants.version, running.version))
			return { version: running.version, by: "running", names: wants.version, from: "running" };
		if (has) return { ...wants, from: "node_modules" };
		return { ...wants, from: running.shipped && wants.version === running.version ? "running" : "store" };
	}

	#missing(version: string, why: string): ContractsMissing {
		return new ContractsMissing(`Pi Roam ${version}, which it was written for, can't be had from npm (${why})`);
	}

	#dir(version: string): string {
		return join(this.#options.store, version);
	}
}

/** Whether `installed` is a Pi Roam with contracts to give a plugin: a release since the first that had them. */
function givesContracts(installed: InstalledPackage | undefined): installed is InstalledPackage {
	return installed !== undefined && semver.valid(installed.version) !== null && !early(installed.version);
}

/**
 * The package whose contracts the files of folder `from` get where its `node_modules` have another Pi Roam than the
 * running one, by the rule of the file's head; `undefined`: the running one's, which the running Pi Roam's own files
 * get whatever lies above them. For a build that fetches none.
 */
export async function installedContracts(from: string): Promise<string | undefined> {
	if (from.startsWith(PLUGIN_API_FILES.dir + sep)) return undefined;
	const installed = await installedPackage(from, parse(from).root, PI_ROAM_PACKAGE);
	if (!givesContracts(installed) || installed.dir === PLUGIN_API_FILES.dir) return undefined;
	return semver.gt(installed.version, piRoamVersion()) ? undefined : installed.dir;
}

/** The packages of this Pi Roam with its data in `dataDir`, fetched with Node's own npm; `log` as in the options. */
export function contractPackagesIn(dataDir: string, log?: (line: string) => void): ContractPackages {
	return new ContractPackages({
		running: { version: piRoamVersion(), dir: PLUGIN_API_FILES.dir, shipped: INSTALLED },
		store: join(dataDir, "pi-roam-packages"),
		npm: nodeNpm(),
		...(log === undefined ? {} : { log }),
	});
}

/** How long fetching a version may take, and how long a build waits for it. */
const FETCH_MS = 5 * 60_000;
const BUILD_MS = 20_000;

/** How long after a failure a version is asked for again at first, and at most. */
const AGAIN_MS = 60_000;
const AGAIN_MAX_MS = 10 * 60_000;

/** How long a version no plugin needs any more is kept. */
const UNUSED_MS = 180 * 24 * 60 * 60_000;

/**
 * The Pi Roam the package of folder `from` was written for, in the repository `repository`: the exact version it
 * develops with, else the one a lockfile installed, else the lowest its development range admits, else its peer range;
 * a package of the repository is developed with what those above it name too. One that names none has what the package
 * it is installed for has. Never one before `FIRST_CONTRACTS`, which is that of a plugin nothing says it of.
 */
export async function writtenFor(from: string, repository: string): Promise<WrittenFor> {
	for (let at = from; ; ) {
		const chain = chainOf(at, repository);
		const named = await namedBy(chain);
		if (named !== undefined) {
			const { version, by, exact } = named;
			if (!early(version)) return { version, by, names: null };
			// A range that goes back further says nothing of an earlier one it was written for.
			return { version: FIRST_CONTRACTS, by, names: exact ? version : null };
		}
		const top = chain.at(-1)!;
		if (top === repository) return { version: FIRST_CONTRACTS, by: "none", names: null };
		at = dirname(top);
	}
}

/** Whether `path` is folder `dir` or in it. */
function inside(dir: string, path: string): boolean {
	return path === dir || path.startsWith(dir.endsWith(sep) ? dir : `${dir}${sep}`);
}

/** The repository of plugin root `root` that folder `from` lies in: its folder there, a scope's (`@acme/x`) one below. */
function repositoryIn(root: string, from: string): string | undefined {
	if (!inside(root, from) || from === root) return undefined;
	const [first, second] = relative(root, from).split(sep);
	return first!.startsWith("@") && second !== undefined ? join(root, first!, second) : join(root, first!);
}

/** The folders from `from`, in `repository`, up to its package's: an installed one's own, else the repository's. */
function chainOf(from: string, repository: string): string[] {
	const chain = [from];
	while (chain.at(-1) !== repository && !installedIn(chain.at(-1)!)) chain.push(dirname(chain.at(-1)!));
	return chain;
}

/** Whether `dir` is an installed package's folder: one in a `node_modules`. */
function installedIn(dir: string): boolean {
	const above = dirname(dir);
	return (
		basename(above) === "node_modules" ||
		(basename(above).startsWith("@") && basename(dirname(above)) === "node_modules")
	);
}

function early(version: string): boolean {
	return semver.lt(version, FIRST_CONTRACTS);
}

/** What the `package.json` and lockfiles of `folders` say of Pi Roam, the nearest first; undefined when nothing. */
async function namedBy(
	folders: readonly string[],
): Promise<
	{ readonly version: string; readonly by: "package.json" | "lockfile"; readonly exact: boolean } | undefined
> {
	const manifests = await Promise.all(folders.map(manifestIn));
	const asked = (field: string) => manifests.flatMap((manifest) => requestIn(manifest, field) ?? []);
	const developed = asked("devDependencies");
	const exact = developed.find((request) => semver.valid(request) !== null);
	if (exact !== undefined) return { version: semver.valid(exact)!, by: "package.json", exact: true };
	for (const folder of folders) {
		const locked = await lockedVersion(folder);
		if (locked !== undefined) return { version: locked, by: "lockfile", exact: true };
	}
	for (const request of [...developed, ...asked("peerDependencies")]) {
		// None for what isn't a range (a folder, a tag), and for one that admits nothing.
		const lowest = semver.validRange(request) === null ? null : semver.minVersion(request);
		if (lowest !== null) return { version: lowest.version, by: "package.json", exact: false };
	}
	return undefined;
}

/**
 * Runs `install`, an `npm install` in the fetched repository `root`, without Pi Roam among what its packages develop
 * with: npm would look for that version, which an install leaves out, and refuse one it never had (1.10.0), and a
 * lockfile it writes would name another. Each `package.json` and lockfile is as its author left it afterwards.
 */
export async function withoutPiRoam<T>(root: string, install: () => Promise<T>): Promise<T> {
	const kept = new Map<string, string | undefined>();
	for (const dir of await packagesOf(root)) {
		for (const { file } of LOCKFILES)
			kept.set(join(dir, file), await readFile(join(dir, file), "utf8").catch(() => undefined));
		const manifest = await manifestIn(dir);
		if (requestIn(manifest, "devDependencies") === undefined) continue;
		const file = join(dir, "package.json");
		kept.set(file, await readFile(file, "utf8"));
		// Checked by `requestIn`: an object with an object of them.
		const { devDependencies, ...rest } = manifest as { readonly devDependencies: Readonly<Record<string, unknown>> };
		const left = Object.entries(devDependencies).filter(([name]) => name !== PI_ROAM_PACKAGE);
		await writeFile(file, JSON.stringify({ ...rest, devDependencies: Object.fromEntries(left) }, undefined, "\t"));
	}
	try {
		return await install();
	} finally {
		for (const [file, text] of kept)
			if (text === undefined) await rm(file, { force: true });
			else await writeFile(file, text);
	}
}

/** The folders of `root` that hold a `package.json`, `root`'s own first: none installed, none hidden. */
async function packagesOf(root: string): Promise<string[]> {
	const found: string[] = [];
	const pending = [root];
	for (let dir = pending.shift(); dir !== undefined; dir = pending.shift()) {
		if ((await manifestIn(dir)) !== undefined) found.push(dir);
		for (const folder of await foldersIn(dir))
			if (!/^(?:\.|node_modules$)/.test(basename(folder))) pending.push(folder);
	}
	return found;
}

/** The source file an import by relative path `at` names, as a build finds it; none for what isn't there. */
function sourceAt(at: string): string[] {
	const endings = ["", ".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
	// TypeScript's own way to import `x.ts`: by the name it compiles to.
	const written = at.replace(/\.([mc]?)js(x?)$/, ".$1ts$2");
	const found = [...endings.map((ending) => `${at}${ending}`), written, `${written}x`].find((each) =>
		statSync(each, { throwIfNoEntry: false })?.isFile(),
	);
	return found === undefined ? [] : [found];
}

/** Whether a source file in `dir` imports a contract of a built-in plugin, by its text. */
async function importsContracts(dir: string): Promise<boolean> {
	for (const entry of await entriesOf(dir)) {
		const at = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (!/^(?:\.|node_modules$)/.test(entry.name) && (await importsContracts(at))) return true;
		} else if (/\.[cm]?[jt]sx?$/.test(entry.name)) {
			for (const [, specifier] of (await readFile(at, "utf8")).matchAll(IMPORTED))
				if (CONTRACT.test(specifier!)) return true;
		}
	}
	return false;
}

/** The modules a file imports, by its text. */
const IMPORTED = /(?:\bfrom|\bimport|\brequire\s*\()\s*["']([^"'\n]+)["']/g;

/** A built-in plugin's contract: a path below `/v1` that is none of the running Pi's own modules. */
export const CONTRACT =
	/^@earendil-works\/pi-roam\/v1\/(?!(?:server|worker|web|web\/kit|testing(?:\/[\w-]+)?)$)[\w/-]+$/;

/** The folders in `dir`. */
async function foldersIn(dir: string): Promise<string[]> {
	return (await entriesOf(dir)).flatMap((entry) => (entry.isDirectory() ? [join(dir, entry.name)] : []));
}

/** What is in `dir`: nothing where it isn't there. A link is none of its folders: a workspace's is the repository's. */
async function entriesOf(dir: string): Promise<Dirent[]> {
	return readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
		throw error;
	});
}

/** `dir`'s parsed `package.json` (a trust boundary); `undefined` without one, or when it is no JSON. */
async function manifestIn(dir: string): Promise<unknown> {
	try {
		return JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
	} catch {
		return undefined;
	}
}

/** What parsed `package.json` `manifest` asks for of Pi Roam in `field`. */
function requestIn(manifest: unknown, field: string): string | undefined {
	if (typeof manifest !== "object" || manifest === null) return undefined;
	const listed = (manifest as Readonly<Record<string, unknown>>)[field];
	if (typeof listed !== "object" || listed === null) return undefined;
	const request = (listed as Readonly<Record<string, unknown>>)[PI_ROAM_PACKAGE];
	return typeof request === "string" ? request : undefined;
}

/**
 * How each lockfile writes the version it installed of Pi Roam, by its name. Read as text: a lockfile is a stranger's,
 * in five formats, and one that says it otherwise only leaves the version to the ranges.
 */
const LOCKFILES: readonly { readonly file: string; readonly version: RegExp }[] = [
	{ file: "package-lock.json", version: /"node_modules\/@earendil-works\/pi-roam":\s*\{\s*"version":\s*"([^"]+)"/ },
	{ file: "npm-shrinkwrap.json", version: /"node_modules\/@earendil-works\/pi-roam":\s*\{\s*"version":\s*"([^"]+)"/ },
	{ file: "bun.lock", version: /"@earendil-works\/pi-roam":\s*\[\s*"@earendil-works\/pi-roam@([^"]+)"/ },
	{ file: "pnpm-lock.yaml", version: /^ {2}'?\/?@earendil-works\/pi-roam@(\d[^'(:]*)/m },
	{ file: "yarn.lock", version: /^"?@earendil-works\/pi-roam@[^\n]*:\n\s+version:?\s+"?([^"\s]+)/m },
];

/** The version of Pi Roam a lockfile in `dir` installed; `undefined` without one that says so. */
async function lockedVersion(dir: string): Promise<string | undefined> {
	for (const { file, version } of LOCKFILES) {
		const text = await readFile(join(dir, file), "utf8").catch(() => undefined);
		const found = text === undefined ? undefined : version.exec(text)?.[1];
		if (found !== undefined && semver.valid(found) !== null) return found;
	}
	return undefined;
}
