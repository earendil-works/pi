// A plugin source publication's parts (target §21, "Plugin sources"; base.md "Plugin sources"): a change prepared for
// its turn, what committing it writes and does to its link (`plannedChange`, checked against one snapshot of the list),
// and what a failed flip leaves. The base's object (`plugin-sources.ts`) runs them at its turn and flips the links.

import type { Context } from "@earendil-works/chord/context";
import {
	type Artifact,
	type EpochMs,
	epochNow,
	type PluginName,
	type PluginSourceKey,
	type SourceLayer,
	type SourceOutcome,
	shownVersion,
} from "@earendil-works/pi-roam/v1";
import type { SourcePublished } from "@earendil-works/pi-roam/v1/server";
import { sameRequiresFrom } from "../plugin-manifest.ts";
import type { AppSource, SourceRecord } from "../selection-store.ts";
import { copyHolds, copyPackage, linkTarget, wholeAt } from "./disk.ts";
import type { EffectiveSources, SourceView } from "./effective.ts";
import type { StagedInstall } from "./install.ts";
import {
	artifactColumns,
	runningColumns,
	runningOf,
	sameArtifact,
	targetColumns,
	targetOf,
	withoutRevision,
} from "./records.ts";
import type { Staged, StagedPlugin } from "./staging.ts";

/** What planning a change needs of the base: the copies folder, the sources root, admission, the in-turn re-read. */
export type Planning = {
	readonly copies: string;
	readonly root: string;
	admits(source: PluginSourceKey): boolean;
	/** Whether `staged`'s folder or copy reads now as its preview showed it. */
	asPreviewed(staged: Staged, context: Context): Promise<boolean>;
	/** What an install of `staged` may turn on now (its preview's `offered`, as the switches stand now). */
	offeredNow(staged: Staged): readonly PluginName[];
	/** Whether `source` doesn't run for want of a Pi Roam package it was written for. */
	lacksContracts(source: PluginSourceKey): boolean;
};

/**
 * A change of a source: an app source added, a source updated to a staged artifact, an app source removed, or the
 * source made to match the list and its record (`follow`: the live path's and Retry's; with no staged copy: a drop, a
 * pending flip again, or a missing folder back).
 */
export type SourceChange =
	| { readonly kind: "add"; readonly staged: Staged; readonly turnOn: readonly PluginName[] }
	| { readonly kind: "update"; readonly staged: Staged }
	| { readonly kind: "remove"; readonly source: PluginSourceKey; readonly revision: number }
	| {
			readonly kind: "follow";
			readonly source: PluginSourceKey;
			readonly staged: Staged | undefined;
			readonly revision: number;
	  };

/**
 * What holds a submission's changes together: nothing (`each`: one refused or failed leaves the others), or an install
 * (`whole`: all of it or nothing).
 */
export type Batch = { readonly kind: "each" } | { readonly kind: "whole"; readonly install: StagedInstall };

/** A change ready for its turn: its source, label and link. */
export type Prepared = {
	readonly change: SourceChange;
	readonly source: PluginSourceKey;
	readonly label: string;
	readonly link: string;
};

/** A publication's revalidation: the records it read, the generation it is fenced by, the refusals and the rest. */
export type Judged = {
	readonly stored: { readonly app: readonly AppSource[]; readonly records: readonly SourceRecord[] };
	readonly generation: number;
	readonly outcomes: readonly {
		readonly source: PluginSourceKey;
		readonly label: string;
		readonly outcome: SourceOutcome;
	}[];
	readonly passing: readonly Planned[];
};

/** What a publication answers the queue, and whether a restart is needed. */
export type Published = { readonly publication: SourcePublished; readonly restartNeeded: boolean };

/** What a publication does to a source's link. */
export type LinkAction =
	| { readonly kind: "set"; readonly target: string }
	| { readonly kind: "remove" }
	/** Committed as a pending intent the next start makes (Windows: an existing junction changes only then). */
	| { readonly kind: "defer"; readonly pending: "install" | "remove" };

