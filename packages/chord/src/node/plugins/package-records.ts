// The plugins' packages compared with what is installed (decision "One file watcher: changed is what differs from what
// runs"; design §21): a plugin asks for an install while the bytes of its `package.json` (with its install top's,
// `packageHash`) are not the ones installed for it (as first found, or as its last install read them), both ways. What
// is installed is kept per physical plugin: another directory under a plugin's name (a link flipped to a fresh copy,
// another root's copy winning the name) is a new copy, its package installed as found; a first `package.json` added in
// place is not (nothing is installed for it). The
// manifests (each plugin's own, its install top's and its repository's) are wanted on the file watcher through their
// links, as a read follows them: every link on the way, a directory's too, and the file at its end. The bytes are the
// last discovery's until a scan asked for at that discovery has read every file on their way whatever its stamp (a
// newer look than discovery's); one it could not reach or read keeps discovery's until the next discovery. A
// manifest holding other bytes than when last seen is an edit: it may list other plugin folders (`set`).

import { dirname, join, relative, resolve } from "node:path";
import type { Context } from "../../context/index.ts";
import type { FileState } from "../files/file-scan.ts";
import type { FileChanges } from "../files/file-snapshot.ts";
import { ignored, MAX_LINK_HOPS } from "../files/file-targets.ts";
import type { FileWatcher } from "../files/file-watcher.ts";
import { type Plugin, packageHash } from "./discover.ts";

/** The packages of the discovered plugins, what is installed for each, and their manifests on the file watcher. */
export class PackageRecords {
	readonly #files: FileWatcher;
	/** The real paths of the roots marked `installed`: their plugins' packages are discovery's alone, never watched. */
	readonly #installedRoots: ReadonlySet<string>;
	/** The watcher's own context: the rereads end at its close. */
	readonly #context: Context;
	/** Called when what asks for an install may have changed outside a file watcher report (a reread landed). */
	readonly #changed: () => void;
	/** The last discovery's plugins. */
	#plugins: readonly Plugin[] = [];
	/**
	 * What is installed for each discovered plugin, by name: its directory, and its package's hash as found there first
	 * or as its last install read it (`undefined`: none, it had no package there).
	 */
	readonly #installed = new Map<string, { readonly dir: string; readonly hash: string | undefined }>();
	/** The `package.json` files of the discovered plugins: each one's own, its install top's and its repository's. */
	#manifests: ReadonlySet<string> = new Set();
	/** The files wanted for them: the manifests and every file and link on their way (as a read follows links). */
	#wanted: ReadonlySet<string> = new Set();
	/** What each manifest held when last seen, through its links (its bytes' hash, or its state's kind). */
	readonly #seen = new Map<string, string>();
	/** The plugins whose package bytes are the last discovery's (no reread since read them all). */
	#fromDiscovery: ReadonlySet<string> = new Set();

	constructor(files: FileWatcher, installedRoots: ReadonlySet<string>, context: Context, changed: () => void) {
		this.#files = files;
		this.#installedRoots = installedRoots;
		this.#context = context;
		this.#changed = changed;
	}

