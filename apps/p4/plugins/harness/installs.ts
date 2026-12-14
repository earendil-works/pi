// What the harness installs into its one Durable registry (target §6; p3's agent parts and their order): the harness's
// own extensions (code mode, image fitting), the always-installed ones (`HarnessPlugins`) and one per kind, each under
// its name. A name has one owner: the harness's own names are its for good, any other name is the first source's that
// wants it, while it wants it, so a losing source never replaces or uninstalls the winner's extension. A change leaves
// first and arrives after (Durable refuses a task name another installed extension has, so a task moving between two
// extensions in one change must leave its old one first); an extension Durable refuses, or whose name another source
// owns, waits out of the registry, reported, and is installed as soon as what blocked it is gone. Durable replaces an
// installed name in place, so nothing is reordered but the harness's trailing own extensions (image fitting): a change
// that appends a name moves them back to the end, so their hooks see what every other extension's hooks return. A tool
// name has one owner too (Durable lets a later extension's same-name tool replace an earlier one silently): the first
// installed extension that brings it; a later one is installed without that tool, reported, and gets it as soon as the
// owner lets it go.

import type { Extension, Registry } from "@earendil-works/p4/v1/worker";

/**
 * The harness's own extensions: `before` the always-installed ones (code mode), `after` them and every kind's, moved
 * back to the end whenever another extension is appended (image fitting, whose `afterTool` sees every other hook's
 * result).
 */
export type Own = { readonly before: readonly Extension[]; readonly after: readonly Extension[] };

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
	/** The tool names it owns while installed. */
	owned: ReadonlySet<string>;
	/** The tool names it is installed without (another extension owns them). */
	withheld: ReadonlySet<string>;
	/** Its place among the entries in the order they were first wanted: a freed tool name goes to the earliest. */
	readonly seq: number;
};

/** No tool names. */
const NO_NAMES: ReadonlySet<string> = new Set();

/**
 * What `Installs` tells of an extension of `source` named `name`: why it is not installed as wanted (`failed`, at each
 * change while it isn't: Durable refused it, another source owns its name, or it went in without tool names another
 * extension owns), and that it is again (`worked`: installed, or with every tool it brings).
 */
export type InstallReports = {
	readonly failed: (source: Source, name: string, why: InstallWhy, error: unknown) => void;
	readonly worked: (source: Source, name: string, why: InstallWhy) => void;
};

/** Why an extension is not installed as wanted (see `InstallReports`). */
export type InstallWhy = "install" | "name" | "withheld";

/** The harness's registry: what each source wants, the names' owners, and what waits. */
export class Installs {
	readonly #registry: Registry;
	readonly #reports: InstallReports;
	/** The harness's own names: never another source's. */
	readonly #own: ReadonlySet<string>;
	/** The harness's own extensions kept after every other (image fitting, an `afterTool` hook). */
	readonly #last: readonly Extension[];
	readonly #entries: Record<Source, Map<string, Entry>> = { own: new Map(), plugin: new Map(), kind: new Map() };
	/** Each name's owner: the entry installed under it, or the one that waits for it while Durable refuses it. */
	readonly #owners = new Map<string, Entry>();
	/** The entries wanted but not installed (refused, or their name owned by another source). */
	readonly #waiting = new Set<Entry>();
	/** Each tool name's owner: the installed entry that brought it first. */
	readonly #tools = new Map<string, Entry>();
	/** The installed entries without some of their tools (`withheld`). */
	readonly #short = new Set<Entry>();
	/** The next entry's `seq`. */
	#seq = 0;

	/**
	 * The installs of `registry`, `own` being the harness's own extensions (installed by `change("own", ...)`), its
	 * `after` ones kept after every other.
	 */
	constructor(registry: Registry, own: Own, reports: InstallReports) {
		this.#registry = registry;
		this.#own = new Set([...own.before, ...own.after].map(({ name }) => name));
		this.#last = own.after;
		this.#reports = reports;
	}

	/** What `source` has installed under `name` now (`undefined`: nothing, it waits or wants nothing). */
	installed(source: Source, name: string): Extension | undefined {
		const entry = this.#entries[source].get(name);
		return entry?.installed === true ? entry.extension : undefined;
	}