/** What committing a change writes and does. */
export type Planned = {
	readonly kind: "planned";
	readonly source: PluginSourceKey;
	readonly label: string;
	readonly link: string;
	/** The app's row: written, deleted, or left as it is. */
	readonly app:
		| { readonly kind: "put"; readonly row: AppSource }
		| { readonly kind: "delete" }
		| { readonly kind: "keep" };
	readonly record:
		| { readonly kind: "put"; readonly row: Omit<SourceRecord, "revision"> }
		| { readonly kind: "delete" }
		| { readonly kind: "keep" };
	/** The record before the commit: what a failed flip falls back to. */
	readonly before: SourceRecord | undefined;
	readonly outcome: SourceOutcome;
	/** The staged copy or folder it publishes, if any (the candidate check judges its plugins). */
	readonly staged: Staged | undefined;
	readonly action: LinkAction;
	readonly restartNeeded: boolean;
};

/** A change refused at its turn, and why. */
export type Refused = { readonly kind: "refused"; readonly why: string };

/** Why a change waits for a restart (Windows replaces a link only at a start). */
export const RESTART = "restart";

/** A submission whose every change was refused: nothing written, nothing owed. */
export class AllRefused extends Error {
	readonly outcomes: readonly {
		readonly source: PluginSourceKey;
		readonly label: string;
		readonly outcome: SourceOutcome;
	}[];

	constructor(outcomes: AllRefused["outcomes"]) {
		super("pi-roam: every plugin source change was refused");
		this.outcomes = outcomes;
	}
}

/** The changes that make `install`: the source asked for (`turnOn` with it, for a new one), then what it brings along. */
export function installChanges(
	{ asked, from, required }: StagedInstall,
	turnOn: readonly PluginName[],
): SourceChange[] {
	return [
		from === undefined ? { kind: "add", staged: asked, turnOn } : { kind: "update", staged: asked },
		...required.map(
			(each): SourceChange =>
				each.kind === "add"
					? { kind: "add", staged: each.staged, turnOn: [] }
					: { kind: "update", staged: each.staged },
		),
	];
}

/** An install that didn't go through: every source of it `kind`, for the same `why` (nothing of it is installed). */
export function wholeOutcomes({ sources }: StagedInstall, kind: "refused" | "failed", why: string): Judged["outcomes"] {
	const outcome = { kind, why: sources.length === 1 ? why : `${why}; nothing was installed` };
	return sources.map(({ source, label }) => ({ source, label, outcome }));
}

