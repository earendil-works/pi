// The Radius plugin's contract for server code (`@earendil-works/p4/v1/server/radius`): the owner's Radius sign-in as
// server code uses it (`RadiusAccess`), never sent to a worker or a page.

import type { Context } from "@earendil-works/p4/v1";
import { radiusPlugin } from "./plugin.ts";

export * from "./contract.ts";

/**
 * This Pi's Radius sign-in as server code uses it, the owner's: the gateway it is signed in to (an `https:` origin), the
 * organization the owner's machines are listed and enrolled in, and a bearer for Radius's API and client channels,
 * fresh at each call (the contributor refreshes it before it expires). Never sent to a worker or a page.
 */
export type RadiusAccessValue = {
	readonly gateway: string;
	readonly organization: string;
	token(context: Context): Promise<string>;
};

/**
 * The owner's Radius access: `undefined` while this Pi isn't signed in to Radius. The Radius plugin contributes a
 * watchable of it (`undefined` while signed out), so signing in and out change it on a running server; a reader stops
 * using what it opened with an access that is gone. Contributor: the Radius plugin, the one served (a second
 * contribution is reported as a conflict). Consumers: the Radius plugin's machines, channels and MCP servers, and the
 * backup plugin's Radius target.
 */
export const RadiusAccess = radiusPlugin.registry<RadiusAccessValue | undefined, RadiusAccessValue | undefined>(
	"access",
	{ version: 1 },
);
