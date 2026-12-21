// The start's plugin-source steps before any plugin runs (target §21, "Plugin sources"; base.md "Plugin sources"):
// each record's pending intent judged against the effective list first, then the sources root made to match what may
// run (`convergeLinks`), and the startup commit's record changes computed, which the base writes once its store is
// served, before the sweep. Nothing here reaches the network.

import { type Artifact, epochNow, type PluginSourceKey } from "@earendil-works/pi-roam/v1";
import type { SourceRecord, SourceRecordBootstrap } from "../selection-store.ts";
import { copyPackage, copyState, wholeAt } from "./disk.ts";
import type { EffectiveSources, SourceView } from "./effective.ts";
import { runningColumns, runningOf, targetColumns, targetOf, withoutRevision } from "./records.ts";

/** A change of a record the startup commit makes: its new columns (the rest kept), or its deletion. */
export type StartupChange =
	| {
			readonly kind: "promote";
			readonly source: PluginSourceKey;
			/** The pending target linked now: it becomes the running artifact, its copy (none: a folder) the running copy. */
			readonly running: Artifact;
			readonly copy: string | undefined;
	  }
	| {
			readonly kind: "recover";
			readonly source: PluginSourceKey;
			/** A pending target whose copy is gone (a restore): kept as the target, fetched exactly after the start. */
	  }
	| { readonly kind: "supersede"; readonly source: PluginSourceKey }
	| { readonly kind: "delete"; readonly source: PluginSourceKey };

/** What the start does with the sources: the links to make, the folders gone, and the startup commit's changes. */
export type StartPlan = {
	/** Each source link's name and its target (a copy's repository, or a folder source's folder). */
	readonly links: ReadonlyMap<string, string>;
	/** Folder sources whose folder is gone: no link, listed `missing`. */
	readonly missing: readonly PluginSourceKey[];
	readonly changes: readonly StartupChange[];
};

/**
 * The plan for `list` (its records' pending intents judged first): a standing pending install whose target copy is
 * complete is linked (the startup commit makes it the running artifact), unless that copy failed to load at an earlier
 * start (what ran serves, the install stays pending); one whose copy is gone becomes exact recovery
 * of that target, the running artifact serving meanwhile where it may; one whose layer or request changed is
 * superseded; a standing pending removal, and any record no layer lists, is unlinked and deleted. Every other source is
 * linked to what may run. `copies` is the copies folder.
 */
export async function planStart(list: EffectiveSources, copies: string): Promise<StartPlan> {
	const links = new Map<string, string>();
	const missing: PluginSourceKey[] = [];
	const changes: StartupChange[] = [];
	for (const source of list.sources) {
		const { record } = source;
		if (record?.pending === "install") {
			if (!standing(source, record)) changes.push({ kind: "supersede", source: source.source });
			else {
				const target = targetOf(record);
				const targetCopy = record.targetCopy;
				const linked = target === undefined ? undefined : await wholeAt(target, targetCopy, source.source, copies);
				// A target whose copy failed to load at an earlier start is not linked again: what ran serves, the update
				// stays pending for Retry.
				if (linked !== undefined && targetCopy !== undefined && (await loadFailed(copies, targetCopy))) {
					const running = runTarget(source, record, copies);
					if (running !== undefined) links.set(source.link, running);
					continue;
				}
				if (target !== undefined && linked !== undefined) {
					links.set(source.link, linked);
					changes.push({ kind: "promote", source: source.source, running: target, copy: targetCopy });
					continue;
				}
				changes.push({ kind: "recover", source: source.source });
			}
		}
		if (record?.pending === "remove") changes.push({ kind: "supersede", source: source.source });
		const target = runTarget(source, record, copies);
		if (target !== undefined) links.set(source.link, target);
		else if (source.kind === "dir" && source.case === "exact_recovery") missing.push(source.source);
	}
	for (const record of list.dropped) changes.push({ kind: "delete", source: record.source });
	return { links, missing, changes };
}

/** Whether copy `id` is marked as failed to load at an earlier start. */
async function loadFailed(copies: string, id: string): Promise<boolean> {
	const state = await copyState(copies, id);
	return state.kind === "complete" && state.record.loadFailed;
}

/** Whether a record's pending install still stands: its layer and request are the effective ones, and not promoted. */
function standing(source: SourceView, record: SourceRecordBootstrap): boolean {
	return record.layer === source.layer && record.request === source.request;
}

/** Where `source`'s link points when what it runs may run: its running copy's repository, or its folder. */
function runTarget(source: SourceView, record: SourceRecordBootstrap | undefined, copies: string): string | undefined {
	if (source.mayRun === undefined || record === undefined) return undefined;
	if (source.mayRun.kind === "dir") return source.mayRun.path;
	return record.copy === undefined ? undefined : copyPackage(copies, record.copy);
}

/**
 * Whether a record's running copy (a folder source's folder) is there whole, the cases' disk fact: a copy holding
 * exactly its running artifact of its source (`copyHolds`), or the folder. Read once per record at the start.
 */
export async function completeRecords(
	records: readonly SourceRecordBootstrap[],
	copies: string,
): Promise<ReadonlySet<PluginSourceKey>> {
	const complete = new Set<PluginSourceKey>();
	for (const record of records) {
		const running = runningOf(record);
		if (running !== undefined && (await wholeAt(running, record.copy, record.source, copies)) !== undefined)
			complete.add(record.source);
	}
	return complete;
}

/** A record as the startup commit leaves it for `change`. */
export function startupRecord(
	record: SourceRecord,
	change: Exclude<StartupChange, { kind: "delete" }>,
): Omit<SourceRecord, "revision"> {
	const base = withoutRevision(record);
	switch (change.kind) {
		case "promote":
			return {
				...base,
				...runningColumns(change.running),
				runningRequest: record.request,
				copy: change.copy,
				...targetColumns(undefined),
				targetCopy: undefined,
				pending: "none",
				pendingWhy: undefined,
				publishedAt: epochNow(),
			};
		case "recover":
			return { ...base, targetCopy: undefined, pending: "none", pendingWhy: undefined };
		case "supersede":
			// A superseded install drops its target; a superseded removal (a file's copy stopped, its key listed again or
			// still the app's) keeps the record's target: an exact approval, never cleared by the removal's end.
			return record.pending === "remove"
				? { ...base, pending: "none", pendingWhy: undefined }
				: { ...base, ...targetColumns(undefined), targetCopy: undefined, pending: "none", pendingWhy: undefined };
	}
}
