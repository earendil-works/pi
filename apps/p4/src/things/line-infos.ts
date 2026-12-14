// The workspaces' lines as `Workspace` shows them (target §8), followed per workspace by the holds of it, in two parts
// over the same cached line: `info`'s (a line's name, kind, parent, Opens with and its two defaults) and `activity`'s
// (its row's facts: when last touched, what it asks of its viewers, its summary in its kind's summary in use). Each
// part tells its followers only a change of what it shows: a turn's facts tell no follower of `info`, a rename no
// follower of `activity`. Read from the World's line cache: a commit changing a held line tells its holders in that
// commit (one keyed lookup per changed line and part), and a kind whose summary in use changed tells the followers of
// its workspaces' activity; a line nobody holds costs nothing.

import {
	bool,
	type CachedChange,
	type Context,
	type FollowAttachment,
	type FollowObserver,
	type JsonValue,
	KindName,
	nul,
	obj,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Caches, WorkspaceLine } from "./caches.ts";
import { OpensWith, type RowSummary } from "./contract.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";
import type { SummaryReads } from "./summaries.ts";
import { NO_PARENT, opensWithOf } from "./tables.ts";
import type { WorkspaceActivity } from "./workspace.ts";
import { sameValue } from "./world-rows.ts";

/**
 * A workspace's line as `Workspace.info` shows it: its name, workspace kind and parent (`null`: Pi), what it opens
 * with (a view or an app, `null`: none), whether things from above show there by default and whether it is Private.
 */
export const LineInfo = obj({
	name: str(),
	kind: KindName,
	parent: union([WorkspaceId, nul()]),
	opensWith: OpensWith,
	showsThings: bool(),
	private: bool(),
});

/** A workspace's line as `Workspace.info` shows it (see `LineInfo`). */
export type LineInfo = Static<typeof LineInfo>;

/** The followed lines of one World, by part (see the file's head). */
export class LineInfos {
	readonly #c: Caches;
	readonly #info: LineFollows<LineInfo>;
	readonly #activity: LineFollows<WorkspaceActivity>;

	constructor(c: Caches, summaries: SummaryReads, context: Context) {
		this.#c = c;
		this.#info = new LineFollows(c, infoOf, sameInfo, context);
		this.#activity = new LineFollows(c, (line) => activityOf(line, summaries, context), sameActivity, context);
	}

	/** Attaches `observer` to `workspace`'s line as `info` shows it: answers it now (`null`: none), tells each change. */
	attachInfo(workspace: WorkspaceId, observer: FollowObserver<unknown>): FollowAttachment<LineInfo | null> {
		return this.#info.attach(workspace, observer);
	}

	/** Attaches `observer` to `workspace`'s row facts: answers them now (`null`: no line), tells each change. */
	attachActivity(
		workspace: WorkspaceId,
		observer: FollowObserver<unknown>,
	): FollowAttachment<WorkspaceActivity | null> {
		return this.#activity.attach(workspace, observer);
	}

	/** Tells the followers of each line `lines` changed in what their part shows (a commit's, inside its publication). */
	apply(lines: readonly CachedChange<WorkspaceLine>[]): void {
		this.#info.apply(lines);
		this.#activity.apply(lines);
	}

	/** The summaries in use of `kinds` changed: the followers of their workspaces' activity told it anew. */
	resummarized(kinds: readonly KindName[]): void {
		if (kinds.length === 0) return;
		this.#activity.tellWhere((workspace) => {
			const kind = this.#c.workspaces.get({ workspace })?.kind;
			return kind !== undefined && kinds.includes(kind);
		});
	}

	/** Ends every follower `failed` with `error` (the World closed: they attach to the next one). */
	close(error: unknown): void {
		this.#info.close(error);
		this.#activity.close(error);
	}
}

/** One follower of a line's part: its observer, and what it told last. */
type Watcher<T extends JsonValue> = { readonly observer: FollowObserver<unknown>; last: T | null };

/** The followers of one part of the lines: `project` makes what it shows of a line, `same` says a change left it. */
class LineFollows<T extends JsonValue> {
	readonly #c: Caches;
	readonly #project: (line: WorkspaceLine) => T;
	readonly #same: (before: WorkspaceLine, after: WorkspaceLine) => boolean;
	readonly #context: Context;
	readonly #watchers = new Map<WorkspaceId, Set<Watcher<T>>>();