	/**
	 * A discovery found `plugins`: a plugin new to it, or found at another directory (another copy), counts its package
	 * as installed as found (nothing to install at a start, none for a fresh copy), a removed one loses what is installed
	 * for it, one without a package any more keeps nothing installed (a first `package.json` added in place later asks);
	 * their manifests are wanted, and a reread of them asked for (their bytes discovery's until it lands).
	 */
	know(plugins: readonly Plugin[]): void {
		this.#plugins = plugins;
		const names = new Set<string>();
		for (const { name, dir, package: pkg } of plugins) {
			names.add(name);
			const record = this.#installed.get(name);
			if (record === undefined || record.dir !== dir) this.#installed.set(name, { dir, hash: pkg?.hash });
			else if (pkg === undefined && record.hash !== undefined) this.#installed.set(name, { dir, hash: undefined });
		}
		for (const name of this.#installed.keys()) if (!names.has(name)) this.#installed.delete(name);
		this.#want();
		this.#reread();
	}

	/**
	 * `plugins` were installed, their `package.json` files read as discovery found them: those bytes are installed, for
	 * each still known at the directory it was installed in (a later discovery's copy elsewhere keeps its own record).
	 */
	installed(plugins: readonly Plugin[]): void {
		for (const { name, dir, package: pkg } of plugins) {
			if (pkg !== undefined && this.#installed.get(name)?.dir === dir)
				this.#installed.set(name, { dir, hash: pkg.hash });
		}
	}

	/**
	 * The file watcher committed `changes`: a manifest's way changed (its files wanted anew); whether a manifest holds
	 * other bytes now than when last seen (an edit: it may list other plugin folders).
	 */
	changed(changes: FileChanges): boolean {
		if (!changes.content.some((path) => this.#wanted.has(path))) return false;
		this.#want();
		let edited = false;
		for (const manifest of this.#manifests) if (this.#note(manifest)) edited = true;
		return edited;
	}

	/**
	 * Whether `plugin`'s package as discovery read it holds other bytes than are installed for it (the bytes an install
	 * accepted now would count), whatever a scan read since.
	 */
	foundOtherwise(plugin: Plugin): boolean {
		return plugin.package !== undefined && plugin.package.hash !== this.#installed.get(plugin.name)?.hash;
	}

	/**
	 * Whether `plugin`'s package now holds other bytes than are installed for it (a first `package.json` of a plugin
	 * known without one too: nothing is installed for it).
	 */
	asksInstall(plugin: Plugin): boolean {
		return plugin.package !== undefined && this.#packageNow(plugin) !== this.#installed.get(plugin.name)?.hash;
	}

	/**
	 * The hash of `plugin`'s package as its files are now (`packageHash`: its bytes', with its install top's, through
	 * links): the discovery's until a reread read them, or while one on the way is not read yet; one gone has no bytes
	 * (it differs).
	 */
	#packageNow(plugin: Plugin): string | undefined {
		const pkg = plugin.package!;
		if (this.#installedRoots.has(plugin.root) || this.#fromDiscovery.has(plugin.name)) return pkg.hash;
		const own = this.#wayOf(join(pkg.dir, "package.json")).end;
		const top = pkg.top === pkg.dir ? undefined : this.#wayOf(join(pkg.top, "package.json")).end;
		if (own === undefined || (pkg.top !== pkg.dir && top === undefined)) return pkg.hash;
		if (own.kind !== "file") return undefined;
		return packageHash(own.hash, top?.kind === "file" ? top.hash : undefined);
	}

	/**
	 * The way a read of `path` takes through links, by the states last seen: each link it goes through (a directory's
	 * too, nearest the root first), then the path it ends at, and that path's state (`undefined` while one on the way is
	 * not read yet, or after `MAX_LINK_HOPS` links: a loop).
	 */
	#wayOf(path: string): { readonly paths: readonly string[]; readonly end: FileState | undefined } {
		const paths: string[] = [];
		let at = path;
		for (let hop = 0; hop < MAX_LINK_HOPS; hop++) {
			const link = this.#firstLink(at);
			if (link === undefined) {
				paths.push(at);
				return { paths, end: this.#files.state(at) };
			}
			paths.push(link.path);
			at = join(resolve(dirname(link.path), link.target), relative(link.path, at));
		}
		return { paths, end: undefined };
	}

	/** The link nearest the root among `path` and its ancestors, by the states last seen, with its target. */
	#firstLink(path: string): { readonly path: string; readonly target: string } | undefined {
		let found: { readonly path: string; readonly target: string } | undefined;
		for (let at = path; ; at = dirname(at)) {
			const state = this.#files.state(at);
			if (state?.kind === "link") found = { path: at, target: state.target };
			if (at === dirname(at)) return found;
		}
	}

	/**
	 * Asks for a reread of the files on the manifests' ways (a discovery just read them), and again for files a reread
	 * newly put on a way (a link it found retargeted), each asked once: once a plugin's were all read, its package bytes
	 * are the scans' again; one that could not be reached or read keeps discovery's until the next discovery.
	 */
	#reread(): void {
		const packaged = this.#plugins.filter(
			(plugin) => plugin.package !== undefined && !this.#installedRoots.has(plugin.root),
		);
		const fromDiscovery = new Set(packaged.map(({ name }) => name));
		this.#fromDiscovery = fromDiscovery;
		if (fromDiscovery.size === 0) return;
		const asked = new Set<string>();
		const read = new Set<string>();
		const ask = (paths: ReadonlySet<string>): void => {
			for (const path of paths) asked.add(path);
			this.#files.reread(paths, this.#context).then(
				(answered) => {
					if (this.#fromDiscovery !== fromDiscovery) return;
					for (const path of answered) read.add(path);
					const still = new Set<string>();
					const unasked = new Set<string>();
					for (const plugin of packaged) {
						const pkg = plugin.package!;
						for (const file of [join(pkg.dir, "package.json"), join(pkg.top, "package.json")])
							for (const path of this.#wayOf(file).paths) {
								if (read.has(path)) continue;
								still.add(plugin.name);
								if (!asked.has(path)) unasked.add(path);
							}
					}
					if (unasked.size > 0) return ask(unasked);
					this.#fromDiscovery = still;
					this.#changed();
				},
				// The close: nothing more is compared.
				() => {},
			);
		};
		ask(this.#wanted);
	}

	/**
	 * Wants the manifests of the discovered plugins outside installed roots and every file and link on their ways; what
	 * a manifest holds when first wanted is its first state seen (no edit).
	 */
	#want(): void {
		const manifests = new Set<string>();
		for (const plugin of this.#plugins) {
			if (this.#installedRoots.has(plugin.root) || plugin.layout !== "directory") continue;
			manifests.add(join(plugin.repo, "package.json"));
			if (plugin.package !== undefined) {
				manifests.add(join(plugin.package.dir, "package.json"));
				manifests.add(join(plugin.package.top, "package.json"));
			}
		}
		for (const file of manifests) if (ignored(file)) manifests.delete(file);
		const wanted = new Set<string>();
		for (const manifest of manifests)
			for (const path of this.#wayOf(manifest).paths) if (!ignored(path)) wanted.add(path);
		for (const file of wanted) {
			if (this.#wanted.has(file)) continue;
			this.#files.want(file);
			this.#files.watchDirectory(dirname(file));
		}
		for (const file of this.#wanted) {
			if (wanted.has(file)) continue;
			this.#files.release(file);
			this.#files.unwatchDirectory(dirname(file));
		}
		for (const manifest of this.#seen.keys()) if (!manifests.has(manifest)) this.#seen.delete(manifest);
		this.#manifests = manifests;
		this.#wanted = wanted;
		for (const manifest of manifests) if (!this.#seen.has(manifest)) this.#note(manifest);
	}

	/**
	 * Notes what the manifest at `path` holds now, through its links; whether it holds other bytes than when last seen
	 * (its first state seen is no edit: it was just wanted; a way not read yet notes nothing).
	 */
	#note(path: string): boolean {
		const state = this.#wayOf(path).end;
		const now = state === undefined ? undefined : state.kind === "file" ? state.hash : state.kind;
		const before = this.#seen.get(path);
		if (now !== undefined) this.#seen.set(path, now);
		return before !== undefined && now !== undefined && before !== now;
	}
}
