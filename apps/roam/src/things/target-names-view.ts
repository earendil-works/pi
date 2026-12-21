// One held `TargetNames` side (target §14, "Names by id"), kept by the World per commit (`world.ts`): the rows of one
// chunk of workspace ids or of thing ids, for one asker, each by keyed reads, O(depth). A workspace's row by the very
// rules `Workspace`'s admission reads: present where `AccessRules.ownRole` gives a role (what `Gives` answers on the
// workspace itself; its lines read by key, nothing it holds), else inert where the asker's paths to presence hold it
// (`PresencePaths`, what `OnPath` follows); a thing's by `placedOf` (`ThingPlace`'s rule), at its place. An id with
// neither has no row.
//
// The World asks it as a commit reaches it (`#askTargetNames`): whole when whom its asker counts as or what they hold
// changed (a role row of their parties, their groups, a thing of their rows moved), and by key when a line it asks
// about, or one above or below it, a thing it asks about or that thing's place changed, or, for a things side's `at`,
// what comes down there (a switch, a thing's place or a place showing things from above, at or above it). The rows are
// told as row diffs by key (`RowsSource.patch`): an unchanged row keeps its object and sends nothing.

import {
	type Context,
	type FollowObserver,
	type OrderedMember,
	PI_WORKSPACE,
	type Schema,
	type Static,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ListReads } from "./list-rows.ts";
import { NOT_ASKED } from "./locate.ts";
import { locatedOf, placedOf } from "./located.ts";
import { thingsPlugin } from "./plugin.ts";
import type { PathAsker, PathsHold } from "./presence-paths.ts";
import { type TargetThing, TargetThingOrder, type TargetWorkspace, TargetWorkspaceOrder } from "./target-names.ts";
import { type RowKey, RowsSource, type Shows } from "./world-rows.ts";

/** The telemetry names the World counts these views' work under (target §2, "Names"): sides asked whole, ids patched. */
export const TARGET_NAMES_ASKS = thingsPlugin.id("target-names-asks");
export const TARGET_NAMES_PATCHES = thingsPlugin.id("target-names-patches");

/** A workspaces side: its chunk's workspace ids, for whom. */
export type TargetWorkspacesSource = { readonly asker: PathAsker; readonly ids: readonly WorkspaceId[] };

/** A things side: its chunk's thing ids, for whom, and where else a thing is named (`TargetNames`' `at`). */
export type TargetThingsSource = {
	readonly asker: PathAsker;
	readonly ids: readonly ThingId[];
	readonly at: WorkspaceId | undefined;
};

/** Either side's view, as the World files them. */
export type AnyTargetNamesView = TargetNamesView<typeof TargetWorkspace> | TargetNamesView<typeof TargetThing>;

/** One held `TargetNames` side of rows `S` (see the file's head). */
export class TargetNamesView<S extends Schema> {
	/** Which side: what its ids are, and what its anchors are (the ids themselves, or the things' places). */
	readonly side: Shows & ("workspaces" | "things");
	readonly asker: PathAsker;
	readonly ids: readonly RowKey[];
	/** A things side's `at` (`TargetNames`): where a thing is named for an asker not let in on it at home. */
	readonly at: WorkspaceId | undefined;
	/** The rows as told: whole at the start and when asked whole, then patched by key. */
	readonly rows: RowsSource<S>;
	/** Reads anew whom the asker counts as (before a whole ask). */
	readonly #reread: () => void;

	constructor(
		side: TargetNamesView<S>["side"],
		source: { readonly asker: PathAsker; readonly ids: readonly RowKey[]; readonly at?: WorkspaceId },
		row: { readonly order: OrderedMember<S>; readonly keyOf: (row: Static<S>) => RowKey },
		rowOf: (id: RowKey) => Static<S> | undefined,
		reread: () => void,
		observer: FollowObserver<unknown>,
	) {
		this.side = side;
		this.asker = source.asker;
		this.ids = source.ids;
		this.at = source.at;
		this.#reread = reread;
		this.rows = new RowsSource(
			{
				// Filed by the World under its asks (`world.ts`), never under one workspace: the spec's is Pi's alias.
				workspace: PI_WORKSPACE,
				asker: source.asker,
				order: row.order,
				// A row is a keyed read of its id: the rows now are each id's.
				compute: () => ({ rows: this.ids.flatMap((id) => rowOf(id) ?? []), rowOf }),
				keyed: { kind: side, keyOf: row.keyOf },
			},
			observer,
		);
	}