	/**
	 * Applies what `source` wants now under the names in `changes` (`undefined`: nothing): the extensions it no longer
	 * wants leave first, then the new and changed ones arrive in `changes`' order (a name new to the registry appends);
	 * then every waiting extension whose blocker left is installed; what still waits is reported. An extension appended
	 * behind the trailing own ones moves them back to the end.
	 */
	change(source: Source, changes: ReadonlyMap<string, Extension | undefined>): void {
		const entries = this.#entries[source];
		const arrivals: Entry[] = [];
		let changed = false;
		for (const [name, extension] of changes) {
			const entry = entries.get(name);
			if (extension === undefined) {
				if (entry === undefined) continue;
				entries.delete(name);
				this.#leave(entry);
				changed = true;
			} else if (entry === undefined) {
				const arrival: Entry = {
					source,
					name,
					extension,
					installed: false,
					refused: undefined,
					owned: NO_NAMES,
					withheld: NO_NAMES,
					seq: this.#seq++,
				};
				entries.set(name, arrival);
				arrivals.push(arrival);
			} else if (entry.extension !== extension) {
				entry.extension = extension;
				// The tool names it no longer brings are free before anything arrives.
				const brings = new Set(extension.tools?.map((tool) => tool.name));
				this.#ownTools(entry, new Set([...entry.owned].filter((tool) => brings.has(tool))), entry.withheld);
				arrivals.push(entry);
			}
		}
		// The arrivals, and the extensions short of a tool name this change freed, in the order they were first wanted: an
		// extension already installed (also one replaced in place now) gets a freed name before a new one.
		changed = this.#claim(arrivals) || changed;
		// A refusal is another extension's task, name or tool name, which may have left in this change: retried while one
		// gets in.
		while (changed && (this.#waiting.size > 0 || this.#short.size > 0)) {
			changed = false;
			for (const entry of [...this.#waiting]) changed = this.#arrive(entry) || changed;
			changed = this.#claim([]) || changed;
		}
		this.#trail();
		for (const entry of this.#waiting) {
			const why = this.#owners.get(entry.name) === entry ? "install" : "name";
			this.#reports.failed(entry.source, entry.name, why, entry.refused);
		}
		for (const entry of this.#short) {
			const tools = [...entry.withheld].map((tool) => `${tool} (${this.#tools.get(tool)?.name})`);
			this.#reports.failed(
				entry.source,
				entry.name,
				"withheld",
				new Error(`installed without tools other extensions own: ${tools}`),
			);
		}
	}

	/**
	 * Moves the trailing own extensions back to the end when another extension was appended behind them, each in one
	 * synchronous step: Durable's scheduler starts work only in a later microtask, so no phase takes a registry without
	 * them.
	 */
	#trail(): void {
		// Before the constructor installed them (the always-installed ones go in first), there is nothing to move.
		const last = this.#last.filter((extension) => this.installed("own", extension.name) === extension);
		const installed = this.#registry.snapshot().installed();
		if (last.every((extension, i) => installed[installed.length - last.length + i] === extension)) return;
		for (const extension of last) {
			this.#registry.uninstall(extension);
			this.#registry.install(extension);
		}
	}

	/**
	 * Installs `arrivals`, and again the extensions short of a tool name that is free now, all in the order they were
	 * first wanted: each gets the names still free when its turn comes. Whether the registry changed.
	 */
	#claim(arrivals: readonly Entry[]): boolean {
		let changed = false;
		const arriving = new Set(arrivals);
		for (const entry of [...new Set([...arrivals, ...this.#short])].sort((a, b) => a.seq - b.seq))
			if (arriving.has(entry) || [...entry.withheld].some((tool) => !this.#tools.has(tool)))
				changed = this.#arrive(entry) || changed;
		return changed;
	}

	/** `entry` is no longer wanted: uninstalled if it was, its name and tool names free for a waiting source. */
	#leave(entry: Entry): void {
		this.#waiting.delete(entry);
		this.#ownTools(entry, NO_NAMES, NO_NAMES);
		if (this.#owners.get(entry.name) !== entry) return;
		this.#owners.delete(entry.name);
		if (entry.installed) this.#registry.uninstall(entry.extension);
	}

	/** `entry` owns the tool names in `owned` from now on (none it owned besides) and is short of `withheld`. */
	#ownTools(entry: Entry, owned: ReadonlySet<string>, withheld: ReadonlySet<string>): void {
		for (const tool of entry.owned) if (!owned.has(tool) && this.#tools.get(tool) === entry) this.#tools.delete(tool);
		for (const tool of owned) this.#tools.set(tool, entry);
		entry.owned = owned;
		entry.withheld = withheld;
		if (withheld.size > 0) this.#short.add(entry);
		else if (this.#short.delete(entry)) this.#reports.worked(entry.source, entry.name, "withheld");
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
		const { extension } = entry;
		const withheld = new Set<string>();
		for (const { name } of extension.tools ?? []) {
			const owner = this.#tools.get(name);
			if (owner !== undefined && owner !== entry) withheld.add(name);
		}
		const tools = extension.tools?.filter(({ name }) => !withheld.has(name));
		try {
			this.#registry.install(withheld.size === 0 ? extension : { ...extension, tools });
		} catch (error) {
			const had = entry.installed;
			if (had) this.#registry.uninstall(extension);
			entry.installed = false;
			entry.refused = error;
			this.#ownTools(entry, NO_NAMES, NO_NAMES);
			this.#waiting.add(entry);
			return had;
		}
		entry.installed = true;
		entry.refused = undefined;
		this.#ownTools(entry, new Set(tools?.map(({ name }) => name)), withheld);
		this.#waiting.delete(entry);
		// Installed: whatever refused this source's extension of that name before (this entry waiting, or an earlier one
		// that left while it waited) is over.
		this.#reports.worked(entry.source, entry.name, "install");
		this.#reports.worked(entry.source, entry.name, "name");
		return true;
	}
}
