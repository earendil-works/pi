// The maker of the rc-clock plugin's names (target §2, "Names"): each is `acme.clock.<short>`, each route under
// `/x/acme.clock/`. A module of its own that imports nothing of the plugin's.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const clockPlugin = plugin("acme.clock");

/** Where the clock's page is, and all that belongs to it: the app's scope, so it ends in a slash. */
export const CLOCK_PATH = clockPlugin.route("app/");
