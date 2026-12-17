// The onboarding's way through Home's Craft an app (`CraftTrackWay`, Home's `craft` part): on a new Pi its very first
// tap opens the craft track, while the owner's onboarding lists no craft track (`Onboarding.tracks`; opening the track
// begins it), so the next tap opens Craft an app itself. Only for Pi's owner; for anyone else, and while the tracks are
// read (or can't be), Craft an app opens itself.

import { homePath, useHeld, useMe } from "@earendil-works/p4/v1/web";
import type { CraftWayProps } from "@earendil-works/p4/v1/web/home";
import { useEffect } from "react";
import { Onboarding, OnboardingApp } from "./contract.ts";

/** The craft track: where the first Craft an app tap goes. */
const CRAFT_TRACK = homePath(["craft"], OnboardingApp);

/** What the way reads of the owner's onboarding: the tracks they began. */
const TRACKS = ["tracks"] as const;

/** Tells Home where Craft an app's next tap goes (see the file's head); draws nothing. */
export function CraftTrackWay({ onPath }: CraftWayProps) {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const held = useHeld(Onboarding, owner ? {} : undefined, TRACKS);
	// Read on every path, as the hold reads it.
	const tracks = held.kind === "ready" ? held.held.data.tracks : undefined;
	const firstCraft = tracks !== undefined && !tracks.some((progress) => progress.track === "craft");
	const path = owner && firstCraft ? CRAFT_TRACK : null;
	useEffect(() => onPath(path), [onPath, path]);
	return null;
}
