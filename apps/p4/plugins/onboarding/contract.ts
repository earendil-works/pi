// The onboarding plugin's contract (`@earendil-works/p4/v1/onboarding`): the app building guide's name and the owner's
// onboarding (its paths' places, its session and whether the owner was shown around), for the page and other plugins,
// the tour among them. Data only: every facet imports it.

import { bool, method, nul, obj, oneOf, Server, type Static, union, WorkspaceId } from "@earendil-works/p4/v1";
import { onboardingPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** The app building guide (`pi.onboarding.app`): a top-level app, the main chat area alone, no rail. */
export const OnboardingApp = onboardingPlugin.app("app");

/** The app building place: it opens with the guide (`server.ts`). Made only by this plugin's server, on Start. */
export const BuildPlace = onboardingPlugin.workspace("build", { leaf: false, input: obj({}) });

/** A path: code with Pi, or build an app. */
export const PathName = oneOf("coding", "build");

/** A path (see `PathName`). */
export type PathName = Static<typeof PathName>;

/**
 * The owner's onboarding. `open` makes path `path`'s workspace on its first call (and again once it was archived or
 * removed) and answers where the path starts: the coding path in Pi, its onboarding session made beside the owner's
 * other sessions; the app building path at its place, a `BuildPlace`, which opens with the app building guide.
 * `session` is the onboarding session (`null`: none yet); `shown` whether the owner went to it once (`markShown`, called
 * by whoever shows them around: the tour plugin). `restart` archives the onboarding session and starts the coding path
 * over: the next `open` makes a new one, and the owner counts as not shown around again.
 */
export const OnboardingPlaces = onboardingPlugin.remote("places", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: { session: union([WorkspaceId, nul()]), shown: bool() },
	methods: {
		open: method(obj({ path: PathName }), WorkspaceId),
		markShown: method(),
		restart: method(),
	},
});
