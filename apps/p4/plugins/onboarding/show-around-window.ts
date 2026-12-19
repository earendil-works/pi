// When Show me around is offered (`showsAround`): until the owner finished a track, and for `SHOW_AROUND_FOR` from when
// their onboarding began (`Onboarding`'s `startedAt`, stamped the first time it is held). Past either, the chip under
// a new session's composer draws nothing and Home's tile is withdrawn, so Home shows Coding alone.

import type { EpochMs } from "@earendil-works/p4/v1";
import type { TrackProgress } from "./contract.ts";

/** How long from the onboarding's start Show me around is offered: 48 hours. */
export const SHOW_AROUND_FOR = 48 * 60 * 60 * 1000;

/**
 * Whether Show me around is offered at `now`: no track finished, and `startedAt` (`null`: not stamped yet, so just
 * begun) less than `SHOW_AROUND_FOR` ago.
 */
export function showsAround(tracks: readonly TrackProgress[], startedAt: EpochMs | null, now: number): boolean {
	if (tracks.some((track) => track.finished)) return false;
	return startedAt === null || now - startedAt < SHOW_AROUND_FOR;
}
