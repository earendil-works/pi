// The sign-in plugin's promised server objects (`/v1/server`, target §10; ERNDL-1272's core): `SignIns` (the
// sign-ins: one row each, a token `<id>.<secret>` whose secret is kept only as its hash), `SignInFlow` (what a provider
// calls once someone proved who they are: an identity to a person, a sign-in issued) and `SignInProviders` (the
// registry each provider contributes its title and routes to, served under `/_p4/sign-in/<name>/`). Server code only:
// none of them checks a caller.

import type { Ctx } from "@earendil-works/p4/v1";
import {
	arr,
	bool,
	defineRegistry,
	local,
	type MessageData,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	P4Principal,
	queries,
	str,
	union,
} from "@earendil-works/p4/v1";
import type { HttpRequest, HttpResponse } from "@earendil-works/p4/v1/server";

/** Where every provider's routes live: `/_p4/sign-in/<name>/` and below, public. */
export const SIGN_IN_PREFIX = "/_p4/sign-in/";

/** A person's id, as `SignIns` selects by it: never empty. */
const PersonId = str({ min: 1 });

/** A sign-in as `SignIns` shows it: never its token or hash. */
const SignInRow = obj({
	id: str(),
	/** The identity it signed in as: the provider (`owner`, a plugin's) and the subject that proved it. */
	provider: str(),
	subject: str(),
	label: str(),
	kind: oneOf("browser", "device"),
	principal: P4Principal,
	created: num(),
	lastUsed: num(),
});

/**
 * The server's sign-ins (one per server): their rows as named queries, issue, verify, revoke, and single-use URL tokens
 * for navigations that carry no header (a download, a terminal attach).
 */
export const SignIns = local("sign-in.sign-ins", {
	version: 1,
	params: {},
	members: {
		/**
		 * The sign-ins' rows: `ofPerson`, one person's, by the time they were made, then by id (one order, also for two
		 * made in one millisecond: index `by_person`); `ofPersonByLastUse`, one person's, the latest used first, then by
		 * id (index `by_person_last_used`); `one`, sign-in `id` (the key); `ofIdentity`, one identity's (index
		 * `by_identity`); `all`, every one, by id.
		 */
		rows: queries(SignInRow, {
			ofPerson: obj({ person: PersonId }),
			ofPersonByLastUse: obj({ person: PersonId }),
			one: obj({ id: str() }),
			ofIdentity: obj({ provider: str(), subject: str() }),
			all: obj({}),
		}),
		/**
		 * A new sign-in for person `person` (its id and name now) as identity (`provider`, `subject`): its id and its
		 * token (shown once, kept only hashed). The principal it authenticates as is that person's, with the sign-in's
		 * id (`signIn`).
		 */
		issue: method(
			obj({
				person: obj({ id: PersonId, name: str() }),
				provider: str(),
				subject: str(),
				label: str(),
				kind: oneOf("browser", "device"),
			}),
			obj({ id: str(), token: str() }),
		),
		/** The principal `token` authenticates as, or `null` (unknown, revoked, expired, malformed). */
		verify: method(str(), union([P4Principal, nul()])),
		/**
		 * Ends sign-in `id` of person `person` at once: its token authenticates nothing more, and its open links close.
		 * Whether it ended one: `false` when `person` has no sign-in `id` (another's is never ended).
		 */
		revoke: method(obj({ person: PersonId, id: str() }), bool()),
		/** Ends every sign-in of the persons `persons` (a cleanup's sign-outs), in one write. */
		revokeOf: method(obj({ persons: arr(PersonId) })),
		/**
		 * A single-use URL for `path` that authenticates as sign-in `signIn` (the person calling, passed by the object
		 * that asks): valid 60 s (a link is followed at once), used up by its first request.
		 */
		urlToken: method(obj({ signIn: str(), path: str({ min: 1 }) }), obj({ url: str() })),
	},
});

/** What `SignInFlow.complete` answers: a sign-in issued for the person, or why none was. */
const Completed = union([
	obj({
		kind: oneOf("signed-in"),
		person: str(),
		issued: obj({ id: str(), token: str() }),
	}),
	obj({ kind: oneOf("refused"), reason: oneOf("unknown", "removed") }),
]);

/**
 * What a provider calls once someone proved who they are (ERNDL-1272): `complete` maps the identity (provider,
 * subject) to a person (making one for a new subject with `makes: "person"`, refusing it with `"none"`), replaces the
 * provider's groups of that person when it names them, and issues a sign-in; `identify` maps an identity to a person
 * the provider already knows (the owner link's: the machine's owner); `revokeIdentity` ends every sign-in of an
 * identity.
 */
export const SignInFlow = local("sign-in.flow", {
	version: 1,
	params: {},
	members: {
		complete: method(
			obj({
				provider: str({ min: 1 }),
				subject: str({ min: 1 }),
				name: str({ min: 1, max: 200 }),
				makes: oneOf("person", "none"),
				groups: opt(arr(str({ min: 1, max: 200 }))),
				label: str(),
				kind: oneOf("browser", "device"),
			}),
			Completed,
		),
		identify: method(obj({ provider: str({ min: 1 }), subject: str({ min: 1 }), person: PersonId })),
		revokeIdentity: method(obj({ provider: str({ min: 1 }), subject: str({ min: 1 }) })),
	},
});

/**
 * A provider's route, under `/_p4/sign-in/<name>/`: public (whoever signs in is no one yet), answered by `handler`.
 * Keyed `"<METHOD> <path>"`, the path relative to the provider's prefix (`"GET /"`, `"POST /token"`).
 */
export type SignInRoute = (request: HttpRequest, ctx: Ctx) => Promise<HttpResponse>;

/** One sign-in provider: its name (its routes' prefix), its title as people see it, and its routes. */
export type SignInProvider = {
	readonly name: string;
	readonly title: MessageData;
	readonly routes: Readonly<Record<string, SignInRoute>>;
};

/** Every sign-in provider by name: one value per provider; a second of one name is reported, the first kept. */
export const SignInProviders = defineRegistry<SignInProvider, ReadonlyMap<string, SignInProvider>>(
	"sign-in.providers",
	{ version: 1 },
);
