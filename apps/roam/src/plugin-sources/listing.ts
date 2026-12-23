// The plugin sources as the base lists them (target §21, "Plugin sources"; base.md "Plugin sources"): one row per
// source with how it stands (ready, missing, failed for the inputs it was tried with, needs another Pi Roam,
// dependencies changed), the records no layer lists as dropped rows, and the reports of `pi.json`'s entries.

import type { Artifact, EpochMs, PluginName, PluginSourceKey, SourceLayer } from "@earendil-works/pi-roam/v1";
import type { ConfigEntryReport } from "../config/config-file.ts";
import type { SourceRecord, SourceRecordBootstrap } from "../selection-store.ts";
import type { EffectiveSources, SourceCase, SourceView } from "./effective.ts";
import { runningOf } from "./records.ts";
import { parseSource, sourceLabel, symlinkName } from "./source.ts";

/**
 * How a listed source stands now: ready, its folder gone (`missing`), its last staging or submission for these inputs
 * failed (`failed`, in memory: a later attempt for the same inputs waits for Retry, changed inputs or the next start),
 * its copy's Pi Roam peer range not met by this Pi Roam (`needs_pi_roam`, with the Pi Roam that runs), or a folder
 * source whose dependencies changed (`deps_changed`: the author runs `npm install` in its folder, then Applies, which
 * accepts that install once npm's lockfile shows it; `next: "restart"` once an Apply found a `chord.external` package
 * there installed at another version than this server loaded, which only a restart loads anew).
 */
export type ListedState =
	| { readonly kind: "ready" }
	| { readonly kind: "missing" }
	| {
			readonly kind: "failed";
			readonly why: string;
			readonly at: EpochMs;
			readonly inputs: {
				readonly request: string;
				readonly layer: SourceLayer;
				readonly generation: number | null;
				readonly revision: number;
			};
	  }
	| { readonly kind: "needs_pi_roam"; readonly range: string; readonly runs: string }
	| { readonly kind: "deps_changed"; readonly next: "apply" | "restart" };

/** What a failed attempt was tried with: a later one with other inputs tries again. */
export type FailedInputs = Extract<ListedState, { kind: "failed" }>["inputs"];

/** One source as the base lists it (one per key), with what the live path needs; no secret in it. */
export type ListedSource = {
	readonly source: PluginSourceKey;
	readonly label: string;
	/** The effective request: lossless, secret-free. */
	readonly request: string;
	readonly layer: SourceLayer;
	/** The file listing it (the admin's or the Pi's), and a file entry's `pi.json` generation. */
	readonly listedIn: string | null;
	readonly generation: number | null;
	readonly shadows: readonly SourceLayer[];
	readonly pinned: boolean;
	readonly admitted: boolean;
	readonly case: SourceCase;
	readonly running: Artifact | null;
	/** The artifact to fetch exactly when the case names one, else null (resolved at the fetch). */
	readonly wanted: Artifact | null;
	readonly pending: { readonly kind: "install" | "remove"; readonly why: string } | null;
	/** The record's revision (0: no record yet). */
	readonly revision: number;
	readonly boundary: readonly { readonly plugin: PluginName; readonly version: string }[];
	/** The source link's name. */
	readonly repository: string;
	readonly state: ListedState;
};

/**
 * The effective list, and the Pi file's `updateChecks` (with the file setting it). `starting` until the startup commit
 * and the sweep are done, then `ready`, a new one at every change.
 */
export type SourcesListing =
	| { readonly kind: "starting" }
	| {
			readonly kind: "ready";
			readonly sources: readonly ListedSource[];
			readonly updateChecks: { readonly value: boolean; readonly setIn: string } | null;
	  };

/**
 * What the rows take besides the list: this Pi Roam, each source's failure, unmet Pi Roam range, the install marks, the
 * home.
 */
export type ListingFacts = {
	/** The Pi Roam that runs, which a `needs_pi_roam` source's range doesn't admit. */
	readonly version: string;
	readonly failed: ReadonlyMap<PluginSourceKey, Extract<ListedState, { kind: "failed" }>>;
	readonly needsPiRoam: ReadonlyMap<PluginSourceKey, string>;
	/** The plugins marked for install, and those of them whose install only a restart loads (`PluginMarks`). */
	readonly installMarks: { readonly install: readonly string[]; readonly restart: readonly string[] };
	readonly home: string;
};

/** The listed rows of `list`: each source, then each record no layer lists. */
export function listedSources(list: EffectiveSources, facts: ListingFacts): ListedSource[] {
	return [
		...list.sources.map((view) => listed(view, facts)),
		...list.dropped.map((record) => droppedListed(record, facts)),
	];
}

