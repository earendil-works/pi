// The artifacts of the plugin sources' tables as columns and back: `sources` stores the app's approved artifact,
// `source-records` a running one and a target, each a group of scalar columns (read below Chord at the start, so no
// JSON), its kind column the fact that the group is set.

import type { Artifact, PluginSourceKey } from "@earendil-works/pi-roam/v1";
import type { AppSourceBootstrap, SourceRecord, SourceRecordBootstrap } from "../selection-store.ts";

/** One artifact's columns, unprefixed: its kind, and the columns of each kind (the others absent). */
export type ArtifactColumns = {
	readonly kind: "npm" | "git" | "dir";
	readonly npmName: string | undefined;
	readonly version: string | undefined;
	readonly url: string | undefined;
	readonly refKind: "branch" | "tag" | "head" | "commit" | undefined;
	readonly refName: string | undefined;
	readonly commit: string | undefined;
	readonly path: string | undefined;
};

/** `artifact` as columns. */
export function artifactColumns(artifact: Artifact): ArtifactColumns {
	const none = { npmName: undefined, version: undefined, url: undefined, refKind: undefined, refName: undefined };
	switch (artifact.kind) {
		case "npm":
			return {
				...none,
				kind: "npm",
				npmName: artifact.name,
				version: artifact.version,
				commit: undefined,
				path: undefined,
			};
		case "git":
			return {
				...none,
				kind: "git",
				url: artifact.url,
				refKind: artifact.ref.kind,
				refName: artifact.ref.kind === "branch" || artifact.ref.kind === "tag" ? artifact.ref.name : undefined,
				commit: artifact.commit,
				path: undefined,
			};
		case "dir":
			return { ...none, kind: "dir", commit: undefined, path: artifact.path };
	}
}

/**
 * The artifact `columns` hold. The rows come from the store, each checked at its read (`readSelectionStore`) or written
 * by `artifactColumns`: a kind's columns are present.
 */
export function artifactOf(columns: ArtifactColumns): Artifact {
	// The casts: a kind's columns are present (checked at the read, or written by `artifactColumns`).
	switch (columns.kind) {
		case "npm":
			return { kind: "npm", name: columns.npmName as string, version: columns.version as string };
		case "git": {
			const kind = columns.refKind as NonNullable<ArtifactColumns["refKind"]>;
			const ref = kind === "branch" || kind === "tag" ? { kind, name: columns.refName as string } : { kind };
			return { kind: "git", url: columns.url as string, ref, commit: columns.commit as string };
		}
		case "dir":
			return { kind: "dir", path: columns.path as string };
	}
}

/** The artifact the owner approved for an app source. */
export function approvedOf(app: AppSourceBootstrap): Artifact {
	return artifactOf({
		kind: app.artifactKind as ArtifactColumns["kind"],
		npmName: app.npmName,
		version: app.version,
		url: app.url,
		refKind: app.refKind as ArtifactColumns["refKind"],
		refName: app.refName,
		commit: app.commit,
		path: app.path,
	});
}

/** The running artifact of a record, if one is set. */
export function runningOf(record: SourceRecordBootstrap): Artifact | undefined {
	if (record.runningKind === undefined) return undefined;
	return artifactOf({
		kind: record.runningKind as ArtifactColumns["kind"],
		npmName: record.runningNpmName,
		version: record.runningVersion,
		url: record.runningUrl,
		refKind: record.runningRefKind as ArtifactColumns["refKind"],
		refName: record.runningRefName,
		commit: record.runningCommit,
		path: record.runningPath,
	});
}

/** The target of a record (the exact artifact a retry fetches), if one is set. */
export function targetOf(record: SourceRecordBootstrap): Artifact | undefined {
	if (record.targetKind === undefined) return undefined;
	return artifactOf({
		kind: record.targetKind as ArtifactColumns["kind"],
		npmName: record.targetNpmName,
		version: record.targetVersion,
		url: record.targetUrl,
		refKind: record.targetRefKind as ArtifactColumns["refKind"],
		refName: record.targetRefName,
		commit: record.targetCommit,
		path: record.targetPath,
	});
}

/** The running columns of a record for `artifact` (all absent for none). */
export function runningColumns(artifact: Artifact | undefined) {
	const columns = artifact === undefined ? undefined : artifactColumns(artifact);
	return {
		runningKind: columns?.kind,
		runningNpmName: columns?.npmName,
		runningVersion: columns?.version,
		runningUrl: columns?.url,
		runningRefKind: columns?.refKind,
		runningRefName: columns?.refName,
		runningCommit: columns?.commit,
		runningPath: columns?.path,
	};
}

/** The target columns of a record for `artifact` (all absent for none). */
export function targetColumns(artifact: Artifact | undefined) {
	const columns = artifact === undefined ? undefined : artifactColumns(artifact);
	return {
		targetKind: columns?.kind,
		targetNpmName: columns?.npmName,
		targetVersion: columns?.version,
		targetUrl: columns?.url,
		targetRefKind: columns?.refKind,
		targetRefName: columns?.refName,
		targetCommit: columns?.commit,
		targetPath: columns?.path,
	};
}

/** Whether two artifacts are the same thing installed (field by field). */
export function sameArtifact(a: Artifact, b: Artifact): boolean {
	switch (a.kind) {
		case "npm":
			return b.kind === "npm" && a.name === b.name && a.version === b.version;
		case "git":
			return b.kind === "git" && a.url === b.url && a.commit === b.commit && sameRef(a.ref, b.ref);
		case "dir":
			return b.kind === "dir" && a.path === b.path;
	}
}

/** Whether two git artifacts' refs are the same: their kinds, and a branch's or tag's name. */
function sameRef(a: Extract<Artifact, { kind: "git" }>["ref"], b: Extract<Artifact, { kind: "git" }>["ref"]): boolean {
	if (a.kind === "branch" || a.kind === "tag") return b.kind === a.kind && b.name === a.name;
	return b.kind === a.kind;
}

/** `record` without its revision (a publication raises it). */
export function withoutRevision(record: SourceRecord): Omit<SourceRecord, "revision"> {
	const { revision: _revision, ...rest } = record;
	return rest;
}

/** `before` with `written` replacing its rows by key, `removed` dropped. */
export function mergeRecords(
	before: readonly SourceRecord[],
	written: readonly SourceRecord[],
	removed: readonly PluginSourceKey[],
): SourceRecord[] {
	const byKey = new Map(before.map((record) => [record.source, record]));
	for (const source of removed) byKey.delete(source);
	for (const record of written) byKey.set(record.source, record);
	return [...byKey.values()];
}
