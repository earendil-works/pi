// Super Admin's piece of the address (target §21, "Super Admin"): after `-`, the focused tab's key and its face, then
// the hosted view's own piece; or, on a phone, a tree level. A tab is keyed by its target only (`w.<ws>`,
// `t.<ws>.<thing>`, `p.<ws>.<person>`, `g.<ws>.<group>`, or `plugins`), so View | Settings or another view keeps the
// tab; its face (`~v.<viewId>`, the id as it is, or `~settings`) is written once it is resolved. A key
// without a face (typed, or just opened) is the tab with its face to resolve, which Super Admin writes in place. A
// phone tree level is `w.<ws>~tree`. Anything else is malformed: the host falls back to no tab with a replace.

import { checkValue, type GroupId, type PersonId, type ThingId, ViewId, type WorkspaceId } from "@earendil-works/p4/v1";
import type { PaneId, RouteShape, Target } from "@earendil-works/p4/v1/web";

/** A tab's key: its target (a workspace, a thing, a person or a group as seen from a workspace), or the Plugins tab. */
export type TabKey = Target | { readonly kind: "plugins" };

/** A tab's face: one of its target's views, or its Settings face. */
export type TabFace = { readonly kind: "view"; readonly view: ViewId } | { readonly kind: "settings" };

/**
 * Super Admin's own segment: the focused tab (its face `undefined` until resolved; the Plugins tab has none), a phone
 * tree level (the workspace whose level is shown), or nothing (no tab focused).
 */
export type AdminPiece =
	| { readonly kind: "tab"; readonly tab: TabKey; readonly face: TabFace | undefined }
	| { readonly kind: "level"; readonly workspace: WorkspaceId }
	| undefined;

/** Reads and writes Super Admin's segment (see the file's head). */
export const adminRoute: RouteShape<AdminPiece> = {
	parse: ([first, ...inner]) => {
		if (first === undefined) return { value: undefined, inner: [] };
		const value = pieceOf(first);
		return value === undefined ? undefined : { value, inner: value.kind === "level" ? [] : inner };
	},
	format: (piece) => (piece === undefined ? [] : [segmentOf(piece)]),
};

/** The Plugins tab's key. */
const PLUGINS = "plugins";

/** `tab`'s key as text: the pane id the grid keeps it under (a tab's pane id is made here), and its segment's front. */
export function paneOf(tab: TabKey): PaneId {
	switch (tab.kind) {
		case "plugins":
			return PLUGINS as PaneId;
		case "workspace":
			return `w.${tab.workspace}` as PaneId;
		case "thing":
			return `t.${tab.workspace}.${tab.thing}` as PaneId;
		case "person":
			return `p.${tab.workspace}.${tab.person}` as PaneId;
		case "group":
			return `g.${tab.workspace}.${tab.group}` as PaneId;
	}
}

/** The tab a key's text names (`paneOf`'s inverse), or `undefined` for a malformed one (a trust boundary). */
export function tabOf(text: string): TabKey | undefined {
	if (text === PLUGINS) return { kind: "plugins" };
	const [letter, ws, other, ...rest] = text.split(".");
	if (rest.length > 0 || ws === undefined || !ID.test(ws)) return undefined;
	// The address's ids are made here, as the page's route parser makes its own.
	const workspace = ws as WorkspaceId;
	if (letter === "w") return other === undefined ? { kind: "workspace", workspace } : undefined;
	if (other === undefined || !ID.test(other)) return undefined;
	switch (letter) {
		case "t":
			return { kind: "thing", workspace, thing: other as ThingId };
		case "p":
			return { kind: "person", workspace, person: other as PersonId };
		case "g":
			return { kind: "group", workspace, group: other as GroupId };
		default:
			return undefined;
	}
}

/** An id's characters (ids are UUIDs; never a `.` or a `~`, which separate the segment's parts). */
const ID = /^[A-Za-z0-9_-]+$/;

/** One segment as Super Admin's piece, or `undefined` when malformed. */
function pieceOf(segment: string): Exclude<AdminPiece, undefined> | undefined {
	const at = segment.indexOf("~");
	const tab = tabOf(at === -1 ? segment : segment.slice(0, at));
	if (tab === undefined) return undefined;
	if (at === -1) return { kind: "tab", tab, face: undefined };
	const face = segment.slice(at + 1);
	if (tab.kind === "plugins") return undefined;
	if (face === "tree") return tab.kind === "workspace" ? { kind: "level", workspace: tab.workspace } : undefined;
	if (face === "settings")
		return tab.kind === "person" || tab.kind === "group"
			? undefined
			: { kind: "tab", tab, face: { kind: "settings" } };
	if (!face.startsWith("v.")) return undefined;
	// The view id last, after the first `~` (no view id holds one), checked against its schema: the address is a trust
	// boundary, and the id is made here, as the page's address parser makes its own.
	const text = face.slice(2);
	if (checkValue(ViewId, text) !== undefined) return undefined;
	return { kind: "tab", tab, face: { kind: "view", view: text as ViewId } };
}

/** Super Admin's piece as its segment. */
function segmentOf(piece: Exclude<AdminPiece, undefined>): string {
	if (piece.kind === "level") return `w.${piece.workspace}~tree`;
	const pane = paneOf(piece.tab);
	if (piece.face === undefined) return pane;
	return piece.face.kind === "settings" ? `${pane}~settings` : `${pane}~v.${piece.face.view}`;
}
