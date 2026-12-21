// Shared names for Radius: the plugin's `pi.radius.<short>` names (target §2) and its Pi sign-in provider.
// This module imports no other Radius file, so code declaring or using these names can import it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const radiusPlugin = plugin("pi.radius");

/** The Radius shell's sign-in route name, also the default roster namespace and the provider on older sign-ins. */
export const RADIUS_SIGN_IN_PROVIDER = "radius";
