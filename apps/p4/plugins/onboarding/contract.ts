// The onboarding plugin's contract (`@earendil-works/p4/v1/onboarding`): its app's name, the tracks and steps, and the
// owner's onboarding (`Onboarding`), and its messages for the German catalog. Data only: every facet imports it.

import {
	arr,
	bool,
	EpochMs,
	method,
	nullable,
	obj,
	oneOf,
	Server,
	type Static,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { onboardingPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** The onboarding app (`pi.onboarding.app`): the tour of the owner's real Pi, drawn at home; not listed. */
export const OnboardingApp = onboardingPlugin.app("app");

/**
 * Which tour: `coding`, the one there is (hands-on, every step, from Home's and Coding's Show me around). It names the
 * tour in the address and keys its session and progress, so another tour can come with its own.
 */
export const Track = oneOf("coding");

/** Which tour (see `Track`). */
export type Track = Static<typeof Track>;

/** Every step, in the order the tour walks them. */
export const TOUR_STEPS = [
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
	"anywhere",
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
 * theirs alone) and when their onboarding began (`startedAt`: the first time it was held, stamped by the server then;
 * `null` only until that lands). Show me around is offered while no track is finished and for 48 hours from
 * `startedAt` (`showsAround`). `open` makes the track's session in Global on its
 * first call, and again once it was archived or removed, and answers it; `reach` records the step reached; `finish`
 * that the track's end was reached.
 */
export const Onboarding = onboardingPlugin.remote("tracks", {
	// 2: the craft track and the steps share (as a step), project, instructions and plugins gone. 3: restart gone.
	// 4: `startedAt`.
	version: 4,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: { tracks: arr(TrackProgress), startedAt: nullable(EpochMs) },
	methods: {
		open: method(obj({ track: Track }), WorkspaceId),
		reach: method(obj({ track: Track, step: TourStep })),
		finish: method(obj({ track: Track })),
	},
});
