// The sign-in plugin's promised page object (`/v1`, target §10): `MySignIns`, the caller's own sign-ins as `/me` shows
// them (each with its provider and how it reads, its label and times, never its token or hash), and ending one of them;
// `signInOf`, the sign-in a token names (the server's parse; a page asks `pageSignIn`, `/v1/web`). Server code uses
// `SignIns` (`contract.server.ts`); a page signs itself out at `SIGN_OUT_PATH`.

import {
	bool,
	EpochMs,
	listOf,
	MessageSchema,
	method,
	obj,
	oneOf,
	opt,
	Server,
	SignInId,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import { signInPlugin } from "./plugin.ts";

/**
 * One of the caller's sign-ins: its id, the provider it came through and that provider's title (`via`, as people read
 * it; none for a provider no longer there), its label (the browser and system it was made on, empty when its browser
 * named neither, or a device's name), its kind, when made and last used.
 */
export const MySignIn = obj({
	signIn: SignInId,
	provider: str(),
	via: opt(MessageSchema),
	label: str(),
	kind: oneOf("browser", "device"),
	createdAt: EpochMs,
	lastUsedAt: EpochMs,
});

/** One of the caller's sign-ins (see `MySignIn`). */
export type MySignIn = Static<typeof MySignIn>;

/**
 * A person's own sign-ins, for themselves: `list`, all of them, the latest used first (pages of it loaded with
 * `more`); `revoke({ signIn })` ends one of them (its links close). One object per person, whichever device holds it, so
 * it says nothing of the device's own: a page knows its sign-in by its token (`pageSignIn`). A person's only: a worker
 * or the server is refused.
 */
export const MySignIns = signInPlugin.remote("mine", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { list: listOf(MySignIn) },
	methods: {
		/** Loads the next page of `list`. */
		more: method(),
		/** Ends sign-in `signIn` of the caller's: true when it ended one, false for an id the caller has none of. */
		revoke: method(obj({ signIn: SignInId }), bool()),
	},
});

/** The id of the sign-in a token `<id>.<secret>` names (`SignIns.issue`), or `undefined` for a text that is no token. */
export function signInOf(token: string): SignInId | undefined {
	const dot = token.indexOf(".");
	// The parse of a token `issue` made: its id is the text before the dot.
	return dot > 0 ? (token.slice(0, dot) as SignInId) : undefined;
}