	constructor(
		c: Caches,
		project: (line: WorkspaceLine) => T,
		same: (before: WorkspaceLine, after: WorkspaceLine) => boolean,
		context: Context,
	) {
		this.#c = c;
		this.#project = project;
		this.#same = same;
		this.#context = context;
	}

	/** Attaches `observer` to `workspace`'s part: answers it now (`null`: no live workspace), tells each change. */
	attach(workspace: WorkspaceId, observer: FollowObserver<unknown>): FollowAttachment<T | null> {
		const watcher: Watcher<T> = { observer, last: this.#shown(workspace) };
		addTo(this.#watchers, workspace, watcher);
		return { value: watcher.last, detach: () => removeFrom(this.#watchers, workspace, watcher) };
	}

	/**
	 * Tells the followers of each line `lines` changed in what this part shows; a line nobody follows is not compared (a
	 * subtree move changes every line below it).
	 */
	apply(lines: readonly CachedChange<WorkspaceLine>[]): void {
		if (this.#watchers.size === 0) return;
		for (const { before, after } of lines) {
			const workspace = (after ?? before)!.workspace;
			if (!this.#watchers.has(workspace)) continue;
			if (before !== undefined && after !== undefined && this.#same(before, after)) continue;
			this.#tell(workspace);
		}
	}

	/** Tells the followers of every followed workspace `matches` holds its part now. */
	tellWhere(matches: (workspace: WorkspaceId) => boolean): void {
		for (const workspace of [...this.#watchers.keys()]) if (matches(workspace)) this.#tell(workspace);
	}

	/** Ends every follower `failed` with `error`. */
	close(error: unknown): void {
		const watchers = [...this.#watchers.values()].flatMap((each) => [...each]);
		this.#watchers.clear();
		for (const { observer } of watchers) observer.end({ kind: "failed", error });
	}

	/** Tells `workspace`'s followers its part now. */
	#tell(workspace: WorkspaceId): void {
		const watchers = this.#watchers.get(workspace);
		if (watchers === undefined) return;
		const shown = this.#shown(workspace);
		for (const watcher of watchers) {
			watcher.last = shown;
			watcher.observer.advance({ kind: "value", value: shown, ops: [["r", shown]], retired: false }, this.#context);
		}
	}

	/** `workspace`'s part now, or `null` (no live workspace). */
	#shown(workspace: WorkspaceId): T | null {
		const line = this.#c.workspaces.get({ workspace });
		return line === undefined ? null : this.#project(line);
	}
}

/** A line as `Workspace.info` shows it. */
function infoOf(line: WorkspaceLine): LineInfo {
	return {
		name: line.name,
		kind: line.kind,
		parent: line.parent === NO_PARENT ? null : line.parent,
		opensWith: opensWithOf(line),
		showsThings: line.showsThings,
		private: line.private,
	};
}

/** Whether a line's change leaves what `Workspace.info` shows of it as it was. */
function sameInfo(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.name === after.name &&
		before.kind === after.kind &&
		before.parent === after.parent &&
		before.view === after.view &&
		before.opensApp === after.opensApp &&
		before.showsThings === after.showsThings &&
		before.private === after.private
	);
}

/** A line's row facts as `Workspace.activity` shows them, its summary in its kind's summary in use. */
function activityOf(line: WorkspaceLine, summaries: SummaryReads, context: Context): WorkspaceActivity {
	return {
		touchedAt: line.touchedAt,
		attention: line.attention as WorkspaceActivity["attention"],
		// A summary in its shape is the stored JSON (or its kind's migration of it), checked at its write.
		summary: summaries.summaryOf(line, context) as RowSummary,
	};
}

/**
 * Whether a line's change leaves its row facts as they were (a kind's summary in use changing is `resummarized`). The
 * summary is compared by value, last: a changed record decodes its JSON afresh, so a rename's carries an equal object.
 */
function sameActivity(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.touchedAt === after.touchedAt &&
		before.attention === after.attention &&
		before.summaryVersion === after.summaryVersion &&
		// A stored summary is strict JSON (checked at its write).
		sameValue(before.summary as JsonValue, after.summary as JsonValue)
	);
}
