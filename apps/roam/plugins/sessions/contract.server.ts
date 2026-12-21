// The sessions plugin's contract for server facets (`@earendil-works/pi-roam/v1/server/sessions`): what other plugins'
// server code uses of sessions, including optional cleanup after permanent session removal (`SessionRemoved`).

import type { Ctx, PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import { sessionsPlugin } from "./plugin.ts";

/** A repeatable cleanup after worker removal and before the agent thing's rows are deleted. */
export type SessionRemovedStep = (session: SessionId, context: Ctx<PiRoamPrincipal>) => Promise<void>;

/** Cleanup steps in plugin order. A failure keeps the agent thing's rows and retries its deletion hook. */
export const SessionRemoved = sessionsPlugin.registry<SessionRemovedStep, readonly SessionRemovedStep[]>("removed", {
	version: 1,
});

export { modelOfferedCheck } from "./choice-checks.ts";
export { nearestDefaults } from "./defaults.ts";
