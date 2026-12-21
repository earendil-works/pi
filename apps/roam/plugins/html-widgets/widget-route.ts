// The widget view's piece of the address: no segment for the newest version, or one version's number, so stepping
// through versions is a history step and Back goes back to the version shown before.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** What the view shows: the newest version, or one version by its number. */
export type ShownVersion = "newest" | number;

/** The view's piece: `[]` for the newest version, `["<n>"]` for version n; nothing is hosted below it. */
export const WidgetRoute: RouteShape<ShownVersion> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: "newest", inner: [] };
		const [segment] = segments;
		if (segments.length !== 1 || segment === undefined || !/^[1-9][0-9]{0,8}$/.test(segment)) return undefined;
		return { value: Number(segment), inner: [] };
	},
	format: (shown) => (shown === "newest" ? [] : [String(shown)]),
};
