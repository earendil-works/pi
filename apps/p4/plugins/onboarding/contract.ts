// The onboarding plugin's contract (`@earendil-works/p4/v1/onboarding`): its app's name, the tracks and steps, and the
// owner's onboarding (`Onboarding`), and its messages for the German catalog. Data only: every facet imports it.

import { arr, bool, method, nullable, obj, oneOf, Server, type Static, WorkspaceId } from "@earendil-works/p4/v1";
import { onboardingPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** The onboarding app (`pi.onboarding.app`): the tour of the owner's real Pi, drawn at home; not listed. */
export const OnboardingApp = onboardingPlugin.app("app");

/**
 * Which tour: `coding` (hands-on, every step, from Coding's Show me around) or `craft` (guided, a few screens ending in
 * Craft an app, from Home's first Craft an app tap). Each has its own session and progress.
 */
export const Track = oneOf("coding", "craft");

/** Which tour (see `Track`). */
export type Track = Static<typeof Track>;

/** Every step, in the order the coding track walks them (the craft track walks some of them, in the same order). */
export const TOUR_STEPS = [
	"logo",
	"things",
	"provider",
	"machine",
	"defaults",
	"tools",
	"agents",
	"skills",
	"places",
	"session",
	"agent",
	"make",
	"share",
	"anywhere",
	"project",
	"instructions",
	"plugins",
] as const;

/** A step of the tour (see `TOUR_STEPS`). */
export const TourStep = oneOf(...TOUR_STEPS);

/** A step of the tour (see `TOUR_STEPS`). */
export type TourStep = Static<typeof TourStep>;

/**
 * Where an owner stands in one track: its session (`null`: none made yet), the step they last reached
 * and whether they reached its end.
 */
export const TrackProgress = obj({ track: Track, workspace: nullable(WorkspaceId), step: TourStep, finished: bool() });

/** Where an owner stands in one track (see `TrackProgress`). */
export type TrackProgress = Static<typeof TrackProgress>;

/**
 * The calling owner's onboarding, owners only: their progress per track (`tracks`, one entry per track they began,
 * theirs alone; no `craft` entry: they never opened the craft track). `open` makes the track's session in Global on its
 * first call, and again once it was archived or removed, and answers it; `reach` records the step reached; `finish`
 * that the track's end was reached; `restart` (for now, while the tour is built) starts the track again at `step`:
 * no session, nothing finished, a new session made when `step` comes after the session step (the page archives the
 * old one first).
 */
export const Onboarding = onboardingPlugin.remote("tracks", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: { tracks: arr(TrackProgress) },
	methods: {
		open: method(obj({ track: Track }), WorkspaceId),
		reach: method(obj({ track: Track, step: TourStep })),
		finish: method(obj({ track: Track })),
		restart: method(obj({ track: Track, step: TourStep })),
	},
});
