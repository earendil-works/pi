// The workspaces' lines as `Workspace.info` shows them (target §8): a line's name, kind, parent, Opens with, its two
// defaults and its row's facts (when last touched, what it asks of its viewers, its summary in its kind's summary in
// use), followed per workspace by the holds of it. Read from the World's line cache: a commit changing a held line
// tells its holders in that commit (one keyed lookup per changed line), and a kind whose summary in use changed tells
// the holders of its workspaces; a line nobody holds costs nothing.

import {
	ATTENTION,
	bool,
	type CachedChange,
	type Context,
	EpochMs,
	type FollowAttachment,
	type FollowObserver,
	KindName,
	nul,
	obj,
	oneOf,
	type Static,
	str,
	union,
	type ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Caches, WorkspaceLine } from "./caches.ts";
import { RowSummary } from "./contract.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";
import type { SummaryReads } from "./summaries.ts";
import { NO_PARENT } from "./tables.ts";

/**
 * A workspace's line as `Workspace.info` shows it: its name, workspace kind and parent (`null`: Pi), the view it opens
 * with (`null`: none), whether things and people from above show there by default, and its row's facts.
 */
export const LineInfo = obj({
	name: str(),
	kind: KindName,
	parent: union([WorkspaceId, nul()]),
	view: union([str<ViewId>(), nul()]),
	showsThings: bool(),
	showsPeople: bool(),
	touchedAt: EpochMs,
	attention: oneOf(...ATTENTION),
	summary: RowSummary,
});

/** A workspace's line as `Workspace.info` shows it (see `LineInfo`). */
export type LineInfo = Static<typeof LineInfo>;

/** One hold following a line: its observer, and what it told last. */
type Watcher = { readonly observer: FollowObserver<unknown>; last: LineInfo | null };

/** The followed lines of one World (see the file's head). */
export class LineInfos {
	readonly #c: Caches;
	readonly #summaries: SummaryReads;
	readonly #context: Context;
	readonly #watchers = new Map<WorkspaceId, Set<Watcher>>();

	constructor(c: Caches, summaries: SummaryReads, context: Context) {
		this.#c = c;
		this.#summaries = summaries;
		this.#context = context;
	}

	/** Attaches `observer` to `workspace`'s line: answers it now (`null`: no live workspace), tells each change. */
	attach(workspace: WorkspaceId, observer: FollowObserver<unknown>): FollowAttachment<LineInfo | null> {
		const watcher: Watcher = { observer, last: this.#infoOf(workspace) };
		addTo(this.#watchers, workspace, watcher);
		return { value: watcher.last, detach: () => removeFrom(this.#watchers, workspace, watcher) };
	}

	/** Tells the holders of each line `lines` changed in what it shows (a commit's, inside its publication). */
	apply(lines: readonly CachedChange<WorkspaceLine>[]): void {
		if (this.#watchers.size === 0) return;
		for (const { before, after } of lines) {
			if (before !== undefined && after !== undefined && sameInfo(before, after)) continue;
			this.#tell(after?.workspace ?? before!.workspace);
		}
	}

	/** The summaries in use of `kinds` changed: the holders of their workspaces told their summaries anew. */
	resummarized(kinds: readonly KindName[]): void {
		if (kinds.length === 0) return;
		for (const workspace of [...this.#watchers.keys()]) {
			const kind = this.#c.workspaces.get({ workspace })?.kind;
			if (kind !== undefined && kinds.includes(kind)) this.#tell(workspace);
		}
	}

	/** Ends every holder `failed` with `error` (the World closed: they attach to the next one). */
	close(error: unknown): void {
		const watchers = [...this.#watchers.values()].flatMap((each) => [...each]);
		this.#watchers.clear();
		for (const { observer } of watchers) observer.end({ kind: "failed", error });
	}

	/** Tells `workspace`'s holders its line now. */
	#tell(workspace: WorkspaceId): void {
		const watchers = this.#watchers.get(workspace);
		if (watchers === undefined) return;
		const info = this.#infoOf(workspace);
		for (const watcher of watchers) {
			watcher.last = info;
			watcher.observer.advance({ kind: "value", value: info, ops: [["r", info]], retired: false }, this.#context);
		}
	}

	/** `workspace`'s line as `Workspace.info` shows it now, or `null`. */
	#infoOf(workspace: WorkspaceId): LineInfo | null {
		const line = this.#c.workspaces.get({ workspace });
		if (line === undefined) return null;
		return {
			name: line.name,
			kind: line.kind,
			parent: line.parent === NO_PARENT ? null : line.parent,
			// The line keeps "" for none (`setView` with "" clears it).
			view: line.view === "" ? null : line.view,
			showsThings: line.showsThings,
			showsPeople: line.showsPeople,
			touchedAt: line.touchedAt,
			attention: line.attention as LineInfo["attention"],
			// A summary in its shape is the stored JSON (or its kind's migration of it), checked at its write.
			summary: this.#summaries.summaryOf(line, this.#context) as RowSummary,
		};
	}
}

/** Whether a line's change leaves what `Workspace.info` shows of it as it was. */
function sameInfo(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.name === after.name &&
		before.kind === after.kind &&
		before.parent === after.parent &&
		before.view === after.view &&
		before.showsThings === after.showsThings &&
		before.showsPeople === after.showsPeople &&
		before.touchedAt === after.touchedAt &&
		before.attention === after.attention &&
		before.summary === after.summary &&
		before.summaryVersion === after.summaryVersion
	);
}
