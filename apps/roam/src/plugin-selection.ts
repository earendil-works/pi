// Pi Roam's judgement of the plugins discovery found (plugins.md §1, "The manifest" and "Names"): each folder's
// `plugin.json` and maker are read through the shared reader (`plugin-files.ts`), then judged at once by the rules, in
// order: a single file, no manifest, a bad manifest, a reserved name, the Pi's own copy over the shared one
// (shadowed), a name another folder claims, a maker naming another plugin, any other bad field; else chosen.
//
// Nobody takes a name silently: a folder whose manifest can't be read now keeps the name its last readable manifest
// gave, in this process, while the same folder (its real path, its root) is found; so a half-saved manifest never hands
// its name to another folder. The memory holds the folders of the last judgement only.

import { realpath } from "node:fs/promises";
import type { Context } from "@earendil-works/chord/context";
import type { Discovery, Plugin } from "@earendil-works/chord/plugins";
import {
	type PluginName,
	type PluginOrigin,
	type PluginPath,
	type PluginRow,
	type PluginSwitch,
	type PluginVerdict,
	shadowedInStack,
	type UnshownWhy,
} from "@earendil-works/pi-roam/v1";
import { type PluginLocation, pluginLocation, readPluginFile, statPluginFile } from "./plugin-files.ts";
import {
	type FullManifest,
	type MakerName,
	type ManifestRead,
	pluginTsName,
	quoted,
	readManifest,
	reservedName,
	shownManifest,
} from "./plugin-manifest.ts";

/**
 * A plugin root as Pi Roam configured it: its real path, where its plugins come from (`per_plugin`: the plugin sources'
 * root, each plugin's by its link), whether it is required as a whole (the shipped root, a test's tested root), its
 * layer when it is one of the two owner roots (the Pi's own, the shared one every Pi of the machine loads: the Pi's own
 * copy of a name shadows the shared one), and whether it is installed (a release's own plugins: changed only by an
 * upgrade, which restarts, so its files are read once).
 */
export type SelectionRoot = {
	readonly path: string;
	readonly origin: PluginOrigin | "per_plugin";
	readonly required: boolean;
	readonly layer: OwnerLayer | undefined;
	readonly installed: boolean;
};

/** A plugin's root as its judgement reads it: where the plugin comes from, whether its root is required, its layer. */
export type CandidateRoot = {
	readonly origin: PluginOrigin;
	readonly required: boolean;
	readonly layer: OwnerLayer | undefined;
};

/** Which of the two owner roots: the Pi's own, or the shared one. */
export type OwnerLayer = "own" | "shared";

/** A plugin as read, before any judgement: Chord's record, its root's facts, its files as the reader found them. */
export type CandidateRead = {
	readonly plugin: Plugin;
	readonly root: CandidateRoot;
	readonly manifest:
		| ManifestRead
		| { readonly kind: "missing" }
		| { readonly kind: "unshown"; readonly why: UnshownWhy };
	readonly maker: MakerName | { readonly kind: "missing" } | { readonly kind: "too_large" };
	/** The name its last readable manifest gave in this process (while its folder is found), if any. */
	readonly lastClaim: PluginName | undefined;
	readonly docs: { readonly readme: boolean; readonly changelog: boolean };
};

/** A candidate judged: its manifest (`null`: none read whole), the manifest's warnings, the verdict, the name it claims. */
export type FolderVerdict = {
	readonly candidate: CandidateRead;
	readonly manifest: FullManifest | null;
	readonly warnings: readonly string[];
	readonly verdict: PluginVerdict;
	/**
	 * The name it claims (its manifest's, or its last readable one's): what no other folder takes meanwhile; none for a
	 * copy the reserved rule refuses.
	 */
	readonly claim: PluginName | undefined;
};

/** One discovery judged: its rows, in Chord's order, and where each plugin's files are. */
export type SelectionSnapshot = {
	readonly discovery: Discovery;
	readonly verdicts: readonly FolderVerdict[];
	readonly rows: readonly PluginRow[];
	readonly locations: ReadonlyMap<Plugin, PluginLocation>;
};