/** What committing `each` writes, checked against `list`; or why it is refused. */
export async function plannedChange(
	each: Prepared,
	list: EffectiveSources,
	stored: { readonly app: readonly AppSource[]; readonly records: readonly SourceRecord[] },
	boundary: SourceRecord["boundary"],
	deferring: boolean,
	pi: Planning,
	own: Context,
): Promise<Planned | Refused> {
	const { change, source, label } = each;
	// What is published is what was previewed: a folder source read again in place, a copy still whole.
	const staged = changeStaged(change);
	if (staged !== undefined && staged.copy === undefined && !(await pi.asPreviewed(staged, own)))
		return refused(`${label}: the source changed since you looked: look it up again`);
	if (staged?.copy !== undefined) {
		if (!(await copyHolds(pi.copies, staged.copy, source, staged.artifact)))
			return refused(`${label}: its copy is gone: look it up again`);
		if (!(await pi.asPreviewed(staged, own)))
			return refused(`${label}: its copy changed since you looked: look it up again`);
	}
	const view = list.sources.find((entry) => entry.source === source);
	const before = stored.records.find((entry) => entry.source === source);
	const now = epochNow();
	switch (change.kind) {
		case "add": {
			const { staged } = change;
			if (view !== undefined) return refused(`${label} is listed already`);
			// The plugins it requires as the preview found them: a switch made since changes what Install offered.
			if (!sameList(pi.offeredNow(staged), staged.offered, (a, b) => a === b))
				return refused(`${label}: the plugins it requires were switched since you looked: look it up again`);
			if (!pi.admits(source)) return refused(`${label}: not allowed by device policy`);
			// Windows: a junction still there (a removal waiting for the start) changes only at the next start.
			if (deferring) return refused(`${label}: its earlier link goes at the next start: restart, then add it`);
			return planned(each, before, {
				app: {
					kind: "put",
					row: { source, request: staged.request, addedAt: now, ...appColumns(staged.artifact) },
				},
				record: { kind: "put", row: installedRecord(source, "app", staged, undefined, now) },
				outcome: { kind: "installed", artifact: staged.artifact },
				staged,
				action: { kind: "set", target: stagedTarget(pi.copies, staged) },
				restartNeeded: false,
			});
		}
		case "update":
		case "follow": {
			if (view === undefined) {
				// Staged for an entry no layer lists any more: stale (its copy goes with the refusal).
				if (staged !== undefined || change.kind === "update" || before === undefined)
					return refused(`${label} is no longer listed: look it up again`);
				// Only a drop made against this very record unlinks it and deletes it.
				if (change.revision !== before.revision)
					return refused(`${label} changed since it was looked at: look it up again`);
				return dropped(each, before, deferring);
			}
			// The record as the change was made against: the staged copy's, and a follow's own revision.
			const revision = before?.revision ?? 0;
			const stale =
				(change.kind === "follow" && change.revision !== revision) ||
				(staged !== undefined && staged.against.revision !== revision);
			if (stale) return refused(`${label} changed since it was looked at: look it up again`);
			if (view.layer !== "admin" && !view.admitted) return refused(`${label}: not allowed by device policy`);
			if (staged === undefined) return await followWithout(each, view, before, deferring, pi);
			if (staged.request !== view.request)
				return refused(`${label}'s request changed since it was looked at: look it up again`);
			// The entry it was staged for, in both directions: a file's entry gone (the app's row back) or come.
			if (staged.against.generation !== view.generation)
				return refused(`${label}: pi.json changed since it was looked at`);
			// A follow makes a source match the list: one that does already takes nothing staged meanwhile, unless it can't
			// run as it is.
			if (change.kind === "follow" && view.case === "current" && !pi.lacksContracts(source))
				return refused(`${label} is current already: nothing to follow`);
			// A case that names its artifact (exact recovery, an unshadowing) takes that one exactly, never a newer.
			if (change.kind === "follow" && view.wanted !== undefined && !sameArtifact(staged.artifact, view.wanted))
				return refused(`${label}: ${shownVersion(view.wanted)} is wanted, not ${shownVersion(staged.artifact)}`);
			const running = before === undefined ? undefined : runningOf(before);
			const app: Planned["app"] =
				view.layer === "app" && view.case !== "unshadowed"
					? {
							kind: "put",
							row: {
								source,
								request: staged.request,
								addedAt: appAddedAt(stored.app, source, now),
								...appColumns(staged.artifact),
							},
						}
					: { kind: "keep" };
			if (deferring && before !== undefined && running !== undefined) {
				// The running junction keeps serving: the new copy is the committed target, in the layer it is for,
				// linked at the next start.
				const row = {
					...withoutRevision(before),
					layer: view.layer,
					request: staged.request,
					...targetColumns(staged.artifact),
					targetCopy: staged.copy,
					pending: "install",
					pendingWhy: RESTART,
				};
				return planned(each, before, {
					app,
					record: { kind: "put", row },
					outcome: { kind: "pending", why: RESTART },
					staged,
					action: { kind: "defer", pending: "install" },
					restartNeeded: true,
				});
			}
			const outcome: SourceOutcome =
				running === undefined
					? { kind: "installed", artifact: staged.artifact }
					: change.kind === "update"
						? { kind: "updated", from: running, to: staged.artifact }
						: { kind: "retried", artifact: staged.artifact };
			const row = {
				...installedRecord(source, view.layer, staged, before, now),
				boundary: boundary ?? before?.boundary ?? [],
			};
			const replacing = running !== undefined && !sameArtifact(running, staged.artifact);
			return planned(each, before, {
				app,
				record: { kind: "put", row },
				outcome,
				staged,
				action: { kind: "set", target: stagedTarget(pi.copies, staged) },
				restartNeeded: replacing && staged.external,
			});
		}
		case "remove": {
			if (view === undefined) return refused(`${label} is no app source`);
			if (view.layer !== "app")
				return refused(
					view.layer === "file"
						? `${label} is listed in pi.json: edit the file`
						: `${label} is required by device policy`,
				);
			if ((before?.revision ?? 0) !== change.revision)
				return refused(`${label} changed since it was looked at: look it up again`);
			const removal = dropped(each, before, deferring);
			return { ...removal, app: { kind: "delete" } };
		}
	}
}

