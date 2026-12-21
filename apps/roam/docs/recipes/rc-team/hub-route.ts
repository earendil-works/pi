// The hub app's piece of the address: none is its main area (the focused team's own piece follows), `~settings` the
// focused level's settings screen.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** What the hub app shows: its main area, or the focused level's settings screen. */
export type HubMode = "main" | "settings";

/** The app's piece: none is its main area, `~settings` the focused level's screen. */
export const hubRoute: RouteShape<HubMode> = {
	parse: (segments) =>
		segments[0] !== "~settings"
			? { value: "main", inner: segments }
			: segments.length === 1
				? { value: "settings", inner: [] }
				: undefined,
	format: (value) => (value === "settings" ? ["~settings"] : []),
};
