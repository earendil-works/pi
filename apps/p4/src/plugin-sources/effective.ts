// The effective list of plugin sources (target §21, "Plugin sources"): the admin's sources, the Pi's `pi.json`
// `plugins.sources` and the app's own list, merged by key (admin over file over app), each source with its record's
// case: current, exact recovery of its running artifact, a changed request to resolve, the app's approved artifact
// back after the file dropped it, or dropped. One answer for a plugin's source: `byLink`, by its link's name.

import { dirname } from "node:path";
import type { Artifact, PluginSourceKey, SourceLayer } from "@earendil-works/p4/v1";
import { admitsSource, type PluginPolicy } from "../plugin-policy.ts";
import type { AppSourceBootstrap, SourceRecordBootstrap } from "../selection-store.ts";
import { approvedOf, runningOf, sameArtifact, targetOf } from "./records.ts";
import { parseSource, requestOf, type SourceSpec, sourceKey, sourceLabel, symlinkName } from "./source.ts";

/** What the start's source steps take from the device policy: its sources and its admission of a source by key. */
export type SourcesStartInput = {
	readonly admin: readonly SourceSpec[];
	admits(key: PluginSourceKey): boolean;
};

/**
 * The sources' input of device policy `policy`: its sources but its folders of repositories (each a plugin root of its
 * own in the root set, never also linked), and `admitsSource` as the gate on an owner's source.
 */
export function sourcesInput(policy: PluginPolicy): SourcesStartInput {
	return {
		admin: policy.sources.specs.filter(({ folder }) => folder !== "repositories").map(({ spec }) => spec),
		admits: (key) => admitsSource(policy, key).kind === "admitted",
	};
}

/**
 * The Pi file's `plugins.sources` as its layer reads now: its entries (a trust boundary: text from a file) with the file
 * they came from (a relative folder resolves from its folder); no file; or a file that can't be read, with the value
 * last read while there was one (nothing about the file's sources changes without one).
 */
export type FileSources =
	| ({ readonly kind: "read"; readonly generation: number } & FileRead)
	| { readonly kind: "absent"; readonly generation: number }
	| { readonly kind: "unreadable"; readonly generation: number; readonly held: FileRead | undefined };

/**
 * What a read of the file lists: its entries, the file they came from, and each folder entry's real path by its
 * written absolute one (`placeSource`, taken with the read; a folder that isn't there has none).
 */
export type FileRead = {
	readonly file: string;
	readonly entries: readonly unknown[];
	readonly places: ReadonlyMap<string, string>;
};

/**
 * What a source's record says must happen (target §21): it runs what it should (`current`); its running artifact is
 * fetched again exactly (`exact_recovery`: a restore, a crash); its request changed and is resolved (`changed`, a new
 * source too); the app's approved artifact comes back exactly (`unshadowed`); no layer lists it (`dropped`).
 */
export type SourceCase = "current" | "exact_recovery" | "changed" | "unshadowed" | "dropped";

/** One entry of the effective list: what the start, the root set and the selection read per source. */
export type EffectiveSource = {
	/** The source link's name: its plugins' Chord names' first segment. */
	readonly link: string;
	readonly source: PluginSourceKey;
	readonly label: string;
	readonly layer: SourceLayer;
	readonly kind: "npm" | "git" | "dir";
	/** Where its plugins come from: the admin's and npm or git sources are installed; an owner's folder is theirs. */
	readonly origin: "installed" | "yours";
	readonly admitted: boolean;
};

/** One source as the base keeps it: its entry, where it is listed, its record and its case. */
export type SourceView = EffectiveSource & {
	readonly spec: SourceSpec;
	/** Its effective request, lossless. */
	readonly request: string;
	/** The file listing it (the admin's or the Pi's), and the `pi.json` generation of a file entry. */
	readonly listedIn: string | undefined;
	readonly generation: number | undefined;
	/** The weaker layers listing it too. */
	readonly shadows: readonly SourceLayer[];
	readonly pinned: boolean;
	readonly record: SourceRecordBootstrap | undefined;
	/** The app's approved artifact, when the app lists it. */
	readonly approved: Artifact | undefined;
	readonly case: SourceCase;
	/** The artifact to fetch exactly, when the case names one (the running, the target, the approved). */
	readonly wanted: Artifact | undefined;
	/** The artifact that may run now: the record's running one, unless promoted to the admin's or its copy is gone. */
	readonly mayRun: Artifact | undefined;
};