/** One source as listed. */
function listed(view: SourceView, facts: ListingFacts): ListedSource {
	const record = view.record;
	return {
		source: view.source,
		label: view.label,
		request: view.request,
		layer: view.layer,
		listedIn: view.listedIn ?? null,
		generation: view.generation ?? null,
		shadows: view.shadows,
		pinned: view.pinned,
		admitted: view.admitted,
		case: view.case,
		// What may run now: a copy gone, promoted or stopped by an unshadowing runs nothing.
		running: view.mayRun ?? null,
		wanted: view.wanted ?? null,
		pending: record === undefined ? null : pendingOf(record),
		revision: record?.revision ?? 0,
		boundary: record === undefined ? [] : boundaryOf(record),
		repository: view.link,
		state: stateOf(view, facts),
	};
}

/** A record no layer lists any more, as listed (`dropped`) until a `follow` unlinks it and deletes the record. */
function droppedListed(record: SourceRecord | SourceRecordBootstrap, facts: ListingFacts): ListedSource {
	const spec = parseSource(record.request, undefined);
	const failed = facts.failed.get(record.source);
	return {
		source: record.source,
		label: spec.kind === "refused" ? record.source : sourceLabel(spec, facts.home),
		request: record.request,
		layer: layerOf(record),
		listedIn: null,
		generation: null,
		shadows: [],
		pinned: false,
		admitted: true,
		case: "dropped",
		running: runningOf(record) ?? null,
		wanted: null,
		pending: pendingOf(record),
		revision: record.revision,
		boundary: boundaryOf(record),
		repository: symlinkName(record.source),
		state: failed !== undefined && sameInputs(failed.inputs, droppedInputs(record)) ? failed : { kind: "ready" },
	};
}

/** How `view` stands now (see `ListedState`). */
function stateOf(view: SourceView, facts: ListingFacts): ListedState {
	const failed = facts.failed.get(view.source);
	if (failed !== undefined && sameInputs(failed.inputs, viewInputs(view))) return failed;
	const range = facts.needsPiRoam.get(view.source);
	if (range !== undefined && view.mayRun !== undefined) return { kind: "needs_pi_roam", range, runs: facts.version };
	if (view.kind === "dir" && view.case === "exact_recovery") return { kind: "missing" };
	const marked =
		view.kind === "dir"
			? facts.installMarks.install.filter((name) => name === view.link || name.startsWith(`${view.link}/`))
			: [];
	if (marked.length === 0) return { kind: "ready" };
	const restart = marked.some((name) => facts.installMarks.restart.includes(name));
	return { kind: "deps_changed", next: restart ? "restart" : "apply" };
}

/** Whether two attempts were tried with the same inputs. */
export function sameInputs(a: FailedInputs, b: FailedInputs): boolean {
	return a.request === b.request && a.layer === b.layer && a.generation === b.generation && a.revision === b.revision;
}

/** The inputs a listed source is tried with now. */
export function viewInputs(view: SourceView): FailedInputs {
	return {
		request: view.request,
		layer: view.layer,
		generation: view.generation ?? null,
		revision: view.record?.revision ?? 0,
	};
}

/** The inputs a dropped record is tried with now (unlinked by a follow). */
export function droppedInputs(record: SourceRecordBootstrap): FailedInputs {
	return { request: record.request, layer: layerOf(record), generation: null, revision: record.revision };
}

/** The report of `pi.json` entry `index`, listed as `view`. */
export function entryReport(
	index: number,
	view: SourceView,
	failed: Extract<ListedState, { kind: "failed" }> | undefined,
): ConfigEntryReport {
	const at = `/plugins/sources/${index}`;
	if (view.layer === "admin")
		return {
			at,
			layer: "pi",
			status: "not-applied",
			text: `${view.label}: listed by device policy: its entry applies, not this one`,
		};
	if (!view.admitted)
		return { at, layer: "pi", status: "not-applied", text: `${view.label}: not allowed by device policy` };
	if (view.case === "current") return { at, layer: "pi", status: "applied", text: view.label };
	if (view.mayRun !== undefined)
		return { at, layer: "pi", status: "held", text: `${view.label}: the previous copy runs` };
	return {
		at,
		layer: "pi",
		status: failed === undefined ? "waiting" : "not-applied",
		text: failed === undefined ? `${view.label}: installing` : failed.why,
	};
}

// The stored cells below are checked where they enter (`readSelectionStore` checks each against its set; the store
// writes only those): their types are the table's text columns.

/** A record's layer. */
function layerOf(record: SourceRecordBootstrap): SourceLayer {
	return record.layer as SourceLayer;
}

/** A record's pending intent and why, or null. */
function pendingOf(record: SourceRecordBootstrap): ListedSource["pending"] {
	return record.pending === "none"
		? null
		: { kind: record.pending as "install" | "remove", why: record.pendingWhy ?? "" };
}

/**
 * A record's What's new boundary. The start's bootstrap rows lack it, but nothing is listed before the startup commit
 * read every row whole, so a listed record always has its column.
 */
function boundaryOf(record: SourceRecordBootstrap | SourceRecord): SourceRecord["boundary"] & {} {
	return (record as Partial<SourceRecord>).boundary ?? [];
}
