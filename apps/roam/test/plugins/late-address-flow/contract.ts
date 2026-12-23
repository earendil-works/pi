// The late address (test code): the scripted sign-in waits for it, so a case sees an attempt that has no address yet.

import { method, Server } from "@earendil-works/pi-roam/v1";
import { lateAddressPlugin } from "./plugin.ts";

/** The provider's sign-in page, the attempt's address once told. */
export const ADDRESS = "https://auth.openai.com/oauth/authorize?client_id=pi";

/** Tells the sign-in waiting its address. */
export const LateAddress = lateAddressPlugin.remote("address", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: {},
	methods: { tell: method() },
});
