// The coding app's piece of the address (target §21, the pieces of the built-in views): none is the main area by the
// focus, whose hosted view gets every segment; `~settings` is the settings screen of the focused level (Coding at the
// app's start), with nothing after it; `~side/<part>` is a session's side pane on its entry `part` (a name of
// `SessionParts`, read back as it is: the frame checks it against the registry), and what follows is that entry's own
// piece. Anything else starting with `~settings` or `~side` is malformed: the page replaces it with the main area.

import type { RouteShape } from "@earendil-works/p4/v1/web";

/** What the app's main area shows for its focus: its own screen, the level's settings screen, or a side entry. */
export type CodingRoute =
	| { readonly kind: "main" }
	| { readonly kind: "settings" }
	| { readonly kind: "side"; readonly part: string };

/** The main area by the focus. */
export const MAIN: CodingRoute = { kind: "main" };

/** The level's settings screen. */
export const SETTINGS: CodingRoute = { kind: "settings" };

/** The settings screen's segment (`~` keeps it apart from any id a hosted view's piece starts with). */
const SETTINGS_SEGMENT = "~settings";

/** The side pane's segment, followed by its entry's part. */
const SIDE_SEGMENT = "~side";

/** The coding app's route shape (see the file's head). */
export const codingRoute: RouteShape<CodingRoute> = {
	parse: (segments) => {
		const [first, part, ...inner] = segments;
		if (first === SETTINGS_SEGMENT) return segments.length === 1 ? { value: SETTINGS, inner: [] } : undefined;
		if (first !== SIDE_SEGMENT) return { value: MAIN, inner: segments };
		return part === undefined || part === "" ? undefined : { value: { kind: "side", part }, inner };
	},
	format: (value) => {
		switch (value.kind) {
			case "main":
				return [];
			case "settings":
				return [SETTINGS_SEGMENT];
			case "side":
				return [SIDE_SEGMENT, value.part];
		}
	},
};
