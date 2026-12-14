// The coding app's piece of the address (target §21, the pieces of the built-in views): none is the main area by the
// focus, whose hosted view gets every segment; `~settings` is the focus's Settings face in the main area (a place's,
// the rail's root at the app's start, a session's, a thing's), with nothing after it; `~new/<workspace>` is the start
// screen with its Where preset to that workspace (every "new session" in the app opens it); `~plugins` is the owner's
// Plugins page (the chrome's `PluginsPage`, opened by the Plugins chip and Pi's This Pi row), with nothing after it; in
// a session's area, the focused view: `~side/<part>` a side entry `part` (a name of `SessionParts`, read back as it is:
// the frame checks it against the registry), `~thing/<thing>` a thing (where it lives is resolved), and what follows is
// that view's own piece; none, the transcript. A session's area is bound to one of its conversations (target §9
// "Subagents", §20): the main one without a prefix, a subagent's after `~c/<conversation>`, followed by its own area's
// focused view (`~c/7`, `~c/7/~side/pi.files.pane/…`). Anything else starting with `~settings`, `~side`, `~thing` or
// `~c` is malformed: the page replaces it with the main area.

import { checkValue, type ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { RouteShape } from "@earendil-works/p4/v1/web";

/**
 * What the app's main area shows for its focus: its own screen, the focus's Settings face, the start screen, the Plugins
 * page, or in a session's area bound to a conversation (`null`: the main one) its focused view: a side entry, a thing,
 * or a subagent's transcript (`conversation`; the main one's is `main`).
 */
export type CodingRoute =
	| { readonly kind: "main" }
	| { readonly kind: "settings" }
	| { readonly kind: "start"; readonly place: WorkspaceId }
	| { readonly kind: "plugins" }
	| { readonly kind: "side"; readonly part: string; readonly conversation: ConversationKey | null }
	| { readonly kind: "thing"; readonly thing: ThingId; readonly conversation: ConversationKey | null }
	| { readonly kind: "conversation"; readonly conversation: ConversationKey };

/** The main area by the focus. */
export const MAIN: CodingRoute = { kind: "main" };

/** The focused place's or thing's Settings face. */
export const SETTINGS: CodingRoute = { kind: "settings" };

/** The settings sheet's segment (`~` keeps it apart from any id a hosted view's piece starts with). */
const SETTINGS_SEGMENT = "~settings";

/** A side entry's segment in a session's area, followed by its part. */
const SIDE_SEGMENT = "~side";

/** A thing's segment in a session's area, followed by its id. */
const THING_SEGMENT = "~thing";

/** A subagent's conversation's segment in a session's area, followed by its key. */
const CONVERSATION_SEGMENT = "~c";

/** The start screen's segment, followed by the place its Where is preset to. */
const START_SEGMENT = "~new";

/** The Plugins page's segment. */
const PLUGINS_SEGMENT = "~plugins";

/** The Plugins page. */
export const PLUGINS: CodingRoute = { kind: "plugins" };

/** The coding app's route shape (see the file's head). */
export const codingRoute: RouteShape<CodingRoute> = {
	parse: (segments) => {
		const [first, part, ...inner] = segments;
		if (first === SETTINGS_SEGMENT) return segments.length === 1 ? { value: SETTINGS, inner: [] } : undefined;
		if (first === PLUGINS_SEGMENT) return segments.length === 1 ? { value: PLUGINS, inner: [] } : undefined;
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
			return areaView(inner, conversation);
		}
		if (first === THING_SEGMENT || first === SIDE_SEGMENT) return areaView(segments, null);
		return { value: MAIN, inner: segments };
	},
	format: (value) => {
		switch (value.kind) {
			case "main":
				return [];
			case "settings":
				return [SETTINGS_SEGMENT];
			case "start":
				return [START_SEGMENT, value.place];
			case "plugins":
				return [PLUGINS_SEGMENT];
			case "side":
				return [...conversationPrefix(value.conversation), SIDE_SEGMENT, value.part];
			case "thing":
				return [...conversationPrefix(value.conversation), THING_SEGMENT, value.thing];
			case "conversation":
				return conversationPrefix(value.conversation);
		}
	},
};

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
