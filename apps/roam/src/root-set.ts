// The plugin roots of one start (target §21 "Where plugins come from"): which roots Chord discovers, in which order and
// with which flags, and where each plugin and each discovery problem comes from (shipped, an admin source, an owner's
// source, an owner's plugin folder, a test's own root).

import { realpath } from "node:fs/promises";
import type { Context } from "@earendil-works/chord/context";
import type { Discovery, DiscoveryProblem, Plugin } from "@earendil-works/chord/plugins";
import type { ConfigSource, PluginOrigin, PluginSourceKey, SourceLayer } from "@earendil-works/pi-roam/v1";
import { UntrustedFolder } from "./files.ts";
import type { PluginPolicy } from "./plugin-policy.ts";
import type { OwnerLayer } from "./plugin-selection.ts";

/** Where a discovered plugin comes from, for the required set's checks, its origin and its row. */
export type PluginSource =
	| { readonly kind: "shipped" }
	/** `source`: the source's label; `origin`: where the admin's `sources` field was set. */
	| { readonly kind: "admin"; readonly source: string; readonly origin: ConfigSource }
	/** A source of the Pi's `pi.json` or the app's list: its label. */
	| { readonly kind: "owner"; readonly source: string }
	/** One of the owner's plugin roots (`PiDirs.plugins`). */
	| { readonly kind: "own_folder"; readonly root: string }
	/** A test server's own root (`testServer({ plugins: [dir] })`). */
	| { readonly kind: "tested" };

/**
 * A source of the sources' list as the root set reads it: its link's name, key, label, layer, its plugins' origin, and
 * whether the device policy admits it (the admin's own always).
 */
export type LinkedSource = {
	readonly link: string;
	readonly source: PluginSourceKey;
	readonly label: string;
	readonly layer: SourceLayer;
	readonly origin: "installed" | "yours";
	readonly admitted: boolean;
};

/** The sources' list as the root set reads it: every source, and the one behind a link's name. */
export type LinkedSources = {
	readonly sources: readonly LinkedSource[];
	byLink(link: string): LinkedSource | undefined;
};

/**
 * One root of the set as the server and Chord's discovery take it: its origin (`per_plugin`: the sources root, each
 * plugin's by its link), whether it is required as a whole, and for the owner's roots their layer and stack.
 */
export type SetRoot = {
	readonly path: string;
	readonly origin: PluginOrigin | "per_plugin";
	readonly required: boolean;
	readonly installed?: true;
	/** Discover just these plugin folders by name (Chord's `PluginRoot.only`): a test's built-ins left out. */
	readonly only?: readonly string[];
	readonly layer?: OwnerLayer;
	readonly stack?: "owner";
};

/** A shipped root: Pi Roam's own plugins, or a test's copy of them, kept links or `shipped: [dir]` root. */
export type ShippedRoot = { readonly path: string; readonly only?: readonly string[] };

/** The roots of this start, and where each plugin in them comes from. */
export type RootSet = {
	/** In discovery order: shipped, the admin's folders of repositories, the sources root, the owner's roots. */
	readonly roots: readonly SetRoot[];
	/** A plugin's origin as its row shows it: its root's, or in the sources root its source entry's. */
	originOf(plugin: Plugin): PluginOrigin;
	/** A plugin's source: by its root; in the sources root by its link (its Chord name's first segment), as listed now. */
	sourceOf(plugin: Plugin): PluginSource;
	/** The listed source behind a plugin of the sources root, by its link as listed now; none in any other root. */
	linkedOf(plugin: Plugin): LinkedSource | undefined;
	/**
	 * A discovery problem's source, by the root that listed it and, in the sources root, the link it came from
	 * (`entry`), never by its path; `undefined` for a problem at the sources root itself.
	 */
	problemSource(problem: DiscoveryProblem): PluginSource | undefined;
	/** The admin's sources the sources root must hold now: link name, label and where the `sources` field was set. */
	expectedAdmin(): readonly { readonly entry: string; readonly source: string; readonly origin: ConfigSource }[];
	/**
	 * Resolves each root's path again, as discovery does at each listing (a plugin's `root` is the real path of its
	 * root then), so an owner's root whose link now points elsewhere is still that root: at the start, before anything
	 * is discovered. Answers the roots' real paths, in `roots`' order (one that isn't there: its path). Throws
	 * `UntrustedFolder` for a root that is the same folder as an earlier one of another sort (an owner's root linked to
	 * the device policy's folder): their plugins could be told apart by no path.
	 */
	resolve(context: Context): Promise<readonly string[]>;
	/**
	 * `resolve`, after `discovery` was listed: throws `RootMoved` when a root it was listed under isn't one now (a link
	 * moved between the listing and this call), since its plugins would be judged under no root, with no layer or
	 * stack; the discovery is refused, what runs stays, and the next listing sees the root as it is.
	 */
	judging(discovery: Discovery, context: Context): Promise<readonly string[]>;
	/**
	 * `discovery`, judged by `judging`, is installed: its roots are the ones every lookup reads from now. Until then, and
	 * for good when it is refused, the installed discovery's plugins keep the roots they were judged under, so a
	 * projection over them (a preview's candidate check) still finds them.
	 */
	adopt(discovery: Discovery): void;
};