/**
 * Reads and judges each discovery's plugins; keeps the folders' last claims of the judgement whose discovery Chord
 * installed (`adopt`), never of one it refused or one a cancelled call finished late.
 */
export class PluginSelection {
	readonly #roots: readonly SelectionRoot[];
	readonly #originOf: (plugin: Plugin) => PluginOrigin;
	readonly #piRoamVersion: string;
	/** Each folder's last readable name, by its root and real path: only the folders of the last judgement adopted. */
	#claims: ReadonlyMap<string, PluginName> = new Map();
	/**
	 * An installed root's plugins as read, by Chord's record of each: Chord lists an installed root once and keeps its
	 * records, whose files change only by an upgrade (a restart), so they are read once; gone with the records.
	 */
	readonly #installedReads = new WeakMap<Plugin, InstalledRead>();

	/**
	 * Over Pi Roam's configured `roots` (any order), `originOf` the origin of a plugin of the sources' root (by its
	 * link), with `piRoamVersion` the shipped plugins' version.
	 */
	constructor(roots: readonly SelectionRoot[], originOf: (plugin: Plugin) => PluginOrigin, piRoamVersion: string) {
		this.#roots = roots;
		this.#originOf = originOf;
		this.#piRoamVersion = piRoamVersion;
	}

	/**
	 * Reads every plugin of `discovery` and every copy it shadowed (`READS_AT_ONCE` folders at a time, each one file at a
	 * time, in discovery's order) and judges them all, each folder's last claim the adopted judgement's. `real`: the
	 * configured roots' real paths now, in their order, when the caller resolved them already. Rejects when the process
	 * is out of descriptors (nothing is judged then).
	 */
	async judge(discovery: Discovery, context: Context, real?: readonly string[]): Promise<SelectionSnapshot> {
		// The configured roots' real paths, once per judgement: a root made since (an owner's first plugin) matches then.
		const roots =
			real === undefined
				? await Promise.all(
						this.#roots.map(async (root) => ({
							...root,
							path: await realpath(root.path).catch(() => root.path),
						})),
					)
				: this.#roots.map((root, at) => ({ ...root, path: real[at]! }));
		const locations = new Map<Plugin, PluginLocation>();
		const read = (plugin: Plugin) => this.#candidate(plugin, roots, locations, context);
		const candidates = await inTurns(discovery.plugins, read);
		// The copies Chord shadowed in a stack (the same Chord name in a more specific root): read for their rows only,
		// never claimants of a name.
		const shadowed = await inTurns(discovery.shadowed, async ({ plugin, by }) =>
			shadowedVerdict(await read(plugin), by, candidates),
		);
		const verdicts = [...judgeFolders(candidates), ...shadowed];
		return { discovery, verdicts, rows: verdicts.map(rowOf), locations };
	}

	/** `plugin` as read, its location kept in `locations`: its root among the configured `roots`, its files, its claim. */
	async #candidate(
		plugin: Plugin,
		roots: readonly SelectionRoot[],
		locations: Map<Plugin, PluginLocation>,
		context: Context,
	): Promise<CandidateRead> {
		// A plugin under no configured root is someone's own, never taken for shipped.
		const configured = roots.find(({ path }) => path === plugin.root);
		const root: CandidateRoot & Pick<SelectionRoot, "installed"> =
			configured === undefined
				? UNKNOWN_ROOT
				: {
						...configured,
						origin: configured.origin === "per_plugin" ? this.#originOf(plugin) : configured.origin,
					};
		let read = root.installed ? this.#installedReads.get(plugin) : undefined;
		if (read === undefined) {
			const location = await pluginLocation(plugin);
			read = { location, files: await this.#read(location, root, context) };
			if (root.installed) this.#installedReads.set(plugin, read);
		}
		locations.set(plugin, read.location);
		return { plugin, root, ...read.files, lastClaim: this.#claims.get(folderKey(plugin.root, plugin.dir)) };
	}

	/** Takes `snapshot`'s claims as each folder's last: its discovery is the one Chord installed. */
	adopt(snapshot: SelectionSnapshot): void {
		const claims = new Map<string, PluginName>();
		for (const { candidate, claim } of snapshot.verdicts)
			if (claim !== undefined) claims.set(folderKey(candidate.plugin.root, candidate.plugin.dir), claim);
		this.#claims = claims;
	}

	/** The files read at `location` from `root`: its manifest, its maker's name, its README's and CHANGELOG's presence. */
	async #read(location: PluginLocation, root: Pick<CandidateRoot, "origin">, context: Context): Promise<FilesRead> {
		// One file at a time: a folder's reads hold one descriptor (`inTurns` bounds the folders).
		const manifest = await readPluginFile(location, { kind: "manifest" }, context);
		const maker = await readPluginFile(location, { kind: "maker" }, context);
		const readme = await statPluginFile(location, { kind: "readme" }, context);
		const changelog = await statPluginFile(location, { kind: "changelog" }, context);
		return {
			manifest:
				manifest.kind === "text"
					? readManifest(manifest.text, root.origin, this.#piRoamVersion)
					: manifest.kind === "none"
						? MISSING
						: { kind: "unshown", why: manifest.why },
			maker:
				maker.kind === "text"
					? pluginTsName(maker.text)
					: maker.kind === "unshown" && maker.why === "too_large"
						? MAKER_TOO_LARGE
						: MISSING,
			docs: { readme: readme.kind === "file", changelog: changelog.kind === "file" },
		};
	}
}

/**
 * How many folders a judgement reads at once, each holding one descriptor at a time: Chord's own content reads take
 * eight, so a root of many plugins never opens a file per plugin at once.
 */
const READS_AT_ONCE = 8;

/**
 * `each` over `items`, `READS_AT_ONCE` at a time, the answers in the items' order; the first rejection rejects it (no
 * item starts after it).
 */
async function inTurns<T, R>(items: readonly T[], each: (item: T) => Promise<R>): Promise<R[]> {
	const answers: R[] = [];
	let next = 0;
	let failed = false;
	const turn = async () => {
		while (!failed && next < items.length) {
			const at = next++;
			try {
				answers[at] = await each(items[at]!);
			} catch (error) {
				failed = true;
				throw error;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(READS_AT_ONCE, items.length) }, turn));
	return answers;
}

/** A folder's files as read: what a candidate holds but its plugin, root and last claim. */
type FilesRead = Pick<CandidateRead, "manifest" | "maker" | "docs">;

/** An installed plugin as read once: where its files are, and what they hold. */
type InstalledRead = { readonly location: PluginLocation; readonly files: FilesRead };

/** No file there: one value. */
const MISSING = { kind: "missing" } as const;

/** A maker past its bound: one value. */
const MAKER_TOO_LARGE = { kind: "too_large" } as const;

/** A root Pi Roam didn't configure: someone's own, not required, no layer, not installed. */
const UNKNOWN_ROOT: CandidateRoot & Pick<SelectionRoot, "installed"> = {
	origin: "yours",
	required: false,
	layer: undefined,
	installed: false,
};

/** A folder as one key: its root's and its own real path (the claims', the applied record's names). */
export function folderKey(root: string, dir: string): string {
	return `${root}\0${dir}`;
}

/**
 * The rules over every candidate at once (the file's head): each one's verdict, manifest and warnings, in the
 * candidates' order. Pure: the same answer for the same input.
 */
export function judgeFolders(candidates: readonly CandidateRead[]): FolderVerdict[] {
	const claims = candidates.map(claimOf);
	// The name each folder contends for: its claim unless the reserved rule refuses it. A copy the reserved rule refuses
	// contends for nothing: it holds no name, here, in the rows' index or as run.
	const contending = candidates.map((candidate, at) => {
		const claim = claims[at];
		return claim === undefined || reservedRefused(candidate, claim) ? undefined : claim;
	});
	const contenders = new Map<PluginName, number[]>();
	candidates.forEach((_candidate, at) => {
		const claim = contending[at];
		if (claim === undefined) return;
		const holders = contenders.get(claim);
		if (holders === undefined) contenders.set(claim, [at]);
		else holders.push(at);
	});
	const shadowedBy = new Map<number, number>();
	const duplicates = new Map<number, number[]>();
	for (const holders of contenders.values()) {
		// The Pi's own copies shadow the shared ones; every other pair of claimants is a duplicate.
		const own = holders.filter((at) => candidates[at]!.root.layer === "own");
		const rest = own.length === 0 ? holders : holders.filter((at) => candidates[at]!.root.layer !== "shared");
		if (own.length > 0)
			for (const at of holders) if (candidates[at]!.root.layer === "shared") shadowedBy.set(at, own[0]!);
		if (rest.length > 1) for (const at of rest) duplicates.set(at, rest);
	}
	return candidates.map((candidate, at) => ({
		candidate,
		...verdictOf(candidate, claims[at], contending[at], at, shadowedBy, duplicates, candidates),
		claim: contending[at],
	}));
}

/** The name `candidate` claims: its manifest's (read or refused for another field), else its last readable one. */
function claimOf(candidate: CandidateRead): PluginName | undefined {
	const { manifest } = candidate;
	if (manifest.kind === "read") return manifest.manifest.name;
	if (manifest.kind === "refused" && manifest.name !== undefined) return manifest.name;
	return candidate.lastClaim;
}

/**
 * Whether the reserved rule refuses `candidate`'s `claim`: a name under `pi` or `earendil` outside Pi Roam's shipped
 * plugins.
 */
function reservedRefused(candidate: CandidateRead, claim: PluginName): boolean {
	return candidate.root.origin !== "earendil" && reservedName(claim);
}

/**
 * One candidate's verdict by the rules, in order, with its manifest and warnings: `claim` the name it claims,
 * `contending` that name unless the reserved rule refuses it.
 */
function verdictOf(
	candidate: CandidateRead,
	claim: PluginName | undefined,
	contending: PluginName | undefined,
	at: number,
	shadowedBy: ReadonlyMap<number, number>,
	duplicates: ReadonlyMap<number, readonly number[]>,
	candidates: readonly CandidateRead[],
): Pick<FolderVerdict, "manifest" | "warnings" | "verdict"> {
	const { manifest, plugin } = candidate;
	if (plugin.layout === "file") return refusedFor("a plugin needs a folder with plugin.json", NOTHING_READ);
	if (manifest.kind === "missing")
		return refusedFor("no plugin.json: every plugin folder needs one (name, title, description)", NOTHING_READ);
	if (manifest.kind === "unshown") return refusedFor(`plugin.json: ${UNSHOWN_WORDS[manifest.why]}`, NOTHING_READ);
	if (manifest.kind === "refused" && manifest.name === undefined) return refusedFor(manifest.error, NOTHING_READ);
	// The manifest gave a name: the name rules judge before its other fields.
	const name = claim!;
	// What was read of the manifest: a refusal keeps it (and its warnings) for the row.
	const shown: ReadManifest =
		manifest.kind === "read" ? { manifest: manifest.manifest, warnings: manifest.warnings } : NOTHING_READ;
	if (contending === undefined)
		return refusedFor(
			`plugin.json: ${quoted(name)} is reserved for Pi Roam's shipped plugins: name it after yourself (acme.${lastPart(name)})`,
			shown,
		);
	const winner = shadowedBy.get(at);
	if (winner !== undefined) {
		const by = candidates[winner]!.plugin;
		return {
			...shown,
			verdict: { kind: "shadowed", by: { kind: "row", plugin: by.name as PluginPath, root: by.root } },
		};
	}
	const others = duplicates.get(at);
	if (others !== undefined) {
		const other = candidates[others.find((each) => each !== at)!]!.plugin.dir;
		return refusedFor(
			`plugin.json: ${quoted(name)} is also claimed by ${other}: remove or rename one of them`,
			shown,
		);
	}
	const { maker } = candidate;
	if (maker.kind === "too_large") return refusedFor("plugin.ts: larger than 16 KiB", shown);
	if (maker.kind === "name" && maker.name !== name)
		return refusedFor(
			`plugin.ts names ${quoted(maker.name)}, plugin.json ${quoted(name)}: make them the same`,
			shown,
		);
	if (manifest.kind === "refused") return refusedFor(manifest.error, NOTHING_READ);
	return { ...shown, verdict: CHOSEN };
}

/**
 * A copy Chord shadowed (`discovery.shadowed`): its manifest as read, shown, and shadowed by the folder at `by` (a
 * candidate's real path: that row; else a broken folder, a discovery problem, not linked). Where both manifests read,
 * a winner naming another plugin is said among its warnings. It claims no name.
 */
function shadowedVerdict(candidate: CandidateRead, by: string, candidates: readonly CandidateRead[]): FolderVerdict {
	const { manifest } = candidate;
	const shown: ReadManifest =
		manifest.kind === "read" ? { manifest: manifest.manifest, warnings: manifest.warnings } : NOTHING_READ;
	const winner = candidates.find(({ plugin }) => plugin.dir === by);
	const named = winner === undefined ? undefined : claimOf(winner);
	const other =
		shown.manifest !== null && named !== undefined && named !== shown.manifest.name
			? [`shadowed by ${by}, which is another plugin: ${quoted(named)}`]
			: [];
	return {
		candidate,
		manifest: shown.manifest,
		warnings: [...shown.warnings, ...other],
		verdict: {
			kind: "shadowed",
			by:
				winner === undefined
					? { kind: "problem", path: by }
					: { kind: "row", plugin: winner.plugin.name as PluginPath, root: winner.plugin.root },
		},
		claim: undefined,
	};
}

/**
 * Whether `row` is a copy Chord shadowed in a stack (`discovery.shadowed`: never handed to the selection's hook, so no
 * choice of Chord's names it), not one rule 5a shadowed by its manifest's name.
 */
export function shadowedByChord(row: Pick<PluginRow, "plugin" | "verdict">): boolean {
	const { verdict } = row;
	return verdict.kind === "shadowed" && shadowedInStack(row.plugin, verdict.by);
}

/** Chosen: one value. */
const CHOSEN: PluginVerdict = { kind: "chosen" };

/** Why an unshown manifest is refused, in words. */
const UNSHOWN_WORDS: Readonly<Record<UnshownWhy, string>> = {
	too_large: "larger than 16 KiB",
	not_utf8: "not UTF-8 text",
	not_a_file: "not a file",
	outside: "outside the plugin's folder",
	unreadable: "can't be read",
};

/** A refusal with `reason`, and the manifest as far as it was read, with its warnings. */
function refusedFor(reason: string, read: ReadManifest): Pick<FolderVerdict, "manifest" | "warnings" | "verdict"> {
	return { ...read, verdict: { kind: "refused", reason } };
}

/** A manifest as far as it was read, with its warnings (`null`: none read whole). */
type ReadManifest = { readonly manifest: FullManifest | null; readonly warnings: readonly string[] };

/** No manifest read: one value. */
const NOTHING_READ: ReadManifest = { manifest: null, warnings: [] };

/** The last dot-separated part of a plugin name: the suggestion's short name. */
function lastPart(name: PluginName): string {
	return name.slice(name.lastIndexOf(".") + 1);
}

/**
 * The row of a judged folder: its Chord record, its root's facts, its manifest and verdict, and its switch before the
 * switches decide: `null` when refused or shadowed, required for a plugin of a required root (the required set while
 * nobody fills its place in the selection's hook), else on by default. The selection's hook replaces a chosen row's
 * with the switch the rule gives it (`src/selection-hook.ts`).
 */
function rowOf({ candidate, manifest, warnings, verdict }: FolderVerdict): PluginRow {
	const { plugin, root, docs } = candidate;
	return {
		// The discovery names the plugins it found: a plugin's Chord name enters Pi Roam here.
		plugin: plugin.name as PluginPath,
		root: plugin.root,
		rootRequired: root.required,
		dir: plugin.dir,
		facets: Object.keys(plugin.facets).sort(),
		origin: root.origin,
		manifest: manifest === null ? null : shownManifest(manifest),
		// Immutable by convention: the row's schema type is a mutable array, and no reader changes it.
		warnings: warnings as string[],
		docs,
		verdict,
		switch: verdict.kind !== "chosen" ? null : root.required ? REQUIRED_BY_BASE : ON_BY_DEFAULT,
	};
}

/** Required by the base: one value. */
const REQUIRED_BY_BASE: PluginSwitch = { kind: "required", why: { kind: "base" } };

/** On by default: one value. */
const ON_BY_DEFAULT: PluginSwitch = { kind: "free", on: true, from: "default" };
