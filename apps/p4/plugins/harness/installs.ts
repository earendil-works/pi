// What the harness installs into its one Durable registry (target §6; p3's agent parts and their order): the harness's
// own extensions (code mode, image fitting), the always-installed ones (`HarnessPlugins`) and one per kind, each under
// its name. A name has one owner: the harness's own names are its for good, any other name is the first source's that
// wants it, while it wants it, so a losing source never replaces or uninstalls the winner's extension. A change leaves
// first and arrives after (Durable refuses a task name another installed extension has, so a task moving between two
// extensions in one change must leave its old one first); an extension Durable refuses, or whose name another source
// owns, waits out of the registry, reported, and is installed as soon as what blocked it is gone. Durable replaces an
// installed name in place, so nothing is reordered but the harness's trailing own extensions (image fitting): a change
// that appends a name moves them back to the end, so their hooks see what every other extension's hooks return.

import type { Extension, Registry } from "@earendil-works/p4/v1/worker";

/** Who wants an extension: the harness itself, a `HarnessPlugins` contribution, or a kind's part. */
export type Source = "own" | "plugin" | "kind";

/** What one source wants installed under one name, and whether it is. */
type Entry = {
	readonly source: Source;
	readonly name: string;
	extension: Extension;
	installed: boolean;
	/** Why it waits out of the registry (the last refusal), while it does. */
	refused: unknown;
};

/** Reports why an extension of `source` named `name` is not installed (once per source, name and reason). */
export type InstallReport = (source: Source, name: string, why: "install" | "name", error: unknown) => void;

/** The harness's registry: what each source wants, the names' owners, and what waits. */
export class Installs {
	readonly #registry: Registry;
	readonly #report: InstallReport;
	/** The harness's own names: never another source's. */
	readonly #own: ReadonlySet<string>;
	/** The harness's own extensions kept after every other (image fitting, an `afterTool` hook). */
	readonly #last: readonly Extension[];
	readonly #entries: Record<Source, Map<string, Entry>> = { own: new Map(), plugin: new Map(), kind: new Map() };
	/** Each name's owner: the entry installed under it, or the one that waits for it while Durable refuses it. */
	readonly #owners = new Map<string, Entry>();
	/** The entries wanted but not installed (refused, or their name owned by another source). */
	readonly #waiting = new Set<Entry>();

	/**
	 * The installs of `registry`, `own` being the harness's own extensions (installed by `change("own", ...)`), of which
	 * `last` stay after every other.
	 */
	constructor(registry: Registry, own: readonly Extension[], last: readonly Extension[], report: InstallReport) {
		this.#registry = registry;
		this.#own = new Set(own.map(({ name }) => name));
		this.#last = last;
		this.#report = report;
	}

	/** What `source` has installed under `name` now (`undefined`: nothing, it waits or wants nothing). */
	installed(source: Source, name: string): Extension | undefined {
		const entry = this.#entries[source].get(name);
		return entry?.installed === true ? entry.extension : undefined;
	}

	/**
	 * Applies what `source` wants now under the names in `changes` (`undefined`: nothing): the extensions it no longer
	 * wants leave first, then the new and changed ones arrive in `changes`' order (a name new to the registry appends);
	 * then every waiting extension whose blocker left is installed; what still waits is reported. Once another source's
	 * extension appended, the trailing own ones move back to the end.
	 */
	change(source: Source, changes: ReadonlyMap<string, Extension | undefined>): void {
		const entries = this.#entries[source];
		const arrivals: Entry[] = [];
		let changed = false;
		let appended = false;
		const arrive = (entry: Entry): boolean => {
			const had = entry.installed;
			const published = this.#arrive(entry);
			// Not installed before, its name was in no extension: the install appended it.
			if (!had && entry.installed && entry.source !== "own") appended = true;
			return published;
		};
		for (const [name, extension] of changes) {
			const entry = entries.get(name);
			if (extension === undefined) {
				if (entry === undefined) continue;
				entries.delete(name);
				this.#leave(entry);
				changed = true;
			} else if (entry === undefined) {
				const arrival: Entry = { source, name, extension, installed: false, refused: undefined };
				entries.set(name, arrival);
				arrivals.push(arrival);
			} else if (entry.extension !== extension) {
				entry.extension = extension;
				arrivals.push(entry);
			}
		}
		for (const entry of arrivals) changed = arrive(entry) || changed;
		// A refusal is another extension's task or name, which may have left in this change: retried while one gets in.
		while (changed && this.#waiting.size > 0) {
			changed = false;
			for (const entry of [...this.#waiting]) changed = arrive(entry) || changed;
		}
		if (appended) this.#trail();
		for (const entry of this.#waiting) {
			const why = this.#owners.get(entry.name) === entry ? "install" : "name";
			this.#report(entry.source, entry.name, why, entry.refused);
		}
	}

	/**
	 * Moves the trailing own extensions that are installed back to the end, each in one synchronous step: Durable's
	 * scheduler starts work only in a later microtask, so no phase takes a registry without them.
	 */
	#trail(): void {
		for (const extension of this.#last) {
			if (this.installed("own", extension.name) !== extension) continue;
			this.#registry.uninstall(extension);
			this.#registry.install(extension);
		}
	}

	/** `entry` is no longer wanted: uninstalled if it was, its name free for a waiting source. */
	#leave(entry: Entry): void {
		this.#waiting.delete(entry);
		if (this.#owners.get(entry.name) !== entry) return;
		this.#owners.delete(entry.name);
		if (entry.installed) this.#registry.uninstall(entry.extension);
	}

	/**
	 * Installs `entry` if its name is free or its own; refused, what it had installed is uninstalled (what the source
	 * gave before is not what it gives now) and it waits. Whether the registry changed.
	 */
	#arrive(entry: Entry): boolean {
		const owner =
			this.#owners.get(entry.name) ?? (this.#own.has(entry.name) && entry.source !== "own" ? null : entry);
		if (owner !== entry) {
			entry.refused = new Error(
				`the name ${entry.name} is ${owner === null ? "the harness's own" : `a ${owner.source} extension's`}`,
			);
			this.#waiting.add(entry);
			return false;
		}
		this.#owners.set(entry.name, entry);
		try {
			this.#registry.install(entry.extension);
		} catch (error) {
			const had = entry.installed;
			if (had) this.#registry.uninstall(entry.extension);
			entry.installed = false;
			entry.refused = error;
			this.#waiting.add(entry);
			return had;
		}
		entry.installed = true;
		entry.refused = undefined;
		this.#waiting.delete(entry);
		return true;
	}
}
