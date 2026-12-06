// The install's default app (target §21, "Home"): which app home draws when the address names none (and, with
// preferences, the person has no choice of their own), set by an owner for everyone on this Pi. One row in the things
// store (`@earendil-works/p4-things.home`); every person holds `DefaultApp` to read it, and only an owner's reference
// has `setApp`. A stored id no app has now is skipped by the page host. Data only: every host imports it.

import { method, nul, obj, Server, union, ViewId } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * The install's default app, for every signed-in person: `app` its id (`null`: none set, the first global app by plugin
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
