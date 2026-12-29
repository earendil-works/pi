// The sign-in plugin's contract (`@earendil-works/pi-roam/v1/sign-in`, target §10): its page objects.
// A sign-in shown to a page never carries its token or hash.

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
} from "@earendil-works/pi-roam/v1";
import { signInPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/**
 * One of the caller's sign-ins: its id, the provider it came through and that provider's title (`via`, as people read
 * it; none for a provider that is gone), its label (the browser and system it was made on, empty when its browser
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
 * `more`); `revoke({ signIn })` ends one of them (its links close); `linkDevice({ origin })` makes a one-time link that
 * signs another device in as them. One object per person, whichever device holds it, so it says nothing of the
 * device's own: a page knows its sign-in by its token (`pageSignIn`). A person's only: a worker (a session's agents)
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
		/**
		 * A new device link for the caller, made on their page at `origin` (`location.origin`): `url`, which signs one
		 * browser in as them once within 10 minutes (until `expiresAt`), replacing their previous unused one. At the
		 * page's origin when it is one of the Pi's host names besides loopback (its public address), else at the first
		 * of them, else at the page's loopback origin; refused (`linkNoAddress`) on a page a relay serves when the Pi
		 * has no host name, and to a sign-in that ended or whose provider says its sign-ins make none
		 * (`linkNotHere`).
		 */
		linkDevice: method(obj({ origin: str({ min: 1 }) }), obj({ url: str(), expiresAt: EpochMs })),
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
	version: 1,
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
