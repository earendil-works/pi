// Mentions carried by a drag (target §18, "Mentions on the page"): a page part a person drags something from (a file's
// row in the Files pane, a sent chip, a thing's row) puts mentions of it on the drag (`dragMentions`: each a
// `MentionPart` as a send carries it, made typed by `mentionPart`; the workspace the drag starts in, where whatever
// reads a mention's bytes for it reads them, as a host taking files out of the page does; the text other targets take),
// and a drop target that takes mentions (a conversation's view, its composer) reads them back (`droppedMentions`).
// They travel as a type of the page's own, `application/x-pi-mentions+json`, beside the plain text other targets take
// (a field, a terminal, another app): a browser shows a page's own type only to pages of the same origin (Safari), or
// to any page (Chromium), so the data names the origin it was dragged from and a page of another origin (another Pi)
// reads none. While the drag is over a target only its types can be read, never its data: so each mention type on it
// is a type of its own too (`application/x-pi-mention.<type>`), and a target taking only some mention types (a folder
// taking files) asks for them (`carriesMentions(data, types)`). Its data is read only at the drop (and by the page
// itself in `dragstart`), a trust boundary: checked against its schema, each subject later against its type's where
// it is used, as a draft's chips are.

import { arr, checkValue, obj, str, WorkspaceId } from "@earendil-works/p4/v1";
import { MENTIONS_MAX, MentionPart, type MentionTypeName } from "./contract.ts";

/** A drag's mentions: those it carries, and the workspace it started in (where a mention's bytes are read). */
export type DraggedMentions = { readonly from: WorkspaceId; readonly mentions: readonly MentionPart[] };

/** The page's own type the mentions travel as. */
const MENTIONS_TYPE = "application/x-pi-mentions+json";

/**
 * The type saying a drag carries a mention of type `type`, in lower case: Chromium lowers a drag's types (a type name
 * is kebab case already, plugins.md §1).
 */
const typeOf = (type: MentionTypeName) => `application/x-pi-mention.${type.toLowerCase()}`;

/** The longest origin a drag names (an origin is a scheme, a host and a port). */
const ORIGIN_MAX = 2_048;

/** What the page's own type carries: the origin the drag started on, its workspace and its mentions. Wire input. */
const Dragged = obj({
	origin: str({ min: 1, max: ORIGIN_MAX }),
	from: WorkspaceId,
	mentions: arr(MentionPart, { min: 1, max: MENTIONS_MAX }),
});

/**
 * Puts `dragged`'s mentions (one or more, at most `MENTIONS_MAX`) on the drag `data` starting (in `dragstart`), for
 * this origin's drop targets, and `text` for any other (a file's path, a thing's address); the drag copies. A source
 * may add types of its own after it.
 */
export function dragMentions(data: DataTransfer, dragged: DraggedMentions, text: string): void {
	const { from, mentions } = dragged;
	data.setData(MENTIONS_TYPE, JSON.stringify({ origin: location.origin, from, mentions }));
	for (const type of new Set(mentions.map((mention) => mention.type))) data.setData(typeOf(type), type);
	data.setData("text/plain", text);
	data.effectAllowed = "copy";
}

/**
 * Whether the drag `data` carries mentions (the only question a drag over a target can answer): any, or with `types`,
 * one of those types at least.
 */
export function carriesMentions(data: DataTransfer, types?: readonly MentionTypeName[]): boolean {
	if (types === undefined) return data.types.includes(MENTIONS_TYPE);
	return types.some((type) => data.types.includes(typeOf(type)));
}

/**
 * The mentions the drag `data` carries (read at the drop, or by the page in `dragstart`), or `undefined` when it
 * carries none: none put on it, data dragged from another origin, or data that doesn't fit.
 */
export function droppedMentions(data: DataTransfer): DraggedMentions | undefined {
	const text = data.getData(MENTIONS_TYPE);
	if (text === "") return undefined;
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (checkValue(Dragged, value) !== undefined) return undefined;
	// Checked against `Dragged` just above; each subject is checked against its type's schema where it is used.
	const dragged = value as DraggedMentions & { readonly origin: string };
	return dragged.origin === location.origin ? { from: dragged.from, mentions: dragged.mentions } : undefined;
}
