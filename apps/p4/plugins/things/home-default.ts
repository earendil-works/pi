// The install's default home view (target §21, "Home"): which of the home views `/` shows when the address names none
// (and, with preferences, the person has no choice of their own), set by an owner for everyone on this Pi. One row in
// the things store (`things.home`); every person holds `HomeDefault` to read it, and only an owner's reference has
// `setView`. A stored id no home view has now is skipped by the view order. Data only: every host imports it.

import { method, nul, obj, remote, Server, str, union } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** A view id's characters (the base's `VIEW_ID`, which a test holds it to): the wire's check of what is stored. */
const VIEW_ID_PATTERN = "^[a-z0-9][a-z0-9._-]{0,63}$";

/**
 * The install's default home view, for every signed-in person: `view` its id (`null`: none set, the first home view by
 * plugin name opens). The tick `set`, granted to owners only (live with their flag), gives `setView`.
 */
export const HomeDefault = remote("things.home-default", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { view: union([str(), nul()]) },
	methods: {
		/** Makes `view` the home view for everyone whose address and choice name none. */
		setView: method(obj({ view: str({ pattern: VIEW_ID_PATTERN }) })),
	},
	ticks: { set: { label: messages.message("tickSetHome"), gives: ["setView"] } },
});
