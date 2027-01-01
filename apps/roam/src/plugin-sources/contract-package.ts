// Pi Roam's package as a plugin that Pi installed has it in its `node_modules` (`ContractPackages`): the whole package
// npm has of the version the plugin was written for, so the built-in plugins' contracts it imports are that version's,
// as any other plugin's contracts are. An install leaves out a plugin's development dependencies, and every plugin's own
// 40 MB would be too much: each version is fetched once (`<data>/pi-roam-packages/<version>`), its scripts never run and
// its own dependencies left out (what a build reads of it imports the running Pi's modules alone), and linked into each
// plugin of it. Making the links needs no network: one to a version not fetched leads nowhere, and its plugin doesn't
// build until it is there.
//
// The version: the exact one the plugin develops with, else the one a lockfile beside it installed, else the lowest its
// development range admits, else its peer range; never one before `FIRST`. One newer than the running Pi links nothing:
// that plugin gets the running Pi's contracts, as one that names no Pi Roam.

import { existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, readFile, readlink, rename, rm, symlink, unlink } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import { fetchPlugin } from "@earendil-works/chord/plugins";
import semver from "semver";
import { npmReason } from "./commands.ts";
import { PI_ROAM_PACKAGE } from "./versions.ts";

/** The first version whose contracts a plugin is given: one written for an earlier Pi Roam gets this one's. */
const FIRST = "1.12.0";

/** Why a version of Pi Roam's package that a plugin was written for isn't here, in words for a person. */
export class ContractsMissing extends Error {}

/** The versions of Pi Roam's package that installed plugins were written for, and the links to them. */
export class ContractPackages {
	readonly #store: string;
	readonly #running: string;
	readonly #npm: readonly string[] | undefined;
	/** The fetch of each version under way. */
	readonly #fetching = new Map<string, Promise<void>>();
	/** Every version linked since the start: none of them is swept. */
	readonly #linked = new Set<string>();

	/**
	 * Keeps the versions in folder `store`, for a Pi Roam of version `running`, fetched with `npm` (`[node, npm-cli.js]`;
	 * undefined where this Pi has none).
	 */
	constructor(store: string, running: string, npm: readonly string[] | undefined) {
		this.#store = store;
		this.#running = running;
		this.#npm = npm;
	}

