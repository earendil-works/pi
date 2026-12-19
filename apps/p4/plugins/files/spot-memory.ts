// The Files pane's last spot per conversation of a session, on this device (a stored page slot per session): the pane
// writes the spot it shows for the conversation it shows, and picking another conversation goes to that one's last
// spot, so a folder browsed to in one conversation is there again when the person comes back to it. A conversation shown
// at its start has no spot kept: the start follows where it works.

import { map, obj, type SessionId } from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { usePageSlot } from "@earendil-works/p4/v1/web";
import { useCallback, useMemo } from "react";
import { FilePath } from "./contract.ts";
import type { FilesSpot } from "./spot.ts";
import { filesWeb } from "./web-plugin.ts";

/** The last spot per conversation, by its key: what the pane showed it at. */
type Spots = { readonly [conversation: string]: FilesSpot };

/** The spots of a session's conversations on this device, per session. */
const SessionSpots = filesWeb.pageSlot<Spots>("conversation-spots", {
	initial: {},
	stored: { version: 1, schema: map(obj({ machine: MachineId, path: FilePath })) },
});

/** A session's spots: each conversation's last, and the pane's write of the one it shows. */
export type SpotMemory = {
	/** Conversation `conversation`'s last spot; none: its start. */
	readonly spotOf: (conversation: ConversationKey) => FilesSpot | undefined;
	/** Keeps `spot` as conversation `conversation`'s last (none: its start, the kept one dropped). */
	readonly keep: (conversation: ConversationKey, spot: FilesSpot | undefined) => void;
};

/** Session `session`'s spots on this device (see the file's head): one object while they stay. */
export function useSpotMemory(session: SessionId): SpotMemory {
	const [spots, setSpots] = usePageSlot(SessionSpots, session);
	const keep = useCallback(
		(conversation: ConversationKey, spot: FilesSpot | undefined) =>
			setSpots((before) => {
				const kept = Object.hasOwn(before, conversation) ? before[conversation] : undefined;
				if (spot === undefined) {
					if (kept === undefined) return before;
					const { [conversation]: _dropped, ...rest } = before;
					return rest;
				}
				if (kept !== undefined && kept.machine === spot.machine && kept.path === spot.path) return before;
				return { ...before, [conversation]: spot };
			}),
		[setSpots],
	);
	return useMemo(
		() => ({
			// A stored record's keys are the browser's: an inherited property is no conversation's.
			spotOf: (conversation: ConversationKey) =>
				Object.hasOwn(spots, conversation) ? spots[conversation] : undefined,
			keep,
		}),
		[spots, keep],
	);
}