/** A discovery listed under a root that moved before its judgement: refused, to be listed again. */
export class RootMoved extends Error {
	constructor(root: string) {
		super(`pi-roam: the plugin root at ${root} moved while its plugins were listed: apply again`);
		this.name = "RootMoved";
	}
}

/** What the root set is made of: every path real already but the owner's roots, as the Pi names them. */
export type RootSetInput = {
	readonly policy: PluginPolicy;
	readonly shipped: readonly ShippedRoot[];
	/** Whether the shipped roots are an installed release's: listed once, never watched. */
	readonly installed: boolean;
	/** A test server's own roots (`plugins: [dir]`); none in production. */
	readonly tested: readonly string[];
	/** `PiDirs.plugins`: the Pi's own, then the family's (`--dir`: its own only); a test server's `userRoot`. */
	readonly ownRoots: readonly string[];
	/** The sources root (`<data>/plugin-sources`), whose links the sources' list names. */
	readonly sourcesRoot: string;
	/** The sources' list as it is now: right after every install, removal and flip since the start. */
	readonly links: () => LinkedSources;
};

/** The owner's plugin roots `plugins` (`PiDirs.plugins`) the device policy `policy` lets load: all, or none. */
export function ownRootsOf(policy: PluginPolicy, plugins: readonly string[]): readonly string[] {
	return policy.ownFolder.on ? plugins : [];
}