/** A `pi.json` entry the list leaves out, and why (value-free: its label, never its text). */
export type FileEntryProblem = { readonly index: number; readonly label: string; readonly why: string };

/**
 * The effective list: its sources, the records no layer lists, the file's entries (each by its index, the key it
 * listed) and those left out, and `byLink`.
 */
export type EffectiveSources = {
	readonly root: string;
	readonly sources: readonly SourceView[];
	readonly dropped: readonly SourceRecordBootstrap[];
	readonly fileEntries: readonly { readonly index: number; readonly source: PluginSourceKey }[];
	readonly fileProblems: readonly FileEntryProblem[];
	/** The entry behind a link name (a plugin's Chord name's first segment). */
	byLink(link: string): SourceView | undefined;
};

/** Facts of the disk the cases depend on: whether a record's running copy (or a folder source's folder) is complete. */
export type SourceDisk = { complete(record: SourceRecordBootstrap): boolean };

/**
 * The effective list now: the admin's sources, the Pi file's, the app's rows, merged by key (admin over file over app),
 * with each source's record and case. `root` is the sources root, `home` for labels.
 */
export function effectiveSources(
	input: SourcesStartInput,
	file: FileSources,
	app: readonly AppSourceBootstrap[],
	records: readonly SourceRecordBootstrap[],
	disk: SourceDisk,
	root: string,
	home: string,
): EffectiveSources {
	type Listed = { spec: SourceSpec; layer: SourceLayer; listedIn: string | undefined; generation: number | undefined };
	const layers = new Map<PluginSourceKey, Listed[]>();
	const list = (entry: Listed) => {
		const key = sourceKey(entry.spec);
		const listed = layers.get(key) ?? [];
		if (listed.some((each) => each.layer === entry.layer)) return false;
		listed.push(entry);
		layers.set(key, listed);
		return true;
	};
	for (const spec of input.admin) list({ spec, layer: "admin", listedIn: undefined, generation: undefined });
	const fileProblems: FileEntryProblem[] = [];
	const fileEntries: { index: number; source: PluginSourceKey }[] = [];
	const read = file.kind === "read" ? file : file.kind === "unreadable" ? file.held : undefined;
	if (read !== undefined) {
		read.entries.forEach((entry, index) => {
			const parsed = typeof entry === "string" ? parseSource(entry, dirname(read.file)) : undefined;
			const spec =
				parsed?.kind === "dir"
					? { kind: "dir" as const, path: read.places.get(parsed.path) ?? parsed.path }
					: parsed;
			if (spec === undefined || spec.kind === "refused") {
				// Never the refusal's text: it may quote the entry, and an entry may hold a credential.
				fileProblems.push({ index, label: "invalid source", why: NOT_A_SOURCE });
				return;
			}
			if (!list({ spec, layer: "file", listedIn: read.file, generation: file.generation })) {
				fileProblems.push({ index, label: sourceLabel(spec, home), why: "listed twice" });
				return;
			}
			fileEntries.push({ index, source: sourceKey(spec) });
		});
	} else if (file.kind === "unreadable") {
		// A file that can't be read and was never read whole says nothing of its sources: they stay as recorded.
		for (const record of records) {
			if (record.layer !== "file") continue;
			const spec = parseSource(record.request, undefined);
			// A stored request was written by `requestOf`: it parses.
			if (spec.kind !== "refused") list({ spec, layer: "file", listedIn: undefined, generation: file.generation });
		}
	}
	const apps = new Map(app.map((row) => [row.source, row]));
	for (const row of app) {
		const spec = parseSource(row.request, undefined);
		// A stored request was written by `requestOf`: it parses.
		if (spec.kind !== "refused") list({ spec, layer: "app", listedIn: undefined, generation: undefined });
	}
	const byKey = new Map(records.map((record) => [record.source, record]));
	const sources: SourceView[] = [];
	for (const [key, listed] of layers) {
		const [winner] = listed.sort((a, b) => LAYER_ORDER.indexOf(a.layer) - LAYER_ORDER.indexOf(b.layer));
		// Every key in the map has an entry.
		const top = winner as Listed;
		const row = apps.get(key);
		sources.push(
			view(
				key,
				top,
				listed.slice(1).map((each) => each.layer),
				byKey.get(key),
				row === undefined ? undefined : approvedOf(row),
				input.admits(key),
				disk,
				home,
			),
		);
	}
	const dropped = records.filter((record) => !layers.has(record.source));
	const links = new Map(sources.map((source) => [source.link, source]));
	return { root, sources, dropped, fileEntries, fileProblems, byLink: (link) => links.get(link) };
}

