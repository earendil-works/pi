// The places a caller has a role in (`RolePlaces`, target §14), for one caller at or below one workspace, kept by the
// World per commit (`world.ts`). The rows come from the caller's own grants, never from a walk from Pi or from above
// `under`. The roots are `under` itself when the caller has a role there (an inherited one too). Otherwise they are the
// topmost of the places the caller's role rows make them present at (`AccessRules.offering`'s places), kept below
// `under` first: `offering`'s own roots prune over the whole tree, so a place between without a role (Private) would
// lose a grant below it. Each root's subtree is read from the workspaces' cached lines; a line is a row when the
// caller's `roleAt` there (memoized) is a rung, its kind is asked for and, with `makes`, the caller may make that kind
// there with that role (`mayMakeKind`, the make rule but the one-here check: no read). A Private place or a None row
// below a root drops that part; an explicit role beneath it brings its place back. Each row's path from Pi comes from
// the lines above it, a root's prefix built once.
//
// A change rebuilds only what it reaches. A role row of the caller's parties, or a line changed in where it is, its
// Private flag or its kind, computes the roots again and rebuilds the subtrees of the roots it touches (a new root
// built, a gone one dropped); a change of the caller's groups rebuilds every root, and so does a change of the kinds'
// catalog when `makes` or `containers` asks (a kind's make rule, and whether a place's kind holds workspaces, are the
// catalog's: a workspace kind uninstalled leaves its places holding none); a rename patches the names on the paths of
// the rows below it. With `activity` each row carries its line's activity (made, last active, attention), patched by
// key when a commit changes a listed line's row facts; without it a turn's facts reach no view. The rows are told as
// row diffs by key (`RowsSource.patch`): the list is ordered by key, and a reader sorts it by path. Cost is counted in
// three parts: the role rows of the caller's parties read (`ROLE_PLACES_GRANTS`, a thing's and a None row too), the
// subtree lines read with one role read each (`ROLE_PLACES_LINES`), the path elements built (`ROLE_PLACES_PATHS`).

import type { Context, FollowObserver, KindName, WorkspaceId, WorkspacePath } from "@earendil-works/pi-roam/v1";
import type { Who } from "./access-rules.ts";
import type { WorkspaceLine } from "./caches.ts";
import type { ListReads } from "./list-rows.ts";
import { type RolePlaceActivity, type RolePlaceRow, RolePlaceRowOrder } from "./lists.ts";
import { mayMakeKind } from "./makes.ts";
import { thingsPlugin } from "./plugin.ts";
import type { PathAsker } from "./presence-paths.ts";
import type { Role } from "./rungs.ts";
import { pathOf } from "./tables.ts";
import { RowsSource } from "./world-rows.ts";

/** The telemetry names this module counts under, the things layer's (target §2, "Names"). */
export const ROLE_PLACES_GRANTS = thingsPlugin.id("role-places-grants");
export const ROLE_PLACES_LINES = thingsPlugin.id("role-places-lines");
export const ROLE_PLACES_PATHS = thingsPlugin.id("role-places-paths");

/**
 * Which places a `RolePlaces` asks for: at or below `under` (resolved: never `""`), for `asker`, of `kind` (none: any),
 * with `containers` only of a registered workspace kind holding workspaces, and with `makes` only where the asker may
 * make that kind; with `activity` each row with its activity.
 */
export type RolePlacesSource = {
	readonly under: WorkspaceId;
	readonly asker: PathAsker;
	readonly kind: KindName | undefined;
	readonly containers: boolean;
	readonly makes?: KindName | undefined;
	readonly activity: boolean;
};

/** What one commit changed for a held `RolePlaces` (the World finds the views it reaches by key). */
export type RolePlacesChange = {
	/** The caller's groups changed: whom they count as, so every root's rows. */
	groups: boolean;
	/** The path texts of the workspaces where a role row of theirs, or a line in where it sits, Private or kind changed. */
	readonly at: Set<WorkspacePath>;
	/** The workspaces renamed (nothing else of their lines changed). */
	readonly renamed: Set<WorkspaceId>;
	/** The workspaces whose row facts changed (nothing of where they sit): a view with `activity` patches their rows. */
	readonly touched: Set<WorkspaceId>;
};

/** A step of a row's path: a workspace and its name. */
type Step = RolePlaceRow["path"][number];

/** One held `RolePlaces`: its roots, its rows by root, told through its rows' source (see the file's head). */
export class RolePlacesView {
	readonly source: RolePlacesSource;
	/** The rows as told: whole at the start, then patched by key. */
	readonly rows: RowsSource<typeof RolePlaceRow>;
	readonly #r: ListReads;
	readonly #count: (name: string, n: number) => void;
	#who: Who;
	#roots: readonly WorkspaceLine[] = [];
	/** Each root's rows, by their workspaces. */
	readonly #byRoot = new Map<WorkspaceId, readonly WorkspaceId[]>();
	readonly #rows = new Map<WorkspaceId, RolePlaceRow>();