/**
 * A follow with no staged copy: a pending install flipped again (only while it still stands: the record's layer and
 * request the effective ones), or what may run linked again, only as its case names it and only whole (never a copy
 * or folder that is gone). An unshadowed source whose approved artifact isn't fetched stops the file's copy: its
 * record keeps the approved artifact as the exact target. On Windows a link that would change waits for the start.
 */
async function followWithout(
	each: Prepared,
	view: SourceView,
	before: SourceRecord | undefined,
	deferring: boolean,
	pi: Planning,
): Promise<Planned | Refused> {
	const nothing = refused(`${each.label} has nothing fetched to link: retry fetches it`);
	if (before === undefined) return nothing;
	const target = targetOf(before);
	const pending = before.pending === "install" && target !== undefined;
	if (pending && (before.layer !== view.layer || before.request !== view.request))
		return refused(`${each.label}'s pending change no longer stands: look it up again`);
	const artifact = pending ? target : view.mayRun;
	const named = artifact !== undefined && (view.wanted === undefined || sameArtifact(artifact, view.wanted));
	if (artifact === undefined || !named) {
		return view.case === "unshadowed" && view.wanted !== undefined
			? unshadowedStopped(each, view, view.wanted, before, deferring)
			: nothing;
	}
	const copy = pending ? before.targetCopy : before.copy;
	const linked = await wholeAt(artifact, copy, each.source, pi.copies);
	if (linked === undefined) return refused(`${each.label}: ${shownVersion(artifact)} is gone: retry fetches it`);
	if (deferring && (await linkTarget(pi.root, each.link)) !== linked) {
		// The next start links it: a pending install keeps its intent (its reason now the restart); a plain relink writes
		// nothing, the start relinks what may run.
		return planned(each, before, {
			app: { kind: "keep" },
			record: pending ? { kind: "put", row: { ...withoutRevision(before), pendingWhy: RESTART } } : { kind: "keep" },
			outcome: { kind: "pending", why: RESTART },
			staged: undefined,
			action: { kind: "defer", pending: "install" },
			restartNeeded: true,
		});
	}
	const linkedRow = pending
		? {
				...withoutRevision(before),
				...runningColumns(artifact),
				runningRequest: before.request,
				copy,
				...targetColumns(undefined),
				targetCopy: undefined,
				pending: "none",
				pendingWhy: undefined,
			}
		: {
				...withoutRevision(before),
				// The effective layer's record from now: an unshadowing accepts the app's approval already on disk.
				layer: view.layer,
				request: view.request,
				runningRequest: view.case === "unshadowed" ? view.request : before.runningRequest,
				pending: "none",
				pendingWhy: undefined,
			};
	// A failed request that runs now (a Retry of a pending update whose copy failed to load once) is no longer failed: a
	// lost copy of it is recovered, as `installedRecord` says for a staged one.
	const row =
		linkedRow.runningRequest !== undefined && linkedRow.runningRequest === before.failedRequest
			? { ...linkedRow, failedRequest: undefined, failedWhy: undefined }
			: linkedRow;
	return planned(each, before, {
		app: { kind: "keep" },
		record: { kind: "put", row },
		outcome: { kind: "retried", artifact: pending ? artifact : null },
		staged: undefined,
		action: { kind: "set", target: linked },
		restartNeeded: false,
	});
}

