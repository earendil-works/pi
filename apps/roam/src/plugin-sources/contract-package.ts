// Which Pi Roam a plugin was written for, and that version's package (`ContractPackages`): a plugin imports the built-in
// plugins' contracts as it does any other plugin's, from the package in its own `node_modules`; one that has none there
// gets the version its `package.json` names (`writtenFor`). One rule for a fetched plugin, a plugin in a folder and a
// package installed for one. Each version is npm's whole package, fetched once into a folder of this Pi
// (`<data>/pi-roam-packages/<version>`), its scripts never run and its dependencies left out: what a build reads of it
// imports itself and the running Pi's modules alone. Nothing is ever written into a plugin.
//
// A version is there before it is needed: an install fetches it before it answers, `pi-roam restart` before it stops
// the server it replaces. One that isn't there when a build needs it is fetched then, in one short attempt: a build
// waits for no network that is gone. It fails with why, and the version is asked for again and again (`keepFetching`).

import { type Dirent, existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import { fetchPlugin, installedPackage, type PackageAnswer, type PackageAsked } from "@earendil-works/chord/plugins";
import { awaitWithContext, BACKGROUND_CONTEXT, sleep, type WrittenFor } from "@earendil-works/pi-roam/v1";
import semver from "semver";
import { nodeNpm, npmReason } from "./commands.ts";
import { PI_ROAM_PACKAGE } from "./versions.ts";

/** The first version whose contracts a plugin is given: one written for an earlier Pi Roam, or for none, gets these. */
export const FIRST_CONTRACTS = "1.12.0";

/** Why a version of Pi Roam's package isn't here, in words for a person. */
export class ContractsMissing extends Error {}

/** A plugin's folder and its repository's, as discovery found them. */
export type PluginAt = { readonly dir: string; readonly repo: string };

/** How the packages are kept and fetched. */
export type ContractPackagesOptions = {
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
	readonly #lacking = new Map<string, { readonly repositories: Set<string>; error: ContractsMissing; at: number }>();
	#lacks = Promise.withResolvers<void>();

	constructor(options: ContractPackagesOptions) {
		this.#options = options;
	}

	/** The package for the files of a plugin's folder, as a build asks (`ApiFiles.packageFor`): see the file's head. */
	readonly packageFor = async (asked: PackageAsked): Promise<PackageAnswer> => {
		const { version, by } = await contractsOf(asked);
		if (by === "node_modules") return { kind: "found", dir: asked.installed!.dir };
		const missing = (error: ContractsMissing): PackageAnswer => ({ kind: "missing", why: error.message });
		if (this.has(version)) return { kind: "found", dir: this.#dir(version) };
		const lacking = this.#lacking.get(version);
		lacking?.repositories.add(asked.repository);
		// The builds of one apply ask one after another: a failure just now is theirs too.
		if (lacking !== undefined && Date.now() - lacking.at < SAME_FAILURE_MS) return missing(lacking.error);
		const deadline = withAbortSignal(AbortSignal.timeout(BUILD_MS), BACKGROUND_CONTEXT);
		try {
			await this.fetch(version, deadline, 0);
			return { kind: "found", dir: this.#dir(version) };
		} catch (thrown) {
			const late = deadline.abortSignal?.aborted === true;
			const error = late ? this.#missing(version, "it took too long") : thrown;
			if (!(error instanceof ContractsMissing)) throw error;
			this.#options.log?.(error.message);
			const repositories = lacking?.repositories ?? new Set([asked.repository]);
			this.#lacking.set(version, { repositories, error, at: Date.now() });
			this.#lacks.resolve();
			return missing(error);
		}
	};

	/**
	 * The versions the builds of `plugins` need here: theirs, and those of the packages installed for them, of each
	 * whose files import a contract. What a plugin imports through a file outside its folder its build asks for.
	 */
	async neededBy(plugins: readonly PluginAt[]): Promise<ReadonlySet<string>> {
		const needed = new Set<string>();
		// Plugins of one repository share most of it.
		const seen = new Set<string>();
		const need = async (from: string, repository: string) => {
			if (seen.has(from)) return;
			seen.add(from);
			if (!(await importsContracts(from))) return;
			const installed = await installedPackage(from, repository, PI_ROAM_PACKAGE);
			const { version, by } = await contractsOf({ from, repository, installed });
			if (by !== "node_modules") needed.add(version);
		};
		for (const { dir, repo } of plugins) {
			await need(dir, repo);
			for (let at = dir; ; at = dirname(at)) {
				if (!seen.has(join(at, "node_modules"))) {
					seen.add(join(at, "node_modules"));
					for (const each of await installedNaming(at)) await need(each, repo);
				}
				if (at === repo) break;
			}
		}
		return needed;
	}

	/** Whether `version` is here. */
	has(version: string): boolean {
		return existsSync(join(this.#dir(version), "package.json"));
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
			// Another's: one that ended with its caller leaves it to this one.
			await awaitWithContext(
				other.catch(() => {}),
				context,
			);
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
		await mkdir(store, { recursive: true });
		// Fetched aside and renamed: a version's folder is whole.
		const aside = await mkdtemp(join(store, ".new-"));
		try {
			const whole = join(aside, "package");
			await fetchPlugin(
				{ kind: "npm", npm: PI_ROAM_PACKAGE, version },
				whole,
				withAbortSignal(AbortSignal.timeout(FETCH_MS), context),
				{ npmCommand: retries === undefined ? npm : [...npm, `--fetch-retries=${retries}`] },
			).catch((error: unknown) => {
				if (error instanceof Error && error.name === "TimeoutError") throw missing("it took too long");
				context.abortSignal?.throwIfAborted();
				const said = error instanceof Error ? error.message : String(error);
				throw missing(npmReason(said) ?? said);
			});
			await rename(whole, this.#dir(version)).catch((error: unknown) => {
				// Another process with the same folder was first.
				if (!this.has(version)) throw error;
			});
		} finally {
			await rm(aside, { recursive: true, force: true });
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

	/**
	 * Notes which versions `plugins`, all there are, need, and deletes those none needed for `UNUSED_MS`: a plugin that
	 * comes back in that time finds its own without a network.
	 */
	async sweep(plugins: readonly PluginAt[]): Promise<void> {
		const now = new Date();
		const needed = await this.neededBy(plugins);
		for (const name of await readdir(this.#options.store).catch(() => [])) {
			const dir = join(this.#options.store, name);
			if (needed.has(name)) await utimes(dir, now, now);
			else if (now.getTime() - (await stat(dir)).mtimeMs > UNUSED_MS)
				await rm(dir, { recursive: true, force: true });
		}
	}

	#missing(version: string, why: string): ContractsMissing {
		return new ContractsMissing(`Pi Roam ${version}, which it was written for, can't be had from npm (${why})`);
	}

	#dir(version: string): string {
		return join(this.#options.store, version);
	}
}

/** The packages of the Pi whose data is in `dataDir`, fetched with Node's own npm; `log` as in the options. */
export function contractPackagesIn(dataDir: string, log?: (line: string) => void): ContractPackages {
	return new ContractPackages({
		store: join(dataDir, "pi-roam-packages"),
		npm: nodeNpm(),
		...(log === undefined ? {} : { log }),
	});
}

/** How long fetching a version may take, and how long a build waits for it. */
const FETCH_MS = 5 * 60_000;
const BUILD_MS = 20_000;

/** How long a failed fetch answers the builds after it. */
const SAME_FAILURE_MS = 1_000;

/** How long after a failure a version is asked for again at first, and at most. */
const AGAIN_MS = 60_000;
const AGAIN_MAX_MS = 10 * 60_000;

/** How long a version no plugin needs any more is kept. */
const UNUSED_MS = 60 * 24 * 60 * 60_000;

/** The Pi Roam whose contracts the files of a folder get (the file's head), given what their `node_modules` have. */
async function contractsOf({ from, repository, installed }: PackageAsked): Promise<WrittenFor> {
	if (installed !== undefined && semver.valid(installed.version) !== null && !early(installed.version))
		return { version: installed.version, by: "node_modules", names: null };
	return writtenFor(from, repository);
}

/** What the plugin in folder `dir` of `repository` gets, for a person: `names` also where it names one and has another. */
export async function contractsShown(dir: string, repository: string): Promise<WrittenFor> {
	const installed = await installedPackage(dir, repository, PI_ROAM_PACKAGE);
	const found = await contractsOf({ from: dir, repository, installed });
	if (found.by !== "node_modules") return found;
	const named = await namedBy(chainOf(dir, repository));
	return named?.exact === true && named.version !== found.version ? { ...found, names: named.version } : found;
}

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

/** The folders from `from` up to its package's: an installed one's own, else the repository's. */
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
	const range = [...developed, ...asked("peerDependencies")].find((request) => semver.validRange(request) !== null);
	if (range === undefined) return undefined;
	return { version: semver.minVersion(range)!.version, by: "package.json", exact: false };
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

/** The packages installed in `dir`'s `node_modules`, and for those, that name Pi Roam. */
async function installedNaming(dir: string): Promise<string[]> {
	const packages = (
		await Promise.all(
			(
				await foldersIn(join(dir, "node_modules"))
			).map((each) => (basename(each).startsWith("@") ? foldersIn(each) : [each])),
		)
	).flat();
	const found = await Promise.all(
		packages.map(async (each) => [
			...(namesPiRoam(await manifestIn(each)) ? [each] : []),
			...(await installedNaming(each)),
		]),
	);
	return found.flat();
}

/** Whether a source file in `dir` imports a contract of a built-in plugin, by its text. */
async function importsContracts(dir: string): Promise<boolean> {
	for (const entry of await entriesOf(dir)) {
		const at = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (!/^(?:\.|node_modules$)/.test(entry.name) && (await importsContracts(at))) return true;
		} else if (/\.[cm]?[jt]sx?$/.test(entry.name) && CONTRACT_IMPORT.test(await readFile(at, "utf8"))) return true;
	}
	return false;
}

/** An import of a built-in plugin's contract: a path below `/v1` that is none of the running Pi's own modules. */
const CONTRACT_IMPORT =
	/["']@earendil-works\/pi-roam\/v1\/(?!(?:server|worker|web|web\/kit|testing(?:\/[\w-]+)?)["'])[\w/-]+["']/;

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

function namesPiRoam(manifest: unknown): boolean {
	return requestIn(manifest, "devDependencies") !== undefined || requestIn(manifest, "peerDependencies") !== undefined;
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