/** What a `pi.json` entry that is no source is reported with. */
const NOT_A_SOURCE = "no plugin source: write npm:<package>, git:<host>/<path>, a git URL or a folder";

/** The layers, strongest first. */
const LAYER_ORDER: readonly SourceLayer[] = ["admin", "file", "app"];

/** A source's view: its entry, its record and its case. */
function view(
	source: PluginSourceKey,
	listed: { spec: SourceSpec; layer: SourceLayer; listedIn: string | undefined; generation: number | undefined },
	shadows: readonly SourceLayer[],
	record: SourceRecordBootstrap | undefined,
	approved: Artifact | undefined,
	admitted: boolean,
	disk: SourceDisk,
	home: string,
): SourceView {
	const { spec, layer } = listed;
	const request = requestOf(spec);
	const running = record === undefined ? undefined : runningOf(record);
	// An owner's install never serves as the admin's.
	const promoted = record !== undefined && layer === "admin" && record.layer !== "admin";
	const complete = record !== undefined && running !== undefined && disk.complete(record);
	const { kind, wanted } = caseOf(layer, request, record, running, complete, promoted, approved);
	// The file's copy stops once the file dropped the key: only the app's approved artifact runs for the app.
	const stopped =
		kind === "unshadowed" && (running === undefined || wanted === undefined || !sameArtifact(running, wanted));
	const mayRun = !promoted && complete && !stopped ? running : undefined;
	return {
		link: symlinkName(source),
		source,
		label: sourceLabel(spec, home),
		layer,
		kind: spec.kind,
		origin: layer !== "admin" && spec.kind === "dir" ? "yours" : "installed",
		admitted: layer === "admin" || admitted,
		spec,
		request,
		listedIn: listed.listedIn,
		generation: listed.generation,
		shadows,
		pinned: pinnedSpec(spec, running),
		record,
		approved,
		case: kind,
		wanted,
		mayRun,
	};
}

/** A source's case and the artifact it names to fetch exactly (target §21, "the record"). */
function caseOf(
	layer: SourceLayer,
	request: string,
	record: SourceRecordBootstrap | undefined,
	running: Artifact | undefined,
	complete: boolean,
	promoted: boolean,
	approved: Artifact | undefined,
): { readonly kind: SourceCase; readonly wanted: Artifact | undefined } {
	if (record === undefined)
		return approved === undefined ? { kind: "changed", wanted: undefined } : { kind: "unshadowed", wanted: approved };
	// The file dropped a key the app lists: the app's approved artifact comes back exactly, never resolved again.
	if (layer === "app" && record.layer === "file" && approved !== undefined) {
		return { kind: "unshadowed", wanted: approved };
	}
	// An owner's install never serves as the admin's; another layer's record is a changed request of this layer's.
	if (promoted || record.layer !== layer) return { kind: "changed", wanted: undefined };
	// A committed target for this request (a restored pending update, a failed flip) is fetched exactly, never a newer
	// one, whatever runs meanwhile.
	const target = record.request === request ? targetOf(record) : undefined;
	if (target !== undefined) return { kind: "exact_recovery", wanted: target };
	if (record.runningRequest !== request || running === undefined) return { kind: "changed", wanted: undefined };
	return complete ? { kind: "current", wanted: undefined } : { kind: "exact_recovery", wanted: running };
}

/**
 * Whether `spec` is pinned: an npm version, a git tag or commit; a range, a dist-tag, a branch and HEAD follow. A git
 * ref written alone is a tag or a branch as it resolved (`running`'s ref).
 */
export function pinnedSpec(spec: SourceSpec, running: Artifact | undefined): boolean {
	if (spec.kind === "npm") return spec.want.kind === "version";
	if (spec.kind === "dir") return false;
	if (spec.want.kind === "ref") return running?.kind === "git" && running.ref.kind === "tag";
	return spec.want.kind === "tag" || spec.want.kind === "commit";
}
