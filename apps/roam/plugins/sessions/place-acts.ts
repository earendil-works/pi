// What the reader may do to a place from the command menu (target §21, "Commands and keys"): its name and parent, its
// Rename (the place's own tick), its parent's Move (what archives, restores and removes a place) and Move to… (the
// parent's Move and the place's own Share: a move changes who gets it, so only who may share it moves it). A view
// showing a place (a session's frame, a project's screen) reads it to mount a handler only for what the reader may do,
// so the menu never offers a command whose call would be refused; the pages over a place (`place-pages.tsx`) act
// through the same ticks. Exported from the plugin's page contract, so the coding app's project commands read it too.

import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";

/** A place's name, kind and parent, and which of the menu's acts the reader may do there. */
export type PlaceActs = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly kind: KindName;
	readonly parent: WorkspaceId;
	/** Rename: the place's own tick. */
	readonly rename: boolean;
	/** Archive and Delete: the parent's Move. */
	readonly move: boolean;
	/** Move to…: the parent's Move and the place's own Share. */
	readonly moveTo: boolean;
};

/**
 * What the reader may do to `place` (see the file's head); `undefined` while it or its parent loads, for none asked,
 * and for a place with no parent (Global: never renamed, archived or removed from the menu). One object while none of
 * it changes.
 */
export function usePlaceActs(place: WorkspaceId | undefined): PlaceActs | undefined {
	const own = useWorkspace(place, INFO);
	const held = own.kind === "ready" ? own.held : undefined;
	const info = held?.data.info;
	const above = useWorkspace(info?.parent ?? undefined, NO_READ);
	const settled = held !== undefined && info !== undefined && info.parent !== null && above.kind !== "loading";
	const rename = held?.can.rename !== undefined;
	const move = above.kind === "ready" && above.held.can.move !== undefined;
	const moveTo = move && held?.can.share !== undefined;
	const workspace = info?.workspace;
	const name = info?.name;
	const kind = info?.kind;
	const parent = info?.parent ?? undefined;
	return useMemo(
		() =>
			!settled || workspace === undefined || name === undefined || kind === undefined || parent === undefined
				? undefined
				: { workspace, name, kind, parent, rename, move, moveTo },
		[settled, workspace, name, kind, parent, rename, move, moveTo],
	);
}

/** What the acts read of a place: its name, kind and parent. */
const INFO = ["info"] as const;

/** What they read of a parent: nothing, only its ticks. */
const NO_READ = [] as const;