/**
 * The file's copy of an unshadowed source stopped while the app's approved artifact (`approved`) isn't fetched: the
 * link removed, the record the app's with nothing running and `approved` as its exact target.
 */
function unshadowedStopped(
	each: Prepared,
	view: SourceView,
	approved: Artifact,
	before: SourceRecord,
	deferring: boolean,
): Planned {
	const row = {
		...withoutRevision(before),
		layer: view.layer,
		request: view.request,
		...runningColumns(undefined),
		runningRequest: undefined,
		copy: undefined,
		...targetColumns(approved),
		targetCopy: undefined,
		pending: deferring ? "remove" : "none",
		pendingWhy: deferring ? RESTART : undefined,
	};
	const why = `the file's copy stopped; ${shownVersion(approved)} is fetched by a retry`;
	return planned(each, before, {
		app: { kind: "keep" },
		record: { kind: "put", row },
		outcome: { kind: "pending", why: deferring ? RESTART : why },
		staged: undefined,
		action: deferring ? { kind: "defer", pending: "remove" } : { kind: "remove" },
		restartNeeded: deferring,
	});
}

/** The source a change is of. */
export function changeSource(change: SourceChange): PluginSourceKey {
	switch (change.kind) {
		case "add":
		case "update":
			return change.staged.source;
		case "remove":
		case "follow":
			return change.source;
	}
}

/** The staged copy or folder a change publishes, if any. */
export function changeStaged(change: SourceChange): Staged | undefined {
	return change.kind === "remove" ? undefined : change.staged;
}

/** Whether two stagings of one folder show the same: its plugins (path, final name, facets, manifest), peers, offers. */
export function samePreview(a: Staged, b: Staged): boolean {
	return (
		samePlugins(a.plugins, b.plugins) &&
		sameList(a.peers, b.peers, (x, y) => x.package === y.package && x.range === y.range) &&
		sameList(a.offered, b.offered, (x, y) => x === y)
	);
}

/** Whether two readings of one repository show the same plugins. */
export function samePlugins(a: readonly StagedPlugin[], b: readonly StagedPlugin[]): boolean {
	return sameList(a, b, samePlugin);
}

/** Whether two staged plugins show the same. */
function samePlugin(a: StagedPlugin, b: StagedPlugin): boolean {
	const [x, y] = [a.manifest, b.manifest];
	return (
		a.path === b.path &&
		a.chordName === b.chordName &&
		sameList(a.facets, b.facets, (f, g) => f === g) &&
		x.name === y.name &&
		x.version === y.version &&
		x.title === y.title &&
		x.description === y.description &&
		x.icon === y.icon &&
		x.default === y.default &&
		sameList(x.requires, y.requires, (f, g) => f === g) &&
		sameRequiresFrom(x, y)
	);
}

/** Whether `a` and `b` hold the same items in the same order, by `same`. */
function sameList<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean {
	return a.length === b.length && a.every((item, index) => same(item, b[index] as T));
}

/** A planned change of `each` over its record `before`. */
function planned(
	each: Prepared,
	before: SourceRecord | undefined,
	parts: Omit<Planned, "kind" | "source" | "label" | "link" | "before">,
): Planned {
	return { kind: "planned", source: each.source, label: each.label, link: each.link, before, ...parts };
}

/** A refusal saying `why`. */
function refused(why: string): Refused {
	return { kind: "refused", why };
}

/**
 * The drop of `each`'s record `before`: unlinked and deleted; on Windows (`deferring`) kept as a pending removal the
 * next start makes, its junction serving until then.
 */
