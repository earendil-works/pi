// The sign-in plugin's contract for server code (`@earendil-works/p4/v1/server/sign-in`, target §10).
// A token is `<id>.<secret>`, its secret kept only as its hash. Server code only: none of them checks a caller.

import type { Ctx } from "@earendil-works/p4/v1";
import {
	arr,
	bool,
	EpochMs,
	type MessageData,
	method,
	nul,
	obj,
	oneOf,
	opt,
	ordered,
	P4Principal,
	PersonId,
	queries,
	SignInId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { type HttpRequest, type HttpResponse, PluginRosterScope } from "@earendil-works/p4/v1/server";
import { PersonSignIns } from "./contract.ts";
import { signInPlugin } from "./plugin.ts";

/** Where every provider's routes live: `/_p4/sign-in/<name>/` and below, public. */
export const SIGN_IN_PREFIX = "/_p4/sign-in/";

/** A person's id, as `SignIns` selects by it: never empty. */
const SignedInPerson = str<PersonId>({ min: 1 });

/** A sign-in as `SignIns` shows it: never its token or hash. */
const SignInRow = obj({
	signIn: SignInId,
	/** The identity it signed in as: the provider (`owner`, a plugin's) and the subject that proved it. */
	provider: str(),
	subject: str(),
	label: str(),
	kind: oneOf("browser", "device"),
	principal: P4Principal,
	createdAt: EpochMs,
	lastUsedAt: EpochMs,
});

/**
 * How long a URL token lasts: `once`, its first request within 60 s (a link followed at once: a download, an attach);
 * `hour` and `day`, every request within an hour or a day (what a media element's ranged reads need: each seek is a
 * request of its own).
 */
export const UrlTokenLasts = oneOf("once", "hour", "day");

/** How long a URL token lasts (see `UrlTokenLasts`). */
export type UrlTokenLasts = Static<typeof UrlTokenLasts>;

/**
 * The server's sign-ins (one per server): their rows as named queries, every person's counted (`people`), issue,
 * verify, revoke, and URL tokens for navigations that carry no header (a download, a terminal attach, a media
 * element's reads).
 */
export const SignIns = signInPlugin.local("sign-ins", {
	version: 2,
	params: {},
	members: {
		/**
		 * The sign-ins' rows: `ofPersonByLastUse`, one person's, the latest used first, then by id (index
		 * `by_person_last_used`); `ofIdentity`, one identity's (index `by_identity`); `all`, every one, by id.
		 */
		rows: queries(SignInRow, {
			ofPersonByLastUse: obj({ person: SignedInPerson }),
			ofIdentity: obj({ provider: str(), subject: str() }),
			all: obj({}),
		}),
		/**
		 * Every person's sign-ins counted: one row per person with at least one, by person id, live; a sign-in used, made
		 * or ended changes only its person's row.
		 */
		people: ordered(PersonSignIns, { key: ["person"], order: ["person"] }),
		/**
		 * A new sign-in for person `person` (named `name` now) as identity (`provider`, `subject`): its id and its
		 * token (shown once, kept only hashed). The principal it authenticates as is that person's, with the sign-in's
		 * id (`signIn`).
		 */
		issue: method(
			obj({
				person: SignedInPerson,
				name: str(),
				provider: str(),
				subject: str(),
				label: str(),
				kind: oneOf("browser", "device"),
			}),
			obj({ signIn: SignInId, token: str() }),
		),
		/** The principal `token` authenticates as, or `null` (unknown, revoked, expired, malformed). */
		verify: method(str(), union([P4Principal, nul()])),
		/**
		 * Ends sign-in `signIn` of person `person` at once: its token authenticates nothing more, and its open links
		 * close. Whether it ended one: `false` when `person` has no sign-in `signIn` (another's is never ended).
		 */
		revoke: method(obj({ person: SignedInPerson, signIn: SignInId }), bool()),
		/**
		 * Ends every sign-in of the persons `persons` (removed from the Pi, or an owner's End sign-ins), in one write.
		 *
		 */
		revokeOf: method(obj({ persons: arr(SignedInPerson) })),
		/**
		 * A URL for `path` that authenticates as sign-in `signIn` (the person calling, passed by the object that asks),
		 * lasting as `lasts` says (`once` when left out); it ends with its sign-in.
		 */
		urlToken: method(
			obj({ signIn: SignInId, path: str({ min: 1 }), lasts: opt(UrlTokenLasts) }),
			obj({ url: str() }),
		),
	},
});

/** What `SignInFlow.complete` answers: a sign-in issued for the person, or why none was. */
const Completed = union([
	obj({
		kind: oneOf("signed-in"),
		person: PersonId,
		issued: obj({ signIn: SignInId, token: str() }),
	}),
	obj({ kind: oneOf("refused"), reason: oneOf("unknown", "removed") }),
]);

/**
 * What a provider calls once someone proved who they are: `complete` maps the identity (provider,
 * subject) to a person (making one for a new subject with `makes: "person"`, refusing it with `"none"`), replaces the
 * provider's groups of that person when it names them, and issues a sign-in; `identify` maps an identity to a person
 * the provider already knows (the owner link's: the machine's owner); `revokeIdentity` ends every sign-in of an
 * identity.
 */
export const SignInFlow = signInPlugin.local("flow", {
	// 2: `syncPeople` enrolls a verified roster without issuing sign-ins.
	version: 2,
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
		identify: method(obj({ provider: str({ min: 1 }), subject: str({ min: 1 }), person: SignedInPerson })),
		revokeIdentity: method(obj({ provider: str({ min: 1 }), subject: str({ min: 1 }) })),
		/** Reconciles a verified roster in one scope of a plugin and associates the resulting people with their identities. */
		syncPeople: method(
			obj({
				source: PluginRosterScope,
				exclude: opt(str()),
				members: arr(obj({ subject: str({ min: 1 }), name: str({ min: 1, max: 200 }) })),
			}),
		),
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
export const SignInProviders = signInPlugin.registry<SignInProvider, ReadonlyMap<string, SignInProvider>>("providers", {
	version: 1,
});