/** The root set for `input.policy`: synchronous, so it is made before the sources' start steps, which discover over it. */
export function rootSetOf(input: RootSetInput): RootSet {
	const { policy, links } = input;
	const given: { readonly path: string; readonly kind: RootKind }[] = [];
	// Each root's kind by its path, then by its real path: as the installed discovery's judgement found it (`installed`),
	// with the last judged discovery's (`latest`) over it (`kinds`: what every lookup reads), whatever was adopted since,
	// so a judgement under way (an Apply's, while a worker's first set adopts the discovery before it) finds its own. A
	// judgement refused never replaces `installed`, so the installed discovery's plugins keep their roots until another
	// is installed.
	const byPath = new Map<string, RootKind>();
	let kinds: ReadonlyMap<string, RootKind> = byPath;
	let installed: ReadonlyMap<string, RootKind> = byPath;
	let latest: ReadonlyMap<string, RootKind> = byPath;
	// Each judged discovery's roots, by the discovery: another judged meanwhile (a worker's first set discovering again
	// while an Apply builds) never takes the place of one installed but not adopted yet. Dropped with the discovery.
	const judged = new WeakMap<Discovery, ReadonlyMap<string, RootKind>>();
	const roots: SetRoot[] = [];
	const add = (root: SetRoot, kind: RootKind) => {
		roots.push(root);
		given.push({ path: root.path, kind });
		byPath.set(root.path, kind);
	};
	for (const { path, only } of input.shipped) {
		const root: SetRoot = { path, origin: "earendil", required: true, ...(only === undefined ? {} : { only }) };
		add(input.installed ? { ...root, installed: true } : root, { kind: "shipped" });
	}
	const adminOrigin = policy.sources.origin;
	if (adminOrigin !== undefined) {
		for (const { spec, label, folder } of policy.sources.specs) {
			if (spec.kind !== "dir" || folder !== "repositories") continue;
			const source = { kind: "admin", source: label, origin: adminOrigin } as const;
			add({ path: spec.path, origin: "installed", required: true }, { kind: "source", source });
		}
	}
	add({ path: input.sourcesRoot, origin: "per_plugin", required: false }, { kind: "sources" });
	for (const path of input.tested) add({ path, origin: "yours", required: true }, { kind: "source", source: TESTED });
	ownRootsOf(policy, input.ownRoots).forEach((root, at) => {
		// The Pi's own root first, then the family's: in one stack, the Pi's own copy of a name shadows the shared one.
		const layer = at === 0 ? "own" : "shared";
		const source: PluginSource = { kind: "own_folder", root };
		add({ path: root, origin: "yours", required: false, layer, stack: "owner" }, { kind: "source", source });
	});
	const kindOf = (root: string): RootKind => {
		const kind = kinds.get(root);
		if (kind === undefined) throw new Error(`pi-roam: ${root} is no plugin root of this start: restart the Pi`);
		return kind;
	};
	const linked = (link: string): PluginSource => {
		const entry = links().byLink(link);
		return entry === undefined ? { kind: "owner", source: link } : entrySource(entry, adminOrigin);
	};
	// Every root resolved again, by its real path; refuses a root at another root's folder of another sort.
	const resolved = async (): Promise<{ readonly paths: readonly string[]; readonly now: Map<string, RootKind> }> => {
		// A root that isn't there keeps its path: nothing of it is listed until it is made.
		const resolved = await Promise.all(given.map(({ path }) => realpath(path).catch(() => path)));
		const now = new Map<string, RootKind>();
		const pathOf = new Map<string, string>();
		resolved.forEach((real, at) => {
			const { path, kind } = given[at]!;
			const earlier = now.get(real);
			if (earlier === undefined) {
				now.set(real, kind);
				pathOf.set(real, path);
				return;
			}
			// The owner's two roots at one folder are one stack's: the Pi's own (the earlier) shadows the shared one.
			if (!(ownFolder(earlier) && ownFolder(kind))) throw sameFolder(path, pathOf.get(real)!);
		});
		return { paths: resolved, now };
	};
	return {
		roots,
		originOf(plugin) {
			const kind = kindOf(plugin.root);
			if (kind.kind === "shipped") return "earendil";
			if (kind.kind === "source") return kind.source.kind === "admin" ? "installed" : "yours";
			return links().byLink(linkOf(plugin))?.origin ?? "yours";
		},
		sourceOf(plugin) {
			const kind = kindOf(plugin.root);
			if (kind.kind === "shipped") return SHIPPED;
			if (kind.kind === "source") return kind.source;
			return linked(linkOf(plugin));
		},
		linkedOf(plugin) {
			return kindOf(plugin.root).kind === "sources" ? links().byLink(linkOf(plugin)) : undefined;
		},
		problemSource(problem) {
			const kind = kinds.get(problem.root);
			if (kind === undefined) return undefined;
			if (kind.kind === "shipped") return SHIPPED;
			if (kind.kind === "source") return kind.source;
			return problem.entry === undefined ? undefined : linked(problem.entry);
		},
		async resolve() {
			const { paths, now } = await resolved();
			installed = now;
			kinds = now;
			return paths;
		},
		async judging(discovery) {
			const { paths, now } = await resolved();
			const listed = [
				...discovery.plugins.map(({ root }) => root),
				...discovery.shadowed.map(({ plugin }) => plugin.root),
				...discovery.problems.map(({ root }) => root),
			];
			const moved = listed.find((root) => !now.has(root));
			if (moved !== undefined) throw new RootMoved(moved);
			judged.set(discovery, now);
			latest = now;
			kinds = new Map([...installed, ...now]);
			return paths;
		},
		adopt(discovery) {
			const roots = judged.get(discovery);
			if (roots === undefined) return;
			installed = roots;
			kinds = roots === latest ? roots : new Map([...roots, ...latest]);
		},
		expectedAdmin() {
			if (adminOrigin === undefined) return [];
			return links()
				.sources.filter((entry) => entry.layer === "admin")
				.map((entry) => ({ entry: entry.link, source: entry.label, origin: adminOrigin }));
		},
	};
}

/** What a root is to the set: shipped, the sources root (each plugin by its link), or a root of one source. */
type RootKind =
	| { readonly kind: "shipped" }
	| { readonly kind: "sources" }
	| { readonly kind: "source"; readonly source: PluginSource };

const SHIPPED: PluginSource = { kind: "shipped" };

const TESTED: PluginSource = { kind: "tested" };

/** A plugin's link in the sources root: its Chord name's first segment (`git-suite-…/polls` → `git-suite-…`). */
function linkOf(plugin: Plugin): string {
	const slash = plugin.name.indexOf("/");
	return slash === -1 ? plugin.name : plugin.name.slice(0, slash);
}

/** Whether `kind` is one of the owner's plugin roots. */
function ownFolder(kind: RootKind): boolean {
	return kind.kind === "source" && kind.source.kind === "own_folder";
}

/** The refusal of root `path`, the same folder as the earlier root `earlier`. */
function sameFolder(path: string, earlier: string): UntrustedFolder {
	return new UntrustedFolder(
		path,
		`it is the same folder as the plugin root ${earlier}: point it at a folder of its own`,
	);
}

/** The source of a listed entry: the admin's (with where its field was set) or an owner's. */
function entrySource(entry: LinkedSource, adminOrigin: ConfigSource | undefined): PluginSource {
	// An admin entry is listed only from the policy's sources, so their field's origin is set.
	if (entry.layer === "admin" && adminOrigin !== undefined) {
		return { kind: "admin", source: entry.label, origin: adminOrigin };
	}
	return { kind: "owner", source: entry.label };
}
