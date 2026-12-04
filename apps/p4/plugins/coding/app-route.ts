// The coding app's piece of the address (target §21, the pieces of the built-in views; ERNDL-1279): none is the main
// area by the focus, whose hosted view gets every segment; `~settings` is the settings screen of the focused level
// (Coding at the app's start), and anything after it is malformed: the page replaces it with the main area.

import type { RouteShape } from "@earendil-works/p4/v1/web";

/** What the app's main area shows for its focus: its own screen, or the level's settings screen. */
export type CodingRoute = "main" | "settings";

/** The settings screen's segment (`~` keeps it apart from any id a hosted view's piece starts with). */
const SETTINGS = "~settings";

/** The coding app's route shape (see the file's head). */
export const codingRoute: RouteShape<CodingRoute> = {
	parse: (segments) => {
		if (segments[0] !== SETTINGS) return { value: "main", inner: segments };
		return segments.length === 1 ? { value: "settings", inner: [] } : undefined;
	},
	format: (value) => (value === "settings" ? [SETTINGS] : []),
};
