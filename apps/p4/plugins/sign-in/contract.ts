// The sign-in plugin's promised page object (`/v1`, target §10): `MySignIns`, the caller's own sign-ins as `/me` shows
// them (each with its provider and how it reads, its label and times, never its token or hash), the sign-in the caller
// is on now, and ending one of them. Server code uses `SignIns` (`contract.server.ts`); a page signs itself out at
// `SIGN_OUT_PATH`.

import {
	bool,
	listOf,
	MessageSchema,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	remote,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";

/**
 * One of the caller's sign-ins: its id, the provider it came through and that provider's title (`via`, as people read
 * it; none for a provider no longer there), its label (the browser and system it was made on, empty when its browser
 * named neither, or a device's name), its kind, when made and last used.
 */
export const MySignIn = obj({
	id: str(),
	provider: str(),
	via: opt(MessageSchema),
	label: str(),
	kind: oneOf("browser", "device"),
	created: num(),
	lastUsed: num(),
});

/** One of the caller's sign-ins (see `MySignIn`). */
export type MySignIn = Static<typeof MySignIn>;

/**
 * A person's own sign-ins, for themselves: `current`, the sign-in this caller is on (`null` once it ended, or for a
 * principal on none); `list`, the others, the latest used first (pages of it loaded with `more`); `revoke({ id })` ends
 * one of them (its links close). A person's only: a worker or the server is refused.
 */
export const MySignIns = remote("sign-in.mine", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { current: union([MySignIn, nul()]), list: listOf(MySignIn) },
	methods: {
		/** Loads the next page of `list`. */
		more: method(),
		/** Ends sign-in `id` of the caller's: true when it ended one, false for an id the caller has none of. */
		revoke: method(obj({ id: str() }), bool()),
	},
});