function dropped(each: Prepared, before: SourceRecord | undefined, deferring: boolean): Planned {
	if (deferring && before !== undefined) {
		return planned(each, before, {
			app: { kind: "keep" },
			record: { kind: "put", row: { ...withoutRevision(before), pending: "remove", pendingWhy: RESTART } },
			outcome: { kind: "pending", why: RESTART },
			staged: undefined,
			action: { kind: "defer", pending: "remove" },
			restartNeeded: true,
		});
	}
	return planned(each, before, {
		app: { kind: "keep" },
		record: { kind: "delete" },
		outcome: { kind: "removed" },
		staged: undefined,
		action: { kind: "remove" },
		restartNeeded: false,
	});
}

/**
 * The record a failed flip of `planned` leaves: a removal's record back, marked pending removal; a link that didn't
 * change keeps what ran before as the running artifact (it still serves), the committed one its target, pending.
 */
export function flipFailedRecord(
	planned: Planned,
	committed: SourceRecord | undefined,
	why: string,
): Omit<SourceRecord, "revision"> | undefined {
	const { action, before } = planned;
	if (action.kind === "remove") {
		const record = committed ?? before;
		return record === undefined ? undefined : { ...withoutRevision(record), pending: "remove", pendingWhy: why };
	}
	if (committed === undefined) return undefined;
	// What ran before is the fallback only for the same layer: another layer's copy (a file's, after an unshadowing) was
	// never approved for this one, though its old link couldn't be replaced.
	const fallback = before !== undefined && before.layer === committed.layer ? before : undefined;
	return {
		...withoutRevision(committed),
		...runningColumns(fallback === undefined ? undefined : runningOf(fallback)),
		runningRequest: fallback?.runningRequest,
		copy: fallback?.copy,
		...targetColumns(runningOf(committed)),
		targetCopy: committed.copy,
		pending: "install",
		pendingWhy: why,
	};
}

/** A record of `source` in `layer` running `staged` (its copy, or its folder), its What's new boundary kept. */
export function installedRecord(
	source: PluginSourceKey,
	layer: SourceLayer,
	staged: Staged,
	record: SourceRecord | undefined,
	now: EpochMs,
): Omit<SourceRecord, "revision"> {
	return {
		source,
		layer,
		request: staged.request,
		...runningColumns(staged.artifact),
		runningRequest: staged.request,
		copy: staged.copy,
		...targetColumns(undefined),
		targetCopy: undefined,
		pending: "none",
		pendingWhy: undefined,
		// A failed request that runs now (a Retry, an update to it) is no longer failed: a lost copy of it is recovered.
		...(record?.failedRequest === staged.request
			? { failedRequest: undefined, failedWhy: undefined }
			: { failedRequest: record?.failedRequest, failedWhy: record?.failedWhy }),
		publishedAt: now,
		boundary: record?.boundary ?? [],
	};
}

/** The app row's artifact columns for `artifact`. */
function appColumns(artifact: Artifact) {
	const { kind, ...rest } = artifactColumns(artifact);
	return { artifactKind: kind, ...rest };
}

/** When the app first added `source` (now for a new one). */
function appAddedAt(app: readonly AppSource[], source: PluginSourceKey, now: EpochMs): EpochMs {
	return app.find((row) => row.source === source)?.addedAt ?? now;
}

/** Where a staged source's link points: its copy's repository, or its folder. */
function stagedTarget(copies: string, staged: Staged): string {
	switch (staged.artifact.kind) {
		case "dir":
			return staged.artifact.path;
		case "npm":
		case "git":
			// A fetched artifact is always staged into a copy (`staging.ts` `newCopy`).
			return copyPackage(copies, staged.copy as string);
	}
}

/** The app's rows after `passing` committed. */
export function mergeApp(before: readonly AppSource[], passing: readonly Planned[]): AppSource[] {
	const byKey = new Map(before.map((row) => [row.source, row]));
	for (const { app, source } of passing) {
		if (app.kind === "delete") byKey.delete(source);
		if (app.kind === "put") byKey.set(source, app.row);
	}
	return [...byKey.values()];
}
