// The coding app's piece of the address (target §21, the pieces of the built-in views).
// A `~side/<part>` part is read back as it is: the frame checks it against the registry. Anything else starting with
// `~settings`, `~inbox`, `~side`, `~thing`, `~c` or `~entry` belongs to the app and must use one of its forms. A
// subagent is viewed in its tab only (a side entry); `~c/<conversation>` names a conversation for an exact message
// (`~c/<conversation>/~entry/<n>`). An older address of a subagent's whole view (`~c/<conversation>`, with a view of
// its area after it) shows the session's, its view kept.

import type { EntryId } from "@earendil-works/pi-durable";
import { checkValue, type RequestId, type SessionId, type ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { Route } from "@earendil-works/pi-roam/v1/web/kit";
import { CodingApp } from "./plugin.ts";

/**
 * What the app's main area shows for its focus: its own screen, the focus's Settings face, the start screen, or in a
 * session's area its focused view: a side entry, a thing, the transcript (`main`), or an exact committed message in a
 * named conversation (the main one's in the transcript, a subagent's in its tab).
 */
export type CodingRoute =
	| { readonly kind: "main" }
	| { readonly kind: "settings" }
	| { readonly kind: "inbox"; readonly request?: RequestId }
	| { readonly kind: "start"; readonly place: WorkspaceId }
	| { readonly kind: "side"; readonly part: string }
	| { readonly kind: "thing"; readonly thing: ThingId }
	| { readonly kind: "message"; readonly conversation: ConversationKey; readonly entry: EntryId };

/** The main area by the focus. */
export const MAIN: CodingRoute = { kind: "main" };

/** The focused place's or thing's Settings face. */
export const SETTINGS: CodingRoute = { kind: "settings" };

/** The Inbox's list, without a selected request. */
export const INBOX: CodingRoute = { kind: "inbox" };

/** The settings sheet's segment (`~` keeps it apart from any id a hosted view's piece starts with). */
const SETTINGS_SEGMENT = "~settings";
const INBOX_SEGMENT = "~inbox";

/** A side entry's segment in a session's area, followed by its part. */
const SIDE_SEGMENT = "~side";

/** A thing's segment in a session's area, followed by its id. */
const THING_SEGMENT = "~thing";

/** A conversation's segment, followed by its key: before an exact message's. */
const CONVERSATION_SEGMENT = "~c";

/** A committed entry in the conversation named by the prefix. */
const ENTRY_SEGMENT = "~entry";

/** The start screen's segment, followed by the place its Where is preset to. */
const START_SEGMENT = "~new";

/** The coding app's route shape (see the file's head). */
export const codingRoute: RouteShape<CodingRoute> = {
	parse: (segments) => {
		const [first, part, ...inner] = segments;
		if (first === SETTINGS_SEGMENT) return segments.length === 1 ? { value: SETTINGS, inner: [] } : undefined;
		if (first === INBOX_SEGMENT) {
			if (segments.length === 1) return { value: INBOX, inner: [] };
			if (segments.length !== 2 || !part) return undefined;
			// The address names an opaque id. The Request hold decides whether it can be read.
			return { value: { kind: "inbox", request: part as RequestId }, inner: [] };
		}
		if (first === START_SEGMENT) {
			// A workspace id, checked: the address is a trust boundary.
			if (segments.length !== 2 || part === undefined || checkValue(WorkspaceId, part) !== undefined)
				return undefined;
			return { value: { kind: "start", place: part as WorkspaceId }, inner: [] };
		}
		if (first === CONVERSATION_SEGMENT) {
			// A conversation's key, checked: the address is a trust boundary.
			if (part === undefined || checkValue(ConversationKey, part) !== undefined) return undefined;
			const conversation = part as ConversationKey;
			// An older address of a subagent's whole view: the session's.
			if (inner.length === 0) return { value: MAIN, inner: [] };
			if (inner[0] === ENTRY_SEGMENT) {
				const entry = Number(inner[1]);
				if (inner.length !== 2 || !Number.isSafeInteger(entry) || entry < 1 || String(entry) !== inner[1])
					return undefined;
				return { value: { kind: "message", conversation, entry: entry as EntryId }, inner: [] };
			}
			return areaView(inner);
		}
		if (first === ENTRY_SEGMENT) return undefined;
		if (first === THING_SEGMENT || first === SIDE_SEGMENT) return areaView(segments);
		return { value: MAIN, inner: segments };
	},
	format: (value) => {
		switch (value.kind) {
			case "main":
				return [];
			case "settings":
				return [SETTINGS_SEGMENT];
			case "inbox":
				return value.request === undefined ? [INBOX_SEGMENT] : [INBOX_SEGMENT, value.request];
			case "start":
				return [START_SEGMENT, value.place];
			case "side":
				return [SIDE_SEGMENT, value.part];
			case "thing":
				return [THING_SEGMENT, value.thing];
			case "message":
				return [CONVERSATION_SEGMENT, value.conversation, ENTRY_SEGMENT, String(value.entry)];
		}
	},
};

/** An entry can be revealed once the address resolves to the same message the session frame is drawing. */
export function addressedMessage(session: SessionId, drawn: CodingRoute, address: Route): EntryId | undefined {
	if (
		drawn.kind !== "message" ||
		address.kind !== "target" ||
		address.target.kind !== "workspace" ||
		address.target.workspace !== session ||
		address.face.kind !== "app" ||
		address.face.app !== CodingApp
	)
		return undefined;
	const actual = codingRoute.parse(address.piece)?.value;
	return actual?.kind === "message" && actual.conversation === drawn.conversation && actual.entry === drawn.entry
		? drawn.entry
		: undefined;
}

/**
 * A session area's focused view in `segments` (`~side/<part>/…` or `~thing/<thing>/…`, the view's own piece after it);
 * `undefined` when malformed.
 */
function areaView(
	segments: readonly string[],
): { readonly value: CodingRoute; readonly inner: readonly string[] } | undefined {
	const [first, part, ...inner] = segments;
	// A part's or a thing's id: any segment but an empty one (the address is a trust boundary).
	if (part === undefined || part === "") return undefined;
	if (first === THING_SEGMENT) return { value: { kind: "thing", thing: part as ThingId }, inner };
	if (first === SIDE_SEGMENT) return { value: { kind: "side", part }, inner };
	return undefined;
}
