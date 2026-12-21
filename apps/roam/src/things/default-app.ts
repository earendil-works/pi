// The install's default app (target §21, "Home"): which app home draws when the address names none, set by an owner.
// One row in the things store (`pi.things.home`). A stored id no app has now is skipped by the page host. Data only:
// every host imports it.

import { method, nul, obj, Server, union, ViewId } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * The install's default app, for every signed-in person: `app` its id (`null`: none set, the first app by plugin
 * name draws home). The tick `set`, granted to owners only (live with their flag), gives `setApp`.
 */
export const DefaultApp = thingsPlugin.remote("default-app", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { app: union([ViewId, nul()]) },
	methods: {
		/** Makes `app` (a view id's characters) what home draws for everyone whose address names none. */
		setApp: method(obj({ app: ViewId })),
	},
	ticks: { set: { label: messages.message("tickSetHome"), gives: ["setApp"] } },
});
