// Home's way into the onboarding app (the onboarding plugin's tour of the owner's real Pi) through Craft an app (its
// tile, "Craft an app instead"): it opens Craft an app (`CRAFT_PATH`), but on a new Pi its very first tap opens the
// onboarding's craft track: first while the owner's onboarding lists no craft track (`Onboarding.tracks`, kept by the
// onboarding plugin, which opening the track starts), so the next tap opens Craft an app itself. Only for Pi's owner
// while the onboarding app is registered; without it Craft an app always goes to `CRAFT_PATH`. Show me around is the
// onboarding plugin's own chip (`ShowAround`).

import { Onboarding, OnboardingApp } from "@earendil-works/p4/v1/onboarding";
import { Apps, homePath, useHeld, useMe, useRegistry } from "@earendil-works/p4/v1/web";
import { CRAFT_PATH } from "./destinations.ts";

/** The onboarding's craft track: where the first Craft an app tap goes. */
const CRAFT_TRACK = homePath(["craft"], OnboardingApp);

/** What Home reads of the owner's onboarding: the tracks they began. */
const TRACKS = ["tracks"] as const;

/** Where Craft an app goes now for the reader (see the file's head). */
export function useCraftPath(): string {
	const me = useMe();
	const apps = useRegistry(Apps);
	const offered = me?.kind === "person" && me.owner && apps?.byId.has(OnboardingApp) === true;
	const held = useHeld(Onboarding, offered ? {} : undefined, TRACKS);
	// Read on every path, as the hold reads it; while it loads (or fails) Craft an app opens itself.
	const tracks = held.kind === "ready" ? held.held.data.tracks : undefined;
	const firstCraft = tracks !== undefined && !tracks.some((progress) => progress.track === "craft");
	return offered && firstCraft ? CRAFT_TRACK : CRAFT_PATH;
}
