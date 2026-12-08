// The coding app's piece of the address (target §21, the pieces of the built-in views): none is the main area by the
// focus, whose hosted view gets every segment; `~settings` is the focus's Settings face in the main area (a place's,
// the rail's root at the app's start, a session's, a thing's), with nothing after it; `~new/<workspace>` is the start screen with
// its Where preset to that workspace (every "new session" in the app opens it); `~plugins` is the owner's Plugins page
// (the chrome's `PluginsPage`, opened by the Plugins chip and Pi's This Pi row), with nothing after it; `~side/<part>` is a session's side pane
// on its entry `part` (a name of `SessionParts`, read back as it is: the frame checks it against the registry), and
// what follows is that entry's own piece. Anything else starting with `~settings` or `~side` is malformed: the page
// replaces it with the main area.

import { checkValue, ViewId, WorkspaceId } from "@earendil-works/p4/v1";
import type { RouteShape } from "@earendil-works/p4/v1/web";

/** What the app's main area shows for its focus: its own screen, the level's settings sheet on a section, or a side
 * entry. */
export type CodingRoute =
	| { readonly kind: "main" }
	| { readonly kind: "settings" }
	| { readonly kind: "start"; readonly place: WorkspaceId }
	| { readonly kind: "plugins" }
	| { readonly kind: "side"; readonly part: string };

/** The main area by the focus. */
export const MAIN: CodingRoute = { kind: "main" };

/** The focused place's or thing's Settings face. */
export const SETTINGS: CodingRoute = { kind: "settings" };

/** The settings sheet's segment (`~` keeps it apart from any id a hosted view's piece starts with). */
const SETTINGS_SEGMENT = "~settings";

/** The side pane's segment, followed by its entry's part. */
const SIDE_SEGMENT = "~side";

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
		if (first !== SIDE_SEGMENT) return { value: MAIN, inner: segments };
		return part === undefined || part === "" ? undefined : { value: { kind: "side", part }, inner };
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
				return [SIDE_SEGMENT, value.part];
		}
	},
};