	/** The view of `source` over `r`, told through `observer`, its cost counted through `count`. */
	constructor(
		r: ListReads,
		source: RolePlacesSource,
		observer: FollowObserver<unknown>,
		count: (name: string, n: number) => void,
	) {
		this.source = source;
		this.#r = r;
		this.#count = count;
		this.#who = r.rules.who(source.asker);
		this.rows = new RowsSource(
			{
				workspace: source.under,
				asker: source.asker,
				order: RolePlaceRowOrder,
				// A row by key is the one kept now: what a patch tells.
				compute: () => ({ rows: [...this.#rows.values()], rowOf: (key) => this.#rows.get(key as WorkspaceId) }),
				keyed: { kind: "workspaces", keyOf: (row) => row.workspace },
			},
			observer,
		);
	}

	/** Its roots now, in path order. */
	get roots(): readonly WorkspaceLine[] {
		return this.#roots;
	}

	/** Computes its roots and their rows; answers the rows. */
	start(): readonly RolePlaceRow[] {
		this.#roots = this.#rootsNow();
		const keys = new Set<WorkspaceId>();
		for (const root of this.#roots) this.#build(root, keys);
		return this.rows.start();
	}

	/** Takes what one commit changed (`change`): the roots again and the subtrees it reaches, the names; tells the rows. */
	apply(change: RolePlacesChange, context: Context): void {
		const keys = new Set<WorkspaceId>();
		if (change.groups) this.#who = this.#r.rules.who(this.source.asker);
		if (change.groups || change.at.size > 0) {
			const before = new Set(this.#roots.map(({ workspace }) => workspace));
			this.#roots = this.#rootsNow();
			const now = new Set(this.#roots.map(({ workspace }) => workspace));
			const built = this.#roots.filter(
				(root) => change.groups || !before.has(root.workspace) || touches(root, change.at),
			);
			// Every row dropped before any is built: a workspace moved from one root to another is the second's.
			for (const root of before) if (!now.has(root)) this.#drop(root, keys);
			for (const root of built) this.#drop(root.workspace, keys);
			for (const root of built) this.#build(root, keys);
		}
		for (const workspace of change.renamed) this.#rename(workspace, keys);
		for (const workspace of change.touched) this.#touch(workspace, keys);
		if (keys.size > 0) this.rows.patch(keys, context);
	}

	/** Whether it lists workspace `workspace` now. */
	lists(workspace: WorkspaceId): boolean {
		return this.#rows.has(workspace);
	}

	/**
	 * The kinds' catalog changed (a plugin loaded, reloaded or removed): a view whose rows the catalog decides (`makes`:
	 * a kind's make rule; `makes` and `containers`: whether a place's kind holds workspaces) builds its roots' rows
	 * again, as a fresh view would (its roots are its roles', which the catalog doesn't decide); one asking by a kind's
	 * name alone keeps them.
	 */
	catalogChanged(context: Context): void {
		if (this.source.makes === undefined && !this.source.containers) return;
		const keys = new Set<WorkspaceId>();
		for (const root of this.#roots) this.#drop(root.workspace, keys);
		// Each root's line as it is now (a rename since its roots were found patched only its rows' names).
		for (const { workspace } of this.#roots) this.#build(this.#r.c.workspaces.get({ workspace })!, keys);
		if (keys.size > 0) this.rows.patch(keys, context);
	}

	/**
	 * The roots now: `under` when the caller has a role there; else the topmost of the places their role rows make
	 * them present at strictly below `under` (in path order a place below another comes right after it); none when
	 * `under` is gone.
	 */
	#rootsNow(): readonly WorkspaceLine[] {
		const { rules, c } = this.#r;
		const under = c.workspaces.get({ workspace: this.source.under });
		if (under === undefined) return [];
		if (rules.roleAt(this.#who, under.workspace).role !== "none") return [under];
		// Every role row of the caller's parties read counts, a thing's and a None one too: the work, not the result.
		let read = 0;
		const { places } = rules.offering(this.#who, () => read++);
		this.#count(ROLE_PLACES_GRANTS, read);
		const roots: WorkspaceLine[] = [];
		for (const line of places) {
			if (line.workspace === under.workspace || !line.pathText.startsWith(under.pathText)) continue;
			const last = roots.at(-1);
			if (last === undefined || !line.pathText.startsWith(last.pathText)) roots.push(line);
		}
		return roots;
	}

	/** Builds root `root`'s rows (none kept): its subtree's lines where the caller has a rung. */
	#build(root: WorkspaceLine, keys: Set<WorkspaceId>): void {
		const { c, rules } = this.#r;
		const children = c.workspaces.index("children");
		// The path above the root, built once; each row copies the steps down to it.
		const path: Step[] = pathOf(root.pathText)
			.slice(0, -1)
			.map((workspace) => ({ workspace, name: c.workspaces.get({ workspace })!.name }));
		this.#count(ROLE_PLACES_PATHS, path.length);
		const ids: WorkspaceId[] = [];
		const visit = (line: WorkspaceLine) => {
			this.#count(ROLE_PLACES_LINES, 1);
			path.push({ workspace: line.workspace, name: line.name });
			const { role } = rules.roleAt(this.#who, line.workspace);
			if (role !== "none" && this.#asked(line.kind) && this.#makes(line, role)) {
				this.#count(ROLE_PLACES_PATHS, path.length);
				const row: RolePlaceRow = {
					workspace: line.workspace,
					kind: line.kind,
					name: line.name,
					role,
					path: [...path],
					...this.#activityOf(line),
				};
				this.#rows.set(line.workspace, row);
				ids.push(line.workspace);
				keys.add(line.workspace);
			}
			for (const child of children.get(line.workspace).values()) visit(child);
			path.pop();
		};
		visit(root);
		this.#byRoot.set(root.workspace, ids);
	}

	/** Drops root `root`'s rows. */
	#drop(root: WorkspaceId, keys: Set<WorkspaceId>): void {
		for (const workspace of this.#byRoot.get(root) ?? []) {
			this.#rows.delete(workspace);
			keys.add(workspace);
		}
		this.#byRoot.delete(root);
	}

	/**
	 * Workspace `workspace` renamed: its name on the paths of the rows below it (and its own row's). At or above a root,
	 * every row of the root has it on its path; inside one, only the rows of its subtree, found by its lines.
	 */
	#rename(workspace: WorkspaceId, keys: Set<WorkspaceId>): void {
		const line = this.#r.c.workspaces.get({ workspace });
		// Gone in the same commit: its rows went with the change that took it.
		if (line === undefined) return;
		const at = pathOf(line.pathText).length - 1;
		const step = { workspace, name: line.name };
		const patch = (id: WorkspaceId) => {
			const row = this.#rows.get(id);
			if (row === undefined) return;
			const path = row.path.with(at, step);
			this.#count(ROLE_PLACES_PATHS, path.length);
			this.#rows.set(id, { ...row, name: id === workspace ? line.name : row.name, path });
			keys.add(id);
		};
		const children = this.#r.c.workspaces.index("children");
		const below = (id: WorkspaceId): void => {
			patch(id);
			for (const child of children.get(id).values()) below(child.workspace);
		};
		for (const root of this.#roots) {
			if (root.pathText.startsWith(line.pathText))
				for (const id of this.#byRoot.get(root.workspace) ?? []) patch(id);
			else if (line.pathText.startsWith(root.pathText)) below(workspace);
		}
	}

	/** Workspace `workspace`'s row facts changed: its row's activity anew, when it lists it. */
	#touch(workspace: WorkspaceId, keys: Set<WorkspaceId>): void {
		const row = this.#rows.get(workspace);
		const line = this.#r.c.workspaces.get({ workspace });
		if (row === undefined || line === undefined) return;
		this.#rows.set(workspace, { ...row, ...this.#activityOf(line) });
		keys.add(workspace);
	}

	/** `line`'s activity as a row carries it: none unless asked (`activity`). */
	#activityOf(line: WorkspaceLine): { readonly activity?: RolePlaceActivity } {
		if (!this.source.activity) return {};
		// The attention a line holds is one of `ATTENTION`: its write's schema refuses another.
		const attention = line.attention as RolePlaceActivity["attention"];
		return { activity: { madeAt: line.madeAt, touchedAt: line.touchedAt, attention } };
	}

	/**
	 * Whether the asker may make the kind asked (`makes`) at `line` with role `role` (none asked: every place): the make
	 * rule over the role the row has (`mayMakeKind`), no read; a kind no plugin registers, nowhere.
	 */
	#makes(line: WorkspaceLine, role: Role): boolean {
		const { makes } = this.source;
		if (makes === undefined) return true;
		const catalog = this.#r.rules.catalog();
		const kind = catalog.kind(makes);
		return (
			kind !== undefined &&
			mayMakeKind(kind, role, this.#who.audience, catalog.workspaceKind(line.kind)?.leaf === false)
		);
	}

	/** Whether a workspace of `kind` is asked for: its kind, and with `containers` a kind holding workspaces. */
	#asked(kind: KindName): boolean {
		const { source } = this;
		if (source.kind !== undefined && kind !== source.kind) return false;
		return !source.containers || this.#r.rules.catalog().workspaceKind(kind)?.leaf === false;
	}
}

/** Whether a change at one of the path texts `at` reaches root `root`'s rows: at or above it, or inside it. */
function touches(root: WorkspaceLine, at: ReadonlySet<WorkspacePath>): boolean {
	for (const path of at) if (root.pathText.startsWith(path) || path.startsWith(root.pathText)) return true;
	return false;
}
