// The Radius plugin's contract for server code (`@earendil-works/p4/v1/server/radius`): the owner's sign-in to Radius
// as server code uses it (`RadiusAccess`), never sent to a worker or a page.

import type { Context } from "@earendil-works/p4/v1";
import { radiusPlugin } from "./plugin.ts";

/**
 * This Pi's sign-in to Radius as server code uses it, the owner's: the gateway it goes to (an `https:` origin), the
 * principal it was verified as and that principal's organization (the owner's machines are listed and enrolled in it;
 * Radius names the owner of a relayed channel by both), and a bearer for Radius's API and client channels, fresh at
 * each call (its Radius account's request auth, which the providers plugin refreshes before it expires; a bearer of
 * another principal is never answered). Never sent to a worker or a page.
 */
export type RadiusAccessValue = {
	readonly gateway: string;
	readonly principal: string;
	readonly organization: string;
	token(context: Context): Promise<string>;
};

/**
 * The owner's Radius access: `undefined` while this Pi isn't signed in to Radius (or must sign in again: its Radius
 * account signs in to another account now). The Radius plugin contributes a watchable of it, so signing in and out
 * change it on a running server (each sign-in a new value); a reader stops using what it opened with an access that
 * is gone. Contributor: the Radius plugin, the one served (a second contribution is reported as a conflict).
 * Consumers: the Radius plugin's machines, channels and MCP servers, and the backup plugin's Radius target.
 */
export const RadiusAccess = radiusPlugin.registry<RadiusAccessValue | undefined, RadiusAccessValue | undefined>(
	"access",
	// 2: the verified principal.
	{ version: 2 },
);
