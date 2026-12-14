// The sign-in plugin's contract (`@earendil-works/p4/v1/sign-in`, target §10), its page objects: `MySignIns`, the
// caller's own sign-ins as `/me` shows them (each with its provider and how it reads, its label and times, never its
// token or hash), and ending one of them; `PeopleSignIns`, every person's sign-ins counted for the owners; `signInOf`,
// the sign-in a token names (the server's parse; a page asks `pageSignIn`, `/v1/web/sign-in`). Server code uses
// `SignIns` (`contract.server.ts`); a page signs itself out at `SIGN_OUT_PATH`.

import {
	bool,
	EpochMs,
	int,
	listOf,
	MessageSchema,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	SignInId,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import { signInPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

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
 * `more`); `revoke({ signIn })` ends one of them (its links close). One object per person, whichever device holds it,
 * so it says nothing of the device's own: a page knows its sign-in by its token (`pageSignIn`). A person's only: a
 * worker or the server is refused.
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

/** A person's sign-ins as the owners see them: how many they have now and when one of them was last used. */
export const PersonSignIns = obj({ person: PersonId, count: int({ min: 1 }), lastUsedAt: EpochMs });

/** A person's sign-ins as the owners see them (see `PersonSignIns`). */
export type PersonSignIns = Static<typeof PersonSignIns>;

/**
 * Every person's sign-ins in a few words, for the owners (This Pi's All people, target §10): one row per person with
 * at least one sign-in, live, by person id (a person with none has no row), a whole list (a sign-in's use changes
 * its person's row alone); and ending a person's sign-ins. Owners only (`admitOwner`): any other caller is denied.
 */
export const PeopleSignIns = signInPlugin.remote("people", {
	// 2: `endSignIns` (the things layer's `AllPeople.endSignIns` before). 3: `people` a list.
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/** A list: read only while someone follows it. */
	state: { people: listOf(PersonSignIns) },
	methods: {
		/**
		 * Ends every sign-in of `person` (their links close); they stay a person and may sign in again by a link.
		 * Refused for an owner (`ownerNotSignedOut`): an owner is never signed out here.
		 */
		endSignIns: method(obj({ person: PersonId })),
	},
});

/**
 * The id of the sign-in a token `<id>.<secret>` names (`SignIns.issue`), or `undefined` for a text that is no token.
 *
 */
export function signInOf(token: string): SignInId | undefined {
	const dot = token.indexOf(".");
	// The parse of a token `issue` made: its id is the text before the dot.
	return dot > 0 ? (token.slice(0, dot) as SignInId) : undefined;
}
