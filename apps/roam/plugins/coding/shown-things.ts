// What the agents show the people viewing a session (target §6, "Looking around"): the session frame's area opens each
// thing the agents' `open` emits for its session (`ShownThings`), and each side entry a tool opened (a terminal
// `pi__terminals__tools__open` opened), without taking the focus, whichever conversation the
// frame shows (a subagent's too). An event: only the pages showing the session then; a page opening it later has the
// call's card.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ShownThings } from "@earendil-works/pi-roam/v1/harness";
import type { SidePartToken } from "@earendil-works/pi-roam/v1/web";
import { useEvents, useHeld } from "@earendil-works/pi-roam/v1/web";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";

/** A hold reading no state member: `ShownThings` has an event only. */
const NO_READ = [] as const;

/** Opens in `side` each thing and side entry the agents show to the people viewing `session` (see the file's head). */
export function useShownThings(session: SessionId, side: SessionSide): void {
	const hold = useHeld(ShownThings, { session }, NO_READ);
	// Every holder reads (`ShownThings`' Read is the agent thing's, which each of its ticks gives).
	const read = hold.kind === "ready" ? hold.held.can.read : undefined;
	useEvents(read?.shown, ({ value }) => side.open(value.thing, { focus: false }));
	// A side entry by its token's name (a token is its name), at the value its own route shape formats: a terminal's id.
	useEvents(read?.shownPart, ({ value }) =>
		side.open({ part: value.part } as SidePartToken<string>, value.value, { focus: false }),
	);
}
