// One held `TargetNames` side (target §14, "Names by id"), kept by the World per commit (`world.ts`): the rows of one
// chunk of workspace ids or of thing ids, for one asker, each by keyed reads, O(depth). A workspace's row by the very
// rules `Workspace`'s admission reads: present where `AccessRules.ownRole` gives a role (what `Gives` answers on the
// workspace itself), else inert where the asker's paths to presence hold it (`PresencePaths`, what `OnPath` follows);
// a thing's by `placedOf` (`ThingPlace`'s rule), at its place. An id with neither has no row.
//
// The World asks it as a commit reaches it (`#askTargetNames`): whole when whom its asker counts as or what they hold
// changed (a role row of their parties, their groups, a thing of their rows moved), and by key when a line it asks
// about, or one above or below it, a thing it asks about or that thing's place changed. The rows are told as row diffs
// by key (`RowsSource.patch`): an unchanged row keeps its object and sends nothing.

import {
	type Context,
	type FollowObserver,
	type OrderedMember,
	PI_WORKSPACE,
	type Schema,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Who } from "./access-rules.ts";
import type { ListReads } from "./list-rows.ts";
import { placedOf } from "./located.ts";
import type { PathAsker, PathsHold } from "./presence-paths.ts";
import { type TargetThing, TargetThingOrder, type TargetWorkspace, TargetWorkspaceOrder } from "./target-names.ts";
import { type RowKey, RowsSource } from "./world-rows.ts";

/** Which side a held `TargetNames` asks for, for whom: its chunk's workspace ids, or its thing ids. */
export type TargetNamesSource =
	| { readonly side: "workspaces"; readonly asker: PathAsker; readonly ids: readonly WorkspaceId[] }
	| { readonly side: "things"; readonly asker: PathAsker; readonly ids: readonly ThingId[] };

/** A side's rows (see `TargetNamesSource`). */
type Row = TargetWorkspace | TargetThing;

/** One held `TargetNames` side: its rows by id, told through its rows' source (see the file's head). */
export class TargetNamesView {
	readonly source: TargetNamesSource;
	/** The rows as told: whole at the start and when asked whole, then patched by key. */
	readonly rows: RowsSource;
	readonly #r: ListReads;
	/** The asker's paths to presence (a workspaces side's inert rows), held while the view is. */
	readonly #paths: PathsHold | undefined;
	#who: Who;
	readonly #rows = new Map<RowKey, Row>();

	/** The view of `source` over `r`, the asker's paths `paths` (a workspaces side's), told through `observer`. */
	constructor(
		r: ListReads,
		source: TargetNamesSource,
		paths: PathsHold | undefined,
		observer: FollowObserver<unknown>,
	) {
		this.source = source;
		this.#r = r;
		this.#paths = paths;
		this.#who = r.rules.who(source.asker);
		// A side's rows are all of its side's shape, in its side's order.
		const keyOf =
			source.side === "workspaces"
				? (row: unknown): RowKey => (row as TargetWorkspace).workspace
				: (row: unknown): RowKey => (row as TargetThing).thing;
		const order = (source.side === "workspaces" ? TargetWorkspaceOrder : TargetThingOrder) as OrderedMember<Schema>;
		this.rows = new RowsSource(
			{
				// Filed by the World under its asks (`world.ts`), never under one workspace: the spec's is Pi's alias.
				workspace: PI_WORKSPACE,
				asker: source.asker,
				order,
				compute: () => ({ rows: [...this.#rows.values()], rowOf: (key) => this.#rows.get(key) }),
				keyed: { kind: source.side, keyOf },
			},
			observer,
		);
	}

	/** Computes every row; answers them. */
	start(): readonly Row[] {
		for (const id of this.source.ids) this.#compute(id);
		return this.rows.start() as readonly Row[];
	}

	/** Computes every row again (whom its asker counts as read anew) and tells what changed. */
	askAll(context: Context): void {
		this.#who = this.#r.rules.who(this.source.asker);
		for (const id of this.source.ids) this.#compute(id);
		this.rows.ask(context);
	}

	/** Computes the rows of `keys` (ids it asks about) again and tells what changed. */
	patch(keys: ReadonlySet<RowKey>, context: Context): void {
		for (const key of keys) this.#compute(key);
		this.rows.patch(keys, context);
	}

	/** Keeps id `id`'s row now (none: not the asker's to see). */
	#compute(id: RowKey): void {
		const row =
			this.source.side === "workspaces"
				? // A workspaces side holds its asker's paths; its ids are workspace ids, a things side's thing ids.
					targetWorkspaceOf(this.#r, this.#who, this.#paths!, id as WorkspaceId)
				: targetThingOf(this.#r, this.source.asker, id as ThingId);
		if (row === undefined) this.#rows.delete(id);
		else this.#rows.set(id, row);
	}
}

/**
 * Workspace `workspace` as `who` may hold it: present where their role on it lets them in (`ownRole` over what it has
 * available, the rule `Gives` answers by), else inert where their paths to presence hold it (`OnPath`'s); else none.
 * Its kind and name from its cached line, what `Workspace.info` shows either holder.
 */
function targetWorkspaceOf(
	r: ListReads,
	who: Who,
	paths: PathsHold,
	workspace: WorkspaceId,
): TargetWorkspace | undefined {
	const line = r.c.workspaces.get({ workspace });
	if (line === undefined) return undefined;
	const present = r.rules.ownRole(workspace, r.rules.accessOf(workspace), who) !== undefined;
	if (!present && !paths.has(workspace)) return undefined;
	return { workspace, kind: line.kind, name: line.name, present };
}

/** Thing `thing` for `asker`, where it lives, as `ThingPlace` admits them (`placedOf`); else none. */
function targetThingOf(r: ListReads, asker: PathAsker, thing: ThingId): TargetThing | undefined {
	const placed = placedOf(r, { thing, asker }).value;
	if (placed.kind === "denied") return undefined;
	// A place's thing is there in the same commit (the store writes both).
	const { kind, name } = r.c.things.get({ thing })!;
	return { thing, workspace: placed.workspace, kind, name };
}
