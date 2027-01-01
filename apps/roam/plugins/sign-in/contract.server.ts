// The sign-in plugin's contract for server code (`@earendil-works/pi-roam/v1/server/sign-in`, target §10).
// A token is `<id>.<secret>`, its secret kept only as its hash. Server code only: none of them checks a caller.

import type { Ctx } from "@earendil-works/pi-roam/v1";
import {
	arr,
	bool,
	EpochMs,
	evolve,
	type MessageData,
	method,
	nul,
	obj,
	oneOf,
	opt,
	ordered,
	PersonId,
	PiRoamPrincipal,
	queries,
	SignInId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { type HttpRequest, type HttpResponse, PluginRosterScope } from "@earendil-works/pi-roam/v1/server";
import { PersonSignIns } from "./contract.ts";
import { signInPlugin } from "./plugin.ts";

/**
 * Where every provider's routes live: `/_pi-roam/sign-in/<name>/` and below, public; served under the base routes' old
 * prefix too (`/_p4/sign-in/<name>/`, `baseRoutes`).
 */
export const SIGN_IN_PREFIX = "/_pi-roam/sign-in/";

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
	principal: PiRoamPrincipal,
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

/** `SignIns` as 1.12.0 released it, served still (`accepts`, `serveSignIns`): never edited, a change is a next version. */
const SignInsV1 = signInPlugin.local("sign-ins", {
	version: 1,
	params: {},
	members: {
		/**
		 * The sign-ins' rows: `ofPersonByLastUse`, one person's, the latest used first, then by id (index
		 * `by_person_last_used`); `ofIdentity`, one identity's (index `by_identity`); `ofProvider`, one provider's, by
		 * subject, then id (the same index); `all`, every one, by id.
		 */
		rows: queries(SignInRow, {
			ofPersonByLastUse: obj({ person: SignedInPerson }),
			ofIdentity: obj({ provider: str(), subject: str() }),
			ofProvider: obj({ provider: str() }),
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
		verify: method(str(), union([PiRoamPrincipal, nul()])),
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

/**
 * The server's sign-ins (one per server): their rows as named queries, every person's counted (`people`), issue,
 * verify, revoke, and URL tokens for navigations that carry no header (a download, a terminal attach, a media
 * element's reads). Version 2 adds:
 * - `named({ persons })`, the names of the persons `persons` now: each of their sign-ins authenticates under it from
 *   then on, and their open links go on under it (none closes);
 * - `providerOf(signIn)`, the name of the provider sign-in `signIn` came from, registered now or not; `null` once it
 *   ended.
 */
export const SignIns = evolve(SignInsV1, (e) =>
	e
		.addMethod("named", obj({ persons: arr(obj({ person: SignedInPerson, name: str() })) }), nul())
		.addMethod("providerOf", SignInId, union([str(), nul()])),
);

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
 * the provider already knows (the owner link's: the machine's owner); `personOf` reads whom an identity is;
 * `revokeIdentity` ends every sign-in of an identity; `identities` lists them.
 */
export const SignInFlow = signInPlugin.local("flow", {
	version: 1,
	params: {},
	members: {
		/**
		 * The identities, each with its person: `ofProvider`, one provider's, by subject (the table's key);
		 * `ofPerson`, one person's, by provider, then subject (index `by_person`).
		 */
		identities: queries(obj({ provider: str(), subject: str(), person: PersonId }), {
			ofProvider: obj({ provider: str() }),
			ofPerson: obj({ person: PersonId }),
		}),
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
		/** The person identity (`provider`, `subject`) is, while they exist; `null` for an unknown identity. */
		personOf: method(obj({ provider: str({ min: 1 }), subject: str({ min: 1 }) }), union([PersonId, nul()])),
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
 * A provider's route, under `/_pi-roam/sign-in/<name>/`: public (whoever signs in is no one yet), answered by
 * `handler`. Keyed `"<METHOD> <path>"`, the path relative to the provider's prefix (`"GET /"`, `"POST /token"`).
 */
export type SignInRoute = (request: HttpRequest, ctx: Ctx) => Promise<HttpResponse>;

/**
 * One sign-in provider: its name (its routes' prefix), its title as people see it, and its routes. `linksDevices: false`:
 * while it is registered, its sign-ins make no link for another device (`MySignIns.linkDevice`), so no other sign-in
 * outlives them that way (for sign-ins a program keeps on a computer, not a browser of the person's own); left out,
 * they may. Contribute one that says so from the facet (`self.contribute` in `defineFacet`), not from an object, which
 * may still be opening: until the registry has it, `linksDevices: false` isn't known and its sign-ins may make a link.
 */
export type SignInProvider = {
	readonly name: string;
	readonly title: MessageData;
	readonly linksDevices?: false;
	readonly routes: Readonly<Record<string, SignInRoute>>;
};

/** Every sign-in provider by name: one value per provider; a second of one name is reported, the first kept. */
export const SignInProviders = signInPlugin.registry<SignInProvider, ReadonlyMap<string, SignInProvider>>("providers", {
	version: 1,
});

/**
 * Who stands behind a request a relay verified, as a relay names them: the Pi's owner (signed in as the machine's
 * owner, as identity `provider`, `subject`); an identity (`provider`, `subject`), signed in as the person who has it;
 * an identity that lasts as long as its sign-ins (`admission`: its person is signed in again only while one of them
 * lives, so an ended one stays ended); or an identity that may only join (`joining`: allowed the invite page alone,
 * which redeems for it).
 */
export type RelayedIdentity =
	| { readonly kind: "owner"; readonly provider: string; readonly subject: string }
	| { readonly kind: "identity"; readonly provider: string; readonly subject: string }
	| { readonly kind: "admission"; readonly provider: string; readonly subject: string }
	| { readonly kind: "joining"; readonly provider: string; readonly subject: string };

/**
 * One relay's identities: the relay (Chord's provenance name of the requests it verified), the name of its sign-in
 * route (`/_pi-roam/sign-in/<route>/`, where a page signs in the person behind its request), the path on the request's
 * origin a page signed out goes to (`leave`), who stands behind a request it verified (`undefined`: no one), and
 * `joined`, told once an invite was redeemed for a joining identity it named, before the answer goes: the relay may
 * hold the answer until its own side caught up (it bounds the wait itself and reports its own failures).
 */
export type RelayedIdentitySource = {
	readonly relay: string;
	readonly route: string;
	readonly leave: string;
	identityOf(request: HttpRequest): RelayedIdentity | undefined;
	joined(identity: RelayedIdentity, ctx: Ctx): Promise<void>;
};

/**
 * The relays' identities by relay (target §10, Rule 2): on a request one verified, a sign-in token is honoured only
 * when its sign-in is of the identity it names; its route signs that identity's person in. A second of one relay is
 * reported, the first kept.
 */
export const RelayedIdentities = signInPlugin.registry<
	RelayedIdentitySource,
	ReadonlyMap<string, RelayedIdentitySource>
>("relayed-identities", { version: 1 });
