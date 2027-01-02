// smooth-safari (f998b0e8ff), last night's best: 1.13.0's list with settled rows on layers of their own during a flick, fewer fades.

import type { AnyRow } from "../../plugins/transcript/rows.ts";
import type { BlockRow } from "../blocks.tsx";
import type { ListPlug, ListProps } from "../plug.ts";
import { PlainList } from "./f998b0e8ff/plain-list.tsx";

/** Its transcript's own (`settled` in `transcript-view.tsx`): the growing rows stay off the layers. */
function settled(row: AnyRow | BlockRow): boolean {
	switch (row.kind) {
		case "block":
			return !row.open;
		case "streaming":
		case "working":
		case "compacting":
		case "live-nested":
			return false;
		case "activity":
			return row.state === "settled";
		case "call":
		case "step":
			return row.call.result !== undefined;
		case "results":
			return row.results[0]?.call.result !== undefined;
		default:
			return true;
	}
}

function Smooth<R extends { readonly key: string }>(props: ListProps<R>) {
	// The transcript's rows: the bench draws no others.
	return <PlainList {...props} settled={settled as unknown as (row: R) => boolean} />;
}

export default {
	about: "smooth-safari f998b0e8ff: 1.13.0's list, settled rows on layers of their own during a flick",
	code: "spans",
	rows: "today",
	List: Smooth,
	layers: () => document.querySelectorAll("[data-row-layer]").length,
} satisfies ListPlug;
