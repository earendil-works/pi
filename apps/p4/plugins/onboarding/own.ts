// The onboarding plugin's own names, which its facets share: not its public API (its contract files), so no other
// plugin imports them. The coding path's onboarding session sits in Pi beside the owner's other sessions; the app
// building path has a place of its own, so what onboarding adds there (instructions, tools) reaches only its sessions.

import { bool, method, nul, obj, str, union, WorkspaceId } from "@earendil-works/p4/v1";
import { PathName } from "./contract.ts";
import { onboardingPlugin } from "./plugin.ts";

/** Each path's workspace, once made: the coding path's onboarding session, the app building place. One row per path. */
export const Places = onboardingPlugin.table("places", {
	version: 1,
	columns: { path: str(), workspace: WorkspaceId },
	key: ["path"],
});

/** Whether the owner was shown around: a row once they were (one row, keyed `"owner"`). */
export const Shown = onboardingPlugin.table("shown", { version: 1, columns: { slot: str() }, key: ["slot"] });

/** The places' record. Server code of this plugin only: it checks no caller. */
export const PlacesStore = onboardingPlugin.local("places-store", {
	version: 1,
	params: {},
	members: {
		/** The onboarding session as recorded, live (`null`: none yet). */
		session: union([WorkspaceId, nul()]),
		/** Whether the owner was shown around, live. */
		shown: bool(),
		/** Path `path`'s workspace as recorded (`null`: none yet). */
		placeOf: method(obj({ path: PathName }), union([WorkspaceId, nul()])),
		/** Records `workspace` as path `path`'s. */
		record: method(obj({ path: PathName, workspace: WorkspaceId })),
		/** Records that the owner was shown around. */
		markShown: method(),
		/** Forgets the onboarding session and that the owner was shown around. */
		forget: method(),
	},
});
