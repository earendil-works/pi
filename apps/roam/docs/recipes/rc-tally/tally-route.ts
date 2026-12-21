// The tally view's piece of the address: none (the count) or `goal`.
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The view's mode: the count, or the goal shown big. */
export type TallyMode = "count" | "goal";

/** The view's piece: no segment (the count) or `goal`; nothing is hosted below it. */
export const TallyRoute: RouteShape<TallyMode> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: "count", inner: [] };
		return segments.length === 1 && segments[0] === "goal" ? { value: "goal", inner: [] } : undefined;
	},
	format: (mode) => (mode === "goal" ? ["goal"] : []),
};
