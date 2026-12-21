// `againWhen` (target §6): how a part follows live state that isn't a grant (an MCP server's tools, a skills folder).
// The part is called again only when a decision on a watched value changes.

import { BACKGROUND_CONTEXT, type NativeWatchable, reportError, withCancel } from "@earendil-works/pi-roam/v1";
import type { HarnessPart } from "./harness-part.ts";

/**
 * A part's `again`: watches each of `watchables` and calls `refresh` when `decides` answers, for one of their values,
 * something other than (`!==`) what it answered for that watchable's value the part was given with.
 */
export function againWhen<T, D>(
	watchables: readonly NativeWatchable<T>[],
	decides: (value: T) => D,
): NonNullable<HarnessPart["again"]> {
	return (refresh) => {
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		let refreshed = false;
		const watch = async (source: NativeWatchable<T>, given: D): Promise<void> => {
			// The watch ends with `context` (Chord §11): the stop cancels it, also while the watch attaches.
			const handle = await source.watch(context);
			handle.start(async (call) => {
				if (refreshed || call.kind !== "value" || decides(call.value) === given) return;
				// One refresh: the part, called again, gives a new `again` for the new values.
				refreshed = true;
				refresh();
			});
		};
		// Decided now, on the values the part was just given with: a change while the watches attach still counts.
		for (const source of watchables) {
			watch(source, decides(source.value)).catch((error: unknown) => {
				if (context.abortSignal?.aborted !== true)
					reportError("pi-roam harness: againWhen", error, BACKGROUND_CONTEXT);
			});
		}
		return () => cancel("the part was given again");
	};
}

/**
 * One `again` of several (`againWhen`s over watchables of different types): each follows its own, the part is called
 * again once, at the first refresh any asks for, and the stop stops them all.
 */
export function againAll(...agains: readonly NonNullable<HarnessPart["again"]>[]): NonNullable<HarnessPart["again"]> {
	return (refresh) => {
		// Two changes at once (a configure of both values) would otherwise call the part twice.
		let refreshed = false;
		const once = () => {
			if (refreshed) return;
			refreshed = true;
			refresh();
		};
		const stops = agains.map((again) => again(once));
		return () => {
			for (const stop of stops) stop();
		};
	};
}
