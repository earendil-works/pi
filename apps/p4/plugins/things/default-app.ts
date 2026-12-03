// The install's default app (target §21, "Home"): which app home draws when the address names none (and, with
// preferences, the person has no choice of their own), set by an owner for everyone on this Pi. One row in the things
// store (`things.home`); every person holds `DefaultApp` to read it, and only an owner's reference has `setApp`. A
// stored id no app has now is skipped by the page host. Data only: every host imports it.

import { method, nul, obj, remote, Server, str, union } from "@earendil-works/p4/v1";
import { VIEW_ID_PATTERN } from "./contract.ts";
import { messages } from "./messages.ts";

/**
 * The install's default app, for every signed-in person: `app` its id (`null`: none set, the first global app by plugin
 * name draws home). The tick `set`, granted to owners only (live with their flag), gives `setApp`.
 */
export const DefaultApp = remote("things.default-app", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { app: union([str(), nul()]) },
	methods: {
		/** Makes `app` (a view id's characters) what home draws for everyone whose address names none. */
		setApp: method(obj({ app: str({ pattern: VIEW_ID_PATTERN }) })),
	},
	ticks: { set: { label: messages.message("tickSetHome"), gives: ["setApp"] } },
});