	/**
	 * Links every package in `root` (a plugin source's own copy, its installed dependencies among them) that names Pi
	 * Roam to the version it was written for, unless it finds that one above it, or npm put one there; answers the
	 * versions linked, fetched or not. No network.
	 */
	async link(root: string): Promise<ReadonlySet<string>> {
		const linked = new Set<string>();
		// The top's first: a package below it that wants the same finds the top's, by Node's rule.
		for (const dir of (await packagesIn(root)).sort((a, b) => a.length - b.length)) {
			const written = await writtenFor(chainOf(dir, root));
			const wants = written === undefined || semver.gt(written, this.#running) ? undefined : written;
			const own = await this.#at(dir);
			if (own?.kind === "installed") continue;
			const found = own ?? (await this.#above(dir, root));
			if (found?.version === wants) {
				if (found?.kind === "linked") linked.add(found.version);
				continue;
			}
			const at = join(dir, "node_modules", PI_ROAM_PACKAGE);
			if (own !== undefined) await unlink(at);
			if (wants === undefined) continue;
			await mkdir(dirname(at), { recursive: true });
			// Windows makes a symbolic link only with a privilege most people lack; a junction needs none.
			await symlink(join(this.#store, wants), at, process.platform === "win32" ? "junction" : "dir");
			linked.add(wants);
		}
		for (const version of linked) this.#linked.add(version);
		return linked;
	}

	/** Whether `version` is here. */
	has(version: string): boolean {
		return existsSync(join(this.#store, version, "package.json"));
	}

	/**
	 * Has `version` here, fetched from npm once (`retries`: how often npm tries again by itself, its own number unless
	 * given); rejects with why it can't be had (`ContractsMissing`).
	 */
	async fetch(version: string, context: Context, retries?: number): Promise<void> {
		for (;;) {
			context.abortSignal?.throwIfAborted();
			if (this.has(version)) return;
			const other = this.#fetching.get(version);
			if (other === undefined) break;
			// Another's: one that ended with its caller leaves it to this one.
			await other.catch(() => {});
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
		const missing = (why: string) =>
			new ContractsMissing(`Pi Roam ${version}, which it was written for, can't be had from npm (${why})`);
		if (this.#npm === undefined) throw missing("this Pi has no npm");
		await mkdir(this.#store, { recursive: true });
		// Fetched aside and renamed: a version's folder is whole.
		const aside = await mkdtemp(join(this.#store, ".new-"));
		try {
			const whole = join(aside, "package");
			await fetchPlugin(
				{ kind: "npm", npm: PI_ROAM_PACKAGE, version },
				whole,
				withAbortSignal(AbortSignal.timeout(FETCH_MS), context),
				{ npmCommand: retries === undefined ? this.#npm : [...this.#npm, `--fetch-retries=${retries}`] },
			).catch((error: unknown) => {
				context.abortSignal?.throwIfAborted();
				const said = error instanceof Error ? error.message : String(error);
				const late = error instanceof Error && error.name === "TimeoutError";
				const why = late ? `it took longer than ${FETCH_MS / 60_000} minutes` : (npmReason(said) ?? said);
				throw missing(why);
			});
			await rename(whole, join(this.#store, version)).catch((error: unknown) => {
				// Another process with the same folder was first.
				if (!this.has(version)) throw error;
			});
		} finally {
			await rm(aside, { recursive: true, force: true });
		}
	}

	/** Deletes the versions no package in `roots` is linked to, and what an interrupted fetch left: at a start. */
	async sweep(roots: readonly string[]): Promise<void> {
		for (const root of roots) await this.link(root);
		for (const name of await readdir(this.#store).catch(() => []))
			if (!this.#linked.has(name)) await rm(join(this.#store, name), { recursive: true, force: true });
	}

	/** What `dir`'s own `node_modules` has of Pi Roam; undefined for none. */
	async #at(dir: string): Promise<Found | undefined> {
		const at = join(dir, "node_modules", PI_ROAM_PACKAGE);
		const found = await lstat(at).catch(() => undefined);
		if (found === undefined) return undefined;
		const target = found.isSymbolicLink() ? resolve(dirname(at), await readlink(at)) : undefined;
		if (target !== undefined && dirname(target) === resolve(this.#store))
			return { kind: "linked", version: basename(target) };
		const manifest = (await manifestIn(at)) as { readonly version?: string } | undefined;
		return { kind: "installed", version: manifest?.version ?? "" };
	}

	/** What a file of `dir` finds in the `node_modules` above it, up to `root`'s; undefined for none. */
	async #above(dir: string, root: string): Promise<Found | undefined> {
		for (let at = dir; at !== root; ) {
			at = dirname(at);
			const found = await this.#at(at);
			if (found !== undefined) return found;
		}
		return undefined;
	}
}

/** A Pi Roam in a `node_modules`: a link of ours, or what npm installed there. */
type Found = { readonly kind: "linked" | "installed"; readonly version: string };

/** How long fetching a version may take. */
const FETCH_MS = 5 * 60_000;

/** The folders in `root` of a `package.json` naming Pi Roam: its own packages, and those installed for them. */
async function packagesIn(root: string): Promise<string[]> {
	const found: string[] = [];
	const pending = [root];
	const foldersIn = async (dir: string) => {
		const entries = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
			// A copy discarded meanwhile holds no package.
			if (error.code === "ENOENT") return [];
			throw error;
		});
		// No links: a repository's own workspaces, linked into its `node_modules`, are found as its folders.
		return entries.flatMap((entry) => (entry.isDirectory() ? [join(dir, entry.name)] : []));
	};
	for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
		if (namesPiRoam(await manifestIn(dir))) found.push(dir);
		// Of an installed package only what is installed for it: its other folders hold no package.
		const installed = dir.slice(root.length).split(sep).includes("node_modules");
		for (const folder of await foldersIn(dir)) {
			if (basename(folder) !== "node_modules") {
				if (!installed) pending.push(folder);
				continue;
			}
			for (const each of await foldersIn(folder))
				pending.push(...(basename(each).startsWith("@") ? await foldersIn(each) : [each]));
		}
	}
	return found;
}

/** The folders whose `package.json` and lockfile say what `dir`'s package was written for, `dir` first. */
function chainOf(dir: string, root: string): readonly string[] {
	// An installed package's own says it alone; one of the repository's is developed with its top's too.
	if (dir.slice(root.length).split(sep).includes("node_modules")) return [dir];
	const chain = [dir];
	while (chain.at(-1) !== root) chain.push(dirname(chain.at(-1)!));
	return chain;
}

/** The version the packages in `chain` were written for (the file's head); undefined when they name none. */
async function writtenFor(chain: readonly string[]): Promise<string | undefined> {
	const manifests = await Promise.all(chain.map(manifestIn));
	const asked = (field: string) => manifests.flatMap((manifest) => requestIn(manifest, field) ?? []);
	const developed = asked("devDependencies");
	let version = developed.find((request) => semver.valid(request) !== null);
	for (const dir of chain) version ??= await lockedVersion(dir);
	const range = [...developed, ...asked("peerDependencies")].find((request) => semver.validRange(request) !== null);
	version ??= range === undefined ? undefined : semver.minVersion(range)?.version;
	if (version === undefined) return undefined;
	return semver.lt(version, FIRST) ? FIRST : semver.clean(version)!;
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
