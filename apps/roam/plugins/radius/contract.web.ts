// The Radius plugin's web contract (`@earendil-works/pi-roam/v1/web/radius`, target §18): the components it offers others, as
// tokens (its symbol, its sign-in); their implementations come with the plugin's web facet (`Components`).

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { SignInPressState } from "@earendil-works/pi-roam/v1/web/auth";
import type { ReactNode } from "react";

/** The plugin's names on the page: its component tokens. */
const radiusWeb = plugin("pi.radius");

/**
 * Radius's symbol (`radius-symbol.tsx`), decorative (its name stands beside it), in the page's four logo tokens, at the
 * place's `--provider-mark-size`, else the icon size: the brand only this plugin supplies, which the providers' marks
 * draw for pi-ai's built-in provider type `radius` (absent with this plugin off: they draw its letter or the brain
 * icon instead).
 */
export const RadiusMark = radiusWeb.component<Record<never, never>>("mark");

/** What Radius's sign-in takes: the Pi it signs in, what follows once signed in, and the card it draws as the press stands. */
export type RadiusSignInProps = {
	readonly pi: WorkspaceId;
	readonly onDone?: () => void;
	readonly children: (press: SignInPressState) => ReactNode;
};

/**
 * Radius's sign-in (`radius-sign-in.tsx`): Pi `pi`'s Radius sign-in, whose card the caller draws as Auth's sign-in press
 * stands, so a page offers Radius without driving the Radius thing itself. A failure says why under the card. While the
 * Radius thing loads, or for someone who can't manage it, the sign-in is loading; nothing with no Radius thing in the Pi.
 */
export const RadiusSignIn = radiusWeb.component<RadiusSignInProps>("sign-in");
