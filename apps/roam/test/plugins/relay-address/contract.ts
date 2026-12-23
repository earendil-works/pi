// A relay's address of this Pi (test code): once turned on, the Pi's best public address is `RELAY_BASE`, as while
// Radius's remote access is on.

import { bool, method, nul, obj, Server } from "@earendil-works/pi-roam/v1";
import { relayAddressPlugin } from "./plugin.ts";

/** Where the relay reaches this Pi. */
export const RELAY_BASE = "https://pi.relay.test";

/** The relay reaching this Pi at `RELAY_BASE` while it is on (off at first). */
export const RelayAddress = relayAddressPlugin.remote("address", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: {},
	methods: { turn: method(obj({ on: bool() }), nul()) },
});
