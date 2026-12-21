// Mentions carried by a drag or a copy (target §18, "Mentions on the page"): a drag's put on by `dragMentions`, read by
// `droppedMentions`; a copy's words and mentions in order put on by `copyMentionParts`, read by `pastedMentionParts`.
// They travel as the page's own types, `application/x-pi-mentions+json` and `application/x-pi-mention-parts+json`,
// beside plain text for other targets. A browser shows a page's own type only to same-origin pages (Safari) or to any
// page (Chromium), so the data names its origin and a page of another origin (another Pi) reads none. Over a drag's
// target only the types can be read, never the data, so each mention type is a type of its own too
// (`application/x-pi-mention.<type>`) for targets taking only some.
//
// The data is read only at the drop or the paste, a trust boundary (`ownData`): checked against its schema, each
// subject later against its type where it is used, as a draft's chips are.

import { arr, checkValue, obj, type Schema, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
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
	const dragged = ownData(data, MENTIONS_TYPE, Dragged);
	return dragged === undefined ? undefined : { from: dragged.from, mentions: dragged.mentions };
}

/** A copy's text as words and mentions, in order: what a paste into a composer gives back as its words and chips. */
export type MentionParts = readonly (string | MentionPart)[];

/** The page's own type a copy's parts travel as. */
const PARTS_TYPE = "application/x-pi-mention-parts+json";

/** What the page's own type of a copy carries: the origin it was copied on and its parts, a message's. Wire input. */
const Copied = obj({
	origin: str({ min: 1, max: ORIGIN_MAX }),
	parts: arr(union([str({ max: 1_000_000 }), MentionPart]), { min: 1, max: 1_000 }),
});

/** Puts `parts` on the copy `data` (in `copy`), for this origin's composers; its plain text is the caller's. */
export function copyMentionParts(data: DataTransfer, parts: MentionParts): void {
	data.setData(PARTS_TYPE, JSON.stringify({ origin: location.origin, parts }));
}

/**
 * The parts the paste `data` carries, or `undefined`: none put on it, a copy from another origin, more mentions than a
 * message takes (`MENTIONS_MAX`), or data that doesn't fit.
 */
export function pastedMentionParts(data: DataTransfer): MentionParts | undefined {
	const parts = ownData(data, PARTS_TYPE, Copied)?.parts;
	return parts !== undefined && parts.filter((part) => typeof part !== "string").length <= MENTIONS_MAX
		? parts
		: undefined;
}

/**
 * The value of this origin's own type `type` on `data`, checked against `schema` (an object naming its `origin`), or
 * `undefined`: none, not JSON, not fitting, or from another origin.
 */
function ownData<T extends { readonly origin: string }>(
	data: DataTransfer,
	type: string,
	schema: Schema<T>,
): T | undefined {
	const text = data.getData(type);
	if (text === "") return undefined;
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (checkValue(schema, value) !== undefined) return undefined;
	// Checked against `schema` just above.
	const own = value as T;
	return own.origin === location.origin ? own : undefined;
}
