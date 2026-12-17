// The coding app's piece of the address (target §21, the pieces of the built-in views).
// A `~side/<part>` part is read back as it is: the frame checks it against the registry. Anything else starting with
// `~settings`, `~inbox`, `~side`, `~thing`, `~c` or `~entry` belongs to the app and must use one of its forms.

import { checkValue, type RequestId, type SessionId, type ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { RouteShape } from "@earendil-works/p4/v1/web";
import type { Route } from "@earendil-works/p4/v1/web/kit";
import type { EntryId } from "@earendil-works/pi-durable";
import { type GlobalSettingsPage, globalSettingsAt, globalSettingsPiece } from "./global-settings-route.ts";
import { CodingApp } from "./plugin.ts";

/**
 * What the app's main area shows for its focus: its own screen, the focus's Settings face, the start screen, or in a
 * session's area bound to a conversation (`null`: the main one) its focused view: a side entry, a thing, a transcript
 * (`conversation`; the main one's is `main`), or an exact committed message in a named conversation.
 */
export type CodingRoute =
	| { readonly kind: "main" }
	| { readonly kind: "settings"; readonly global?: GlobalSettingsPage }
	| { readonly kind: "inbox"; readonly request?: RequestId }
	| { readonly kind: "start"; readonly place: WorkspaceId }
	| { readonly kind: "side"; readonly part: string; readonly conversation: ConversationKey | null }
	| { readonly kind: "thing"; readonly thing: ThingId; readonly conversation: ConversationKey | null }
	| { readonly kind: "message"; readonly conversation: ConversationKey; readonly entry: EntryId }
	| { readonly kind: "conversation"; readonly conversation: ConversationKey };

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

/** A subagent's conversation's segment in a session's area, followed by its key. */
const CONVERSATION_SEGMENT = "~c";

/** A committed entry in the conversation named by the prefix. */
const ENTRY_SEGMENT = "~entry";

/** The start screen's segment, followed by the place its Where is preset to. */
const START_SEGMENT = "~new";

/** The coding app's route shape (see the file's head). */
export const codingRoute: RouteShape<CodingRoute> = {
	parse: (segments) => {
		const [first, part, ...inner] = segments;
		if (first === SETTINGS_SEGMENT) {
			if (segments.length === 1) return { value: SETTINGS, inner: [] };
			const global = globalSettingsAt(segments.slice(1));
			return global === undefined ? undefined : { value: { kind: "settings", global }, inner: [] };
		}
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
			if (inner.length === 0) return { value: { kind: "conversation", conversation }, inner: [] };
			if (inner[0] === ENTRY_SEGMENT) {
				const entry = Number(inner[1]);
				if (inner.length !== 2 || !Number.isSafeInteger(entry) || entry < 1 || String(entry) !== inner[1])
					return undefined;
				return { value: { kind: "message", conversation, entry: entry as EntryId }, inner: [] };
			}
			return areaView(inner, conversation);
		}
		if (first === ENTRY_SEGMENT) return undefined;
		if (first === THING_SEGMENT || first === SIDE_SEGMENT) return areaView(segments, null);
		return { value: MAIN, inner: segments };
	},
	format: (value) => {
		switch (value.kind) {
			case "main":
				return [];
			case "settings":
				return [SETTINGS_SEGMENT, ...(value.global === undefined ? [] : globalSettingsPiece(value.global))];
			case "inbox":
				return value.request === undefined ? [INBOX_SEGMENT] : [INBOX_SEGMENT, value.request];
			case "start":
				return [START_SEGMENT, value.place];
			case "side":
				return [...conversationPrefix(value.conversation), SIDE_SEGMENT, value.part];
			case "thing":
				return [...conversationPrefix(value.conversation), THING_SEGMENT, value.thing];
			case "conversation":
				return conversationPrefix(value.conversation);
			case "message":
				return [...conversationPrefix(value.conversation), ENTRY_SEGMENT, String(value.entry)];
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
 * A session area's focused view in `segments` (`~side/<part>/…` or `~thing/<thing>/…`, the view's own piece after it),
 * in the area of `conversation`; `undefined` when malformed.
 */
function areaView(
	segments: readonly string[],
	conversation: ConversationKey | null,
): { readonly value: CodingRoute; readonly inner: readonly string[] } | undefined {
	const [first, part, ...inner] = segments;
	// A part's or a thing's id: any segment but an empty one (the address is a trust boundary).
	if (part === undefined || part === "") return undefined;
	if (first === THING_SEGMENT) return { value: { kind: "thing", thing: part as ThingId, conversation }, inner };
	if (first === SIDE_SEGMENT) return { value: { kind: "side", part, conversation }, inner };
	return undefined;
}

/** The segments before a view of `conversation`'s area: none for the main one's. */
function conversationPrefix(conversation: ConversationKey | null): readonly string[] {
	return conversation === null ? [] : [CONVERSATION_SEGMENT, conversation];
}