	/** Computes every row; answers them. */
	start(): readonly Static<S>[] {
		return this.rows.start();
	}

	/** Computes every row again (whom its asker counts as read anew) and tells what changed. */
	askAll(context: Context): void {
		this.#reread();
		this.rows.ask(context);
	}

	/** Computes the rows of `keys` (ids it asks about) again and tells what changed. */
	patch(keys: ReadonlySet<RowKey>, context: Context): void {
		this.rows.patch(keys, context);
	}
}

/**
 * The workspaces side of `source` over `r`, its inert rows by the asker's paths `paths` (held by the World for it):
 * each id's row where `Workspace`'s admission lets the asker in (see the file's head).
 */
export function workspacesView(
	r: ListReads,
	source: TargetWorkspacesSource,
	paths: PathsHold,
	observer: FollowObserver<unknown>,
): TargetNamesView<typeof TargetWorkspace> {
	let who = r.rules.who(source.asker);
	const rowOf = (id: RowKey): TargetWorkspace | undefined => {
		// A workspaces side's keys are its workspace ids.
		const workspace = id as WorkspaceId;
		const line = r.c.workspaces.get({ workspace });
		if (line === undefined) return undefined;
		// The workspace as its own `own`: exact for a person or an agent, whose `roleAt` answers none below a cut line
		// (the cut check `access.own` gives the server, which holds no `TargetNames`); nothing it holds is read.
		const present = r.rules.ownRole(workspace, workspace, who) !== undefined;
		if (!present && !paths.has(workspace)) return undefined;
		return { workspace, kind: line.kind, name: line.name, present };
	};
	const reread = () => {
		who = r.rules.who(source.asker);
	};
	return new TargetNamesView("workspaces", source, WORKSPACE_ROWS, rowOf, reread, observer);
}

/** A workspaces side's rows: in their order, keyed by their workspace. */
const WORKSPACE_ROWS = { order: TargetWorkspaceOrder, keyOf: (row: TargetWorkspace): RowKey => row.workspace };

/**
 * The things side of `source` over `r`: each id's row where `ThingPlace` admits the asker (`placedOf`, which reads whom
 * they count as itself), at its place, else at `source.at` where their `Locate` there lets them in on it, not hidden
 * (`locatedOf`: the open card's rule), its kind and name from the things' cache.
 */
export function thingsView(
	r: ListReads,
	source: TargetThingsSource,
	observer: FollowObserver<unknown>,
): TargetNamesView<typeof TargetThing> {
	const rowOf = (id: RowKey): TargetThing | undefined => {
		// A things side's keys are its thing ids.
		const thing = id as ThingId;
		const placed = placedOf(r, { thing, asker: source.asker }).value;
		const workspace = placed.kind !== "denied" ? placed.workspace : usableAt(r, source, thing);
		if (workspace === undefined) return undefined;
		// A place's thing is there in the same commit (the store writes both).
		const { kind, name } = r.c.things.get({ thing })!;
		return { thing, workspace, kind, name };
	};
	return new TargetNamesView("things", source, THING_ROWS, rowOf, NOTHING_TO_REREAD, observer);
}

/** `source.at` when its asker's `Locate` there lets them in on `thing`, not hidden; else `undefined`. */
function usableAt(r: ListReads, source: TargetThingsSource, thing: ThingId): WorkspaceId | undefined {
	if (source.at === undefined) return undefined;
	const located = locatedOf(r, { ...NOT_ASKED, workspace: source.at, thing, asker: source.asker }).value;
	const usable =
		located.kind === "ready" && (located.placement === "here" || located.placement === "above") && located.row.letIn;
	return usable ? source.at : undefined;
}

/** A things side's rows: in their order, keyed by their thing. */
const THING_ROWS = { order: TargetThingOrder, keyOf: (row: TargetThing): RowKey => row.thing };

/** A things side reads whom its asker counts as per row (`placedOf`): nothing kept to read anew. */
const NOTHING_TO_REREAD = (): void => {};
