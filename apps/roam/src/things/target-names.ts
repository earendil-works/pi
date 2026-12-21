// Workspaces and things by id, named (target §14, "Names by id"), shared through `/v1`: `TargetNames`, the names, kinds
// and places of the ids a page keeps in its own rows (a backup's sessions, a sidebar's places), for exactly those ids,
// as the caller may hold them, live. A workspace is named where an ordinary `Workspace` hold admits the caller
// (present, or inert on their way to where they are present: named, never opened); a thing where `ThingPlace` admits
// them, at the place it lives, else, with `at`, at `at` where the caller is let in on it there (a guest's session a
// thing comes down to: the home first, the session only as the fallback). Every other id is left out, one way for every
// case (missing, archived, not let in), so it is no existence oracle. One object per chunk of ids
// (`TARGET_NAMES_CHUNK`): the page's hook (`useTargetNames`, `lists-page.ts`) keeps each id in its chunk until it
// leaves (`target-chunks.ts`), so a list that changes asks only for what changed. Served by the things layer's World
// (`target-names-view.ts`, `list-objects.ts`).
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	bool,
	KindName,
	listOf,
	obj,
	ordered,
	Server,
	type Static,
	str,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { thingsPlugin } from "./plugin.ts";

/**
 * How many ids one `TargetNames` names at most, per side: the work one object does is bounded by it (a row costs keyed
 * reads, O(depth)), and so is its params' text. 50, the page size the paged lists load, so a list's next page is one
 * more chunk.
 */
export const TARGET_NAMES_CHUNK = 50;

/**
 * The longest params text of one side: `TARGET_NAMES_CHUNK` ids of 36 characters (the ids the things layer makes are
 * UUIDs) and the `,` between them. Chord's params are flat values, so the ids travel joined.
 */
export const TARGET_NAMES_TEXT = TARGET_NAMES_CHUNK * 37 - 1;

/**
 * A workspace by id, as the caller may hold it: its id, workspace kind (its icon; the root's word, `useNames().place`)
 * and name, and whether they are present there (`false`: inert, on their way to where they are present: named, never
 * opened, target §8).
 */
export const TargetWorkspace = obj({ workspace: WorkspaceId, kind: KindName, name: str(), present: bool() });

/** A workspace by id (see `TargetWorkspace`). */
export type TargetWorkspace = Static<typeof TargetWorkspace>;

/**
 * A thing by id, where it lives, for a caller let in on it there (`ThingPlace`'s rule), else at the `at` it was asked
 * with: its id, the workspace a link to it names (where it lives now, so it follows a move; or `at`), its kind and its
 * name.
 */
export const TargetThing = obj({ thing: ThingId, workspace: WorkspaceId, kind: KindName, name: str() });

/** A thing by id (see `TargetThing`). */
export type TargetThing = Static<typeof TargetThing>;

/** The rows' orders, as their sources keep them: by key, as every whole list (a page sorts by name). */
export const TargetWorkspaceOrder = ordered(TargetWorkspace, { key: ["workspace"] });
export const TargetThingOrder = ordered(TargetThing, { key: ["thing"] });

/**
 * The workspaces of `workspaces` and the things of `things` the caller may hold, each by its id (`TargetWorkspace`,
 * `TargetThing`), whole and live: a rename, a role given or taken, a move, an archive or a restore changes the rows of
 * the ids it touches. Each param is the ids of one chunk, sorted and deduped, joined by `,` (`""`: none; at most
 * `TARGET_NAMES_CHUNK` ids within `TARGET_NAMES_TEXT` characters: a longer text fails the params check, more ids are
 * refused with `targetNamesTooMany`); `useTargetNames` makes them (`target-chunks.ts`). `at` (`""`: none) names a thing
 * `ThingPlace` refuses where the caller's `Locate` at `at` lets them in on it, not hidden there: a session guest's
 * things coming down to their session. For a person or a session's agents, whoever they are (their principal, never a
 * param).
 */
export const TargetNames = thingsPlugin.remote("target-names", {
	// 2: `at`.
	version: 2,
	params: {
		workspaces: str({ max: TARGET_NAMES_TEXT }),
		things: str({ max: TARGET_NAMES_TEXT }),
		at: WorkspaceId,
	},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { workspaces: listOf(TargetWorkspace), things: listOf(TargetThing) },
});

/** A `TargetNames` param's ids (each once; `""`: none). */
export function idsOfText(text: string): readonly string[] {
	return text === "" ? [] : [...new Set(text.split(","))];
}
