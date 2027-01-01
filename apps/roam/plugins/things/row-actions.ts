// Which actions a thing row's sheet offers the reader at a place (target §20, "A place's Settings").
// The one rule the sheet draws its rows by and a place's rows ask before giving a ⋯, so no ⋯ opens a sheet empty of
// actions (a seeded thing only agents are let in on, at its place: no Open, no Rename, fixed).

import { type KindView, type ManagedRow, mayMake, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useRegistry, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { ThingPages, useThingFaces } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback } from "react";
import type { LockedSeeds } from "./file-policy-lines.tsx";
import { useKindsData } from "./kinds-data.ts";

/** The actions a row's sheet offers, each where the reader's ticks and the row give it. */
export type SheetActions = {
	/** Open (let in): every thing for a list that opens things, else a kind with a view of its own. */
	readonly open: boolean;
	/** Rename (let in, living here, the workspace's Rename). */
	readonly rename: boolean;
	/**
	 * Share… (the reader may share it here, also one from above: its row's `shares`), where the kind's Settings face has
	 * Share: a configuration kind is shared through its place.
	 */
	readonly share: boolean;
	/** Move… (let in, living here, neither fixed nor kept, the workspace's Move, its row's `places`). */
	readonly move: boolean;
	/** Override here (from above, shown, an `override` kind the reader's `makes` offers here). */
	readonly override: boolean;
	/** Delete (living here, neither fixed nor kept, the workspace's Move, its row's `places`). */
	readonly remove: boolean;
	/**
	 * Hide here (from above, the workspace's Hide, its row's `places`, not a lock's seed: it comes down everywhere).
	 */
	readonly hide: boolean;
};

/**
 * The actions of the sheets of `rows` at `workspace`, by row; `destination` is where the rows' own tap goes (the
 * thing's Settings face, or the thing: Open then for every thing let in). The place's `makes` is watched only while
 * one of `rows` is an `override` kind's thing from above (Override here), so the rows that need none ask nothing more.
 * No Hide while `locked` is loading. One function while what it reads stays.
 */
export function useSheetActions(
	workspace: WorkspaceId,
	rows: readonly ManagedRow[],
	destination: "settings" | "view",
	locked: LockedSeeds,
): (row: ManagedRow) => SheetActions {
	const pages = useRegistry(ThingPages);
	const faces = useThingFaces();
	const held = useWorkspace(workspace, NO_READ);
	const can = held.kind === "ready" ? held.held.can : undefined;
	const kinds = useKindsData(KINDS)?.kinds;
	const makes = useWatch(rows.some((row) => overridable(row, kinds)) ? can?.present?.makes : undefined);
	const rename = can?.rename !== undefined;
	const move = can?.move !== undefined;
	const hide = can?.hide !== undefined;
	return useCallback(
		(row: ManagedRow): SheetActions => {
			const here = row.from === null;
			return {
				open: row.letIn && (destination === "view" || (pages?.get(row.kind)?.value.views.length ?? 0) > 0),
				rename: here && row.letIn && rename,
				share: row.shares && faces(row.kind).share,
				// A move changes who gets the thing: only who may share it moves it (`moveThing`'s check).
				move: here && !row.fixed && row.kept === null && row.letIn && row.shares && move && row.places,
				override: overridable(row, kinds) && makes !== undefined && mayMake(makes, { name: row.kind }),
				remove: here && !row.fixed && row.kept === null && move && row.places,
				hide: !here && hide && row.places && locked !== "loading" && !locked.has(row.thing),
			};
		},
		[destination, pages, faces, kinds, makes, rename, move, hide, locked],
	);
}

/** Whether `row` is a shown thing from above of an `override` kind (by `kinds`, the kinds' data): Override here's. */
function overridable(row: ManagedRow, kinds: Readonly<Record<string, KindView>> | undefined): boolean {
	return row.from !== null && !row.hidden && kinds?.[row.kind]?.override === true;
}

/** What the rule reads of the kinds' data. */
const KINDS = ["kinds"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;
