// The Tabs app's id, the face that keeps it in an address, and its piece: none is the focus's own screen (a session,
// a workspace tab, Pi's new-session screen); `~new` is the new-session screen in the focused workspace. Anything after
// `~new` is malformed: the page replaces it with the start.

import type { Face, RouteShape } from "@earendil-works/p4/v1/web";

/** The Tabs app's id (`appView`'s `app`). */
export const TABS_APP = "roam-tabs.app";

/** The address face that keeps the Tabs app drawing (`?app=roam-tabs.app`). */
export const APP: Face = { kind: "app", app: TABS_APP };

/** What the main area shows for the focus: its own screen, or the new-session screen there. */
export type TabsRoute = "main" | "new";

/** The new-session screen's segment (`~` keeps it apart from any id a hosted view's piece starts with). */
const NEW = "~new";

/** The Tabs app's route shape (see the file's head). */
export const tabsRoute: RouteShape<TabsRoute> = {
	parse: (segments) => {
		if (segments[0] !== NEW) return { value: "main", inner: segments };
		return segments.length === 1 ? { value: "new", inner: [] } : undefined;
	},
	format: (value) => (value === "new" ? [NEW] : []),
};
