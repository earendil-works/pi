// A relay's address of this Pi (test code): once turned on, the Pi's best public address is `RELAY_BASE`, as while
// Radius's remote access is on.

import { bool, method, nul, obj, opt, Server, str } from "@earendil-works/pi-roam/v1";
import { relayAddressPlugin } from "./plugin.ts";

/** Where the relay reaches this Pi. */
export const RELAY_BASE = "https://pi.relay.test";

/** The relay reaching this Pi while it is on (off at first): at `base`, a relay's page of it, or `RELAY_BASE`. */
export const RelayAddress = relayAddressPlugin.remote("address", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: {},
	methods: { turn: method(obj({ on: bool(), base: opt(str()) }), nul()) },
});
