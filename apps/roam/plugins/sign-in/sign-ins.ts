// The sign-ins (`SignIns`): one row each in the server's store, by id and by person, ended after 400 days unused.
// A request's token is checked by one keyed read of its sign-in's row, in the transaction that writes what the check
// makes due (its last use once a minute, or its end); nothing of the table is kept in memory. As a link's second
// subprotocol (`pi.token.<token>`) the token is never echoed: the server answers the first. A URL token (a navigation
// carries no header) is single-use within 60 s, or lasts an hour or a day for a media element's ranged reads.
//
// The base records a link under its sign-in before any hook, so this plugin's hook only checks the sign-in still
// exists; a revoke deletes the row, then closes the sign-in's links. Tokens are random, kept only as SHA-256 hashes,
// compared in constant time.
//
// A sign-in's principal has its person's name: a rename (`names.ts`) writes it to each of theirs, so the next request
// has it, then has the base give it to their open links. A link that opened with the old name meanwhile gets it from its
// sign-in's row at its open.
//
// The owner's sign-ins are carried over a restore to its owner (`RestoreCarryOvers`); `carried-wait.ts` waits for them.
//
// On a request a relay with identities verified (`RelayedIdentities`, Rule 2), a token is honoured only when its
// sign-in is of the identity the relay names (provider and subject): a token of one person under another's relayed
// identity, or under none, signs nobody in. Read off the row the check reads anyway: no read more.

import {
	and,
	arr,
	BACKGROUND_CONTEXT,
	byEq,
	type Context,
	EpochMs,
	epochNow,
	epochPlus,
	eq,
	type FacetHost,
	inArray,
	json,
	lt,
	obj,
	oneOf,
	PersonId,
	PiRoamPrincipal,
	query,
	reportError,
	SignInId,
	type Static,
	sleep,
	str,
	TOKEN_PROTOCOL,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import {
	Authenticators,
	type HttpRequest,
	hashToken,
	LinkOpened,
	matchesHash,
	newToken,
	People,
	PersonsRemoved,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { carryOverPending, RestoreCarryOvers, restoreCarryOver } from "@earendil-works/pi-roam/v1/server/backup";
import { carriedWait } from "./carried-wait.ts";
import { RelayedIdentities, SignIns, type UrlTokenLasts } from "./contract.server.ts";
import { signInOf } from "./contract.ts";
import { nameIssued } from "./names.ts";
import { OWNER } from "./owner.ts";
import { peopleRows } from "./people-rows.ts";
import { signInPlugin } from "./plugin.ts";
import { type Relayed, relayedOf } from "./relayed.ts";

/** How long a sign-in lives unused: 400 days. */
const SIGN_IN_IDLE_MS = 400 * 24 * 60 * 60_000;

/** The owner's sign-ins' carry-over's name (`RestoreCarryOvers`). */
const CARRY_OVER_NAME = signInPlugin.id("owner-sign-ins");

/** How often a sign-in's `lastUsedAt` is written at most: once a minute. */
const TOUCH_MS = 60_000;

/**
 * How long a URL token is valid, by how it lasts: `once`, 60 s (a link is followed at once); `hour` and `day`, an hour
 * and a day (a media element reads a file in ranged requests as it plays and seeks). Decided bounds.
 */
export const URL_TOKEN_MS: Readonly<Record<UrlTokenLasts, number>> = {
	once: 60_000,
	hour: 60 * 60_000,
	day: 24 * 60 * 60_000,
};

/** The query parameter a URL token rides in. */
export const URL_TOKEN_PARAM = "pi-roam-token";

/**
 * One row per sign-in: its secret's hash, provider, label, kind and principal (with its `signIn`), when it was made and
 * last used, and the person it signs in, by which `rows.ofPersonByLastUse` finds it (last used, latest first, then
 * id).
 */
export const SignInsTable = signInPlugin.table("sign-ins", {
	version: 1,
	columns: {
		signIn: SignInId,
		hash: str(),
		provider: str(),
		subject: str(),
		label: str(),
		kind: json(oneOf("browser", "device"), { version: 1 }),
		principal: json(PiRoamPrincipal, { version: 1 }),
		person: PersonId,
		createdAt: EpochMs,
		lastUsedAt: EpochMs,
	},
	key: ["signIn"],
	indexes: {
		by_person_last_used: ["person", "lastUsedAt", "signIn"],
		by_identity: ["provider", "subject", "signIn"],
		by_last_used: ["lastUsedAt", "signIn"],
	},
});

/**
 * The restores' imports of the owner's sign-ins done here, each by its record's id (`RestoreCarryOvers`): one row per
 * restore, kept (a few ids), so a pass run again never writes a carried sign-in again.
 */
export const CarriedImportsTable = signInPlugin.table("carried-imports", {
	version: 1,
	columns: { record: str() },
	key: ["record"],
});

/**
 * Person `person`'s sign-ins (index `by_person_last_used`, walked backwards): the latest used first, then by id
 * (descending, so one walk serves both). `lastUsedAt` is written at most once a minute.
 */
function ofPerson(person: PersonId) {
	return query(SignInsTable)
		.where((r) => eq(r.person, person))
		.orderBy((r) => r.lastUsedAt, "desc")
		.orderBy((r) => r.signIn, "desc");
}

/** The sign-ins of the persons `persons` (index `by_person_last_used`, walked backwards). */
function ofPersons(persons: readonly PersonId[]) {
	return query(SignInsTable)
		.where((r) => inArray(r.person, persons))
		.orderBy((r) => r.person, "desc")
		.orderBy((r) => r.lastUsedAt, "desc")
		.orderBy((r) => r.signIn, "desc");
}

/** One carried sign-in: its row less the person it signs in and its principal, which the restored Pi's owner makes. */
const CarriedSignIn = obj({
	signIn: SignInId,
	hash: str({ min: 1 }),
	provider: str(),
	subject: str(),
	label: str(),
	kind: oneOf("browser", "device"),
	createdAt: EpochMs,
	lastUsedAt: EpochMs,
});

/** One carried sign-in. */
type CarriedSignIn = Static<typeof CarriedSignIn>;

/**
 * The carry-over's record: its id, made at its export (a UUIDv7: one per export), which marks its import here, and the
 * new Pi's owner's sign-ins.
 */
const CarriedSignIns = obj({ id: str({ min: 1 }), signIns: arr(CarriedSignIn) });

/**
 * Carried sign-in `row` as the restored Pi's owner `owner`'s: their person and principal; the owner link's identity is
 * the owner's person, so the restored owner's here; another provider's subject (a service's principal) stays.
 */
function restored(row: CarriedSignIn, owner: { readonly person: PersonId; readonly name: string }) {
	const { person, name } = owner;
	const principal: PiRoamPrincipal = { kind: "person", person, name, signIn: row.signIn };
	return { ...row, subject: row.provider === OWNER ? person : row.subject, person, principal };
}

/** A URL token not yet expired (a single-use one not yet used): its sign-in, path and end. */
type UrlToken = { readonly signIn: SignInId; readonly path: string; readonly expiresAt: EpochMs };

/** The URL tokens not yet expired by how they last, each by its hash, in the order issued. */
type UrlTokens = Readonly<Record<UrlTokenLasts, Map<string, UrlToken>>>;

/**
 * Serves `SignIns` on `host`, its authenticator, its link check and its step for removed persons (`PersonsRemoved`).
 */
export function serveSignIns(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SignIns,
		(_params, self) => {
			const table = self.table(SignInsTable);
			const imports = self.table(CarriedImportsTable);
			const runtime = self.registry(ServerRuntime);
			// Every sign-in's person, last use and principal in memory (a Pi's sign-ins are its people's devices: tens to
			// hundreds), so the count by person recounts only the persons a commit touched (index `by_person_last_used` mirrors
			// `of`), and an opened link reads its sign-in's name in the turn it opened.
			const counted = self.cache(table, {
				columns: ["signIn", "person", "lastUsedAt", "principal"],
				indexes: { of: byEq("person") },
			});
			// The URL tokens not yet expired, by their hash, one map per lifetime: each map in the order issued is in the
			// order they expire, which `sweep` relies on.
			const urlTokens: UrlTokens = { once: new Map(), hour: new Map(), day: new Map() };
			// The sign-in unused longest (index `by_last_used`), live: the next one due to end.
			const earliest = self.query(
				table,
				query(SignInsTable)
					.orderBy((r) => r.lastUsedAt, "asc")
					.orderBy((r) => r.signIn, "asc"),
				1,
			);
			/** Sign-ins `signIns`, whose rows a commit deleted: their open links closed. */
			const closeLinks = (signIns: readonly SignInId[]): null => {
				for (const signIn of signIns) runtime.value.closeLinks(signIn);
				return null;
			};
			/** Sign-in `signIn`'s row now (one keyed read of committed state), `undefined` once it ended. */
			const rowOf = (signIn: SignInId, context: Context) => table.get({ signIn }, context);
			// The object's own context, set in the turn it goes live: the link check (a hook without one) reads under it.
			let live: Context | undefined;
			self.onLive(async (ctx) => {
				live = ctx;
				await retireIdle(ctx).catch((error: unknown) => {
					if (ctx.abortSignal?.aborted !== true) reportError("sign-in: ending idle sign-ins", error, ctx);
				});
			});
			/**
			 * Ends every sign-in unused for 400 days, at the start (those unused while the server was down) and while the
			 * server runs (a device that never comes back), its links closed: waits until there is a sign-in (the live
			 * query of the earliest), then until it is due, ends those due (a range of the same index), and waits again,
			 * until the object ends.
			 */
			const retireIdle = async (ctx: Context): Promise<void> => {
				for (;;) {
					const [first] = await until(earliest, (rows) => rows.length > 0, ctx);
					const now = epochNow();
					const due = first!.lastUsedAt + SIGN_IN_IDLE_MS;
					// Not due yet: wait until it is, then look again (a use meanwhile moved it later).
					if (due >= now) {
						await sleep(due - now + 1, ctx);
						continue;
					}
					const ended = await self.tx(async (tx) => {
						const gone: SignInId[] = [];
						const dueRows = query(SignInsTable)
							// Compared as numbers: the bound is a time less a span.
							.where((r) => lt<number>(r.lastUsedAt, now - SIGN_IN_IDLE_MS))
							.orderBy((r) => r.lastUsedAt, "asc")
							.orderBy((r) => r.signIn, "asc");
						for await (const { signIn } of tx.rows(table, dueRows)) gone.push(signIn);
						for (const signIn of gone) tx.delete(table, { signIn });
						return gone;
					}, ctx);
					closeLinks(ended);
				}
			};
			// The wait for the restore's carried sign-ins (`carried-wait.ts`): a miss read before their import is read again.
			const carried = carriedWait(
				() => carryOverPending(runtime.value.dataDir, CARRY_OVER_NAME),
				(error) => reportError("sign-in: looking for the carried sign-ins", error, live ?? BACKGROUND_CONTEXT),
			);
			/**
			 * The principal `token` signs in, or `undefined`. Its sign-in's row is read by key, and what the read makes due
			 * written in the same transaction: its last use (at most once a minute), or its end when it was unused too long
			 * (its links closed after the commit). Of concurrent requests of one sign-in, one writes; the others read its
			 * write. A sign-in unknown while a restore's carried sign-ins may still be on their way is read again once they are
			 * (`carried`): never refused while they may.
			 */
			const authenticate = async (token: string, context: Context): Promise<SignedIn | undefined> => {
				const signIn = idOf(token);
				// A trust boundary: `signIn` is the client's; the keyed read finds only a sign-in of that id.
				if (signIn === undefined) return undefined;
				const read = () =>
					self.tx(async (tx) => {
						const now = epochNow();
						const use = useOf(token, signIn, await tx.get(table, { signIn }), now);
						if (use.kind === "idle") tx.delete(table, { signIn });
						if (use.kind === "signed-in" && use.touch) tx.update(table, { signIn }, { lastUsedAt: now });
						return use;
					}, context);
				const found = await carried.wait(read, (use) => use.kind === "none", context);
				if (found.kind === "idle") closeLinks([signIn]);
				return found.kind === "signed-in" ? found : undefined;
			};
			const revokeOf = async (persons: readonly PersonId[], ctx: Context): Promise<null> => {
				const signIns = await self.tx(async (tx) => {
					const gone: SignInId[] = [];
					for await (const { signIn } of tx.rows(table, ofPersons(persons))) gone.push(signIn);
					tx.deleteWhere(table, (r) => inArray(r.person, persons));
					return gone;
				}, ctx);
				return closeLinks(signIns);
			};
			/** `SignIns.named`. */
			const named = async (
				{ persons }: { readonly persons: readonly { readonly person: PersonId; readonly name: string }[] },
				ctx: Context,
			): Promise<null> => {
				const names = new Map(persons.map(({ person, name }) => [person, name]));
				await self.tx(async (tx) => {
					for await (const { signIn, person, principal } of tx.rows(table, ofPersons([...names.keys()]))) {
						const name = names.get(person)!;
						if (principal.kind !== "person" || principal.name === name) continue;
						// The name alone: who the sign-in is stays the row's.
						tx.update(table, { signIn }, { principal: { ...principal, name } });
					}
					return null;
				}, ctx);
				// Also where every row had it: a reload may have cut an earlier call off between its commit and this.
				runtime.value.nameLinks(names);
				return null;
			};
			// The requests this attempt signed in with a URL token, with their sign-in (weakly: each lives as long as its
			// request): a single-use URL token is used up at its authentication, so the link check can't read its sign-in off
			// it again.
			const byUrlToken = new WeakMap<HttpRequest, SignInId>();
			const relays = self.registry(RelayedIdentities);
			self.contribute(Authenticators, async (request, context) => {
				const relayed = relayedOf(relays.value, request);
				const url = urlTokenOf(request, urlTokens);
				if (url !== undefined) {
					const row = await rowOf(url, context);
					if (row === undefined || !honoured(relayed, row)) return undefined;
					byUrlToken.set(request, url);
					return issued(row.principal);
				}
				const token = requestToken(request);
				const signedIn = token === undefined ? undefined : await authenticate(token, context);
				return signedIn === undefined || !honoured(relayed, signedIn) ? undefined : issued(signedIn.principal);
			});
			// The base recorded the link under its sign-in before this hook: a sign-in ended in between closes it. The
			// sign-in's row is read after the record (a revoke deletes its row first, then closes its links: either this read
			// finds it gone, or the revoke's close finds the link). The link is judged by what it carries, whichever attempt
			// of this plugin authenticated it (one before a reload too): a token of this plugin's shape (`<id>.<secret>`)
			// whose sign-in is gone, or a URL token this attempt did not take (URL tokens don't outlive their attempt).
			// Another authenticator's token (a test server's own, of another shape) is left alone.
			self.contribute(LinkOpened, (request, close) => {
				const signIn = request.query.has(URL_TOKEN_PARAM) ? byUrlToken.get(request) : idOf(requestToken(request));
				if (signIn === undefined) {
					if (request.query.has(URL_TOKEN_PARAM)) close();
					return undefined;
				}
				// Authenticated under the name its row had then: a rename since may have named the open links before this one was
				// one. Read and given in one turn, so never older than what a later rename gives.
				const principal = counted.get({ signIn })?.principal;
				if (principal?.kind === "person") runtime.value.nameLinks(new Map([[principal.person, principal.name]]));
				void rowOf(signIn, live!).then(
					(row) => {
						if (row === undefined) close();
					},
					(error: unknown) => reportError(`sign-in: ${signIn}: the link check`, error, live!),
				);
				return undefined;
			});
			// The persons removed from the Pi: their sign-ins end (the things store's job calls it after the commit).
			self.contribute(PersonsRemoved, async (persons, ctx) => void (await revokeOf(persons, ctx)));
			// The owner's sign-ins' part of a restore's carry-over (see the file head), here, where the table is.
			self.contribute(RestoreCarryOvers, [
				restoreCarryOver(CarriedSignIns, {
					name: CARRY_OVER_NAME,
					stage: "browser",
					exported: async (ctx) => {
						const owner = await (await ctx.get(People, {})).owner({}, ctx);
						const rows: CarriedSignIn[] = [];
						for await (const row of table.rows(ofPerson(owner.person), ctx)) {
							const { signIn, hash, provider, subject, label, kind, createdAt, lastUsedAt } = row;
							rows.push({ signIn, hash, provider, subject, label, kind, createdAt, lastUsedAt });
						}
						return rows.length === 0 ? null : { id: uuidv7(), signIns: rows };
					},
					apply: async (record, ctx) => {
						const people = await ctx.get(People, {});
						const owner = await people.owner({}, ctx);
						// This import's mark: the record's id. Written with its rows, in their transaction: a pass run again
						// (the file's checkpoint failed after the commit) finds it and writes nothing, so a carried sign-in
						// revoked on the restored Pi in between stays revoked.
						await self.tx(async (tx) => {
							if ((await tx.get(imports, { record: record.id })) !== undefined) return;
							tx.put(imports, { record: record.id });
							for (const row of record.signIns) {
								const held = await tx.get(table, { signIn: row.signIn });
								// An id another person's sign-in holds is theirs: never taken over. The same row written
								// again is the same row: an apply run again after a crash changes nothing.
								if (held === undefined || held.person === owner.person) tx.put(table, restored(row, owner));
							}
						}, ctx);
						// The owner may have been renamed since that read, told before these sign-ins existed; a pass run again
						// doesn't know the name an earlier one wrote.
						await nameIssued(undefined, () => people.owner({}, ctx), { named }, ctx);
						carried.done();
					},
				}),
			]);
			return {
				rows: self.queries(
					table,
					// Never the hash; `person` is the principal's.
					{ map: ({ hash: _hash, person: _person, ...shown }) => shown },
					{
						// Index `by_person_last_used`, walked backwards: one person's, the latest used first, then by id
						ofPersonByLastUse: ({ person }: { person: PersonId }) => ofPerson(person),
						// Index `by_identity`: one identity's.
						ofIdentity: ({ provider, subject }: { provider: string; subject: string }) =>
							query(SignInsTable)
								.where((r) => and(eq(r.provider, provider), eq(r.subject, subject)))
								.orderBy((r) => r.signIn, "asc"),
						// Index `by_identity`, one provider's range: by subject, then id.
						ofProvider: ({ provider }: { provider: string }) =>
							query(SignInsTable)
								.where((r) => eq(r.provider, provider))
								.orderBy((r) => r.subject, "asc")
								.orderBy((r) => r.signIn, "asc"),
						// The key: every sign-in.
						all: (_args: Record<never, never>) => query(SignInsTable),
					},
				),
				// Attached only while a list reads it.
				people: self.ordered(peopleRows(counted)),
				issue: async ({ person, name, provider, subject, label, kind }, ctx) => {
					// A sign-in's id is made here.
					const signIn = newToken(12) as SignInId;
					const secret = newToken(32);
					const now = epochNow();
					const hash = hashToken(secret);
					const signedIn: PiRoamPrincipal = { kind: "person", person, name, signIn };
					await self.tx(async (tx) => {
						tx.put(table, {
							signIn,
							hash,
							provider,
							subject,
							label,
							kind,
							principal: signedIn,
							person,
							createdAt: now,
							lastUsedAt: now,
						});
						return null;
					}, ctx);
					return { signIn, token: `${signIn}.${secret}` };
				},
				providerOf: async (signIn, ctx) => (await rowOf(signIn, ctx))?.provider ?? null,
				verify: async (token, ctx) => (await authenticate(token, ctx))?.principal ?? null,
				revoke: async ({ person, signIn }, ctx) => {
					// The check and the delete in one transaction: of two revokes at once, only the one that deleted the
					// row says it ended one.
					const ended = await self.tx(async (tx) => {
						if ((await tx.get(table, { signIn }))?.person !== person) return false;
						tx.delete(table, { signIn });
						return true;
					}, ctx);
					if (ended) closeLinks([signIn]);
					return ended;
				},
				revokeOf: async ({ persons }, ctx) => revokeOf(persons, ctx),
				named,
				urlToken: async ({ signIn, path, lasts = "once" }) => {
					const now = epochNow();
					const tokens = urlTokens[lasts];
					sweep(tokens, now);
					const token = newToken();
					tokens.set(hashToken(token), { signIn, path, expiresAt: epochPlus(now, URL_TOKEN_MS[lasts]) });
					return { url: `${path}?${URL_TOKEN_PARAM}=${token}` };
				},
			};
		},
		// Version 1's callers: what version 2 added is new to them, nothing to map.
		{ accepts: { 1: {} } },
	);
}

/**
 * The mark on a principal this plugin's authenticator signed a request in as: how the sign-out route knows its request
 * is one of this plugin's sign-ins, not another authenticator's (Chord gives a handler the principal, not who made it;
 * two issuers may share a token's format). `Symbol.for`, a key of the runtime's global registry, not a symbol of this
 * module: a rebuild of the plugin between a request's authentication and its handler makes a new module whose route
 * still reads the old authenticator's mark. A non-enumerable property under a symbol key, in no `Object.keys` or
 * principal key: the ordinary copies drop it (an object spread and `Object.assign` copy only enumerable properties,
 * JSON and a structured clone no symbol keys), so a principal copied that way is refused (it fails closed, never
 * reading another's sign-in as ended). A copy that keeps property descriptors (`Object.defineProperties` with
 * `Object.getOwnPropertyDescriptors`) keeps it too: the mark tells this plugin's principals from another
 * authenticator's, it is no test of the object's identity.
 */
const ISSUED: unique symbol = Symbol.for(signInPlugin.id("issued"));

/** A principal this plugin's authenticator signed a request in as: `ISSUED`'s mark on it. */
type Issued = PiRoamPrincipal & { readonly [ISSUED]?: true };

/** `principal` marked as this plugin's: a new object (the row's stays as it is) with the mark not enumerable. */
function issued(principal: PiRoamPrincipal): Issued {
	return Object.defineProperty({ ...principal }, ISSUED, { value: true });
}

/** Whether this plugin's authenticator signed in the request `principal` is of (see `ISSUED`). */
export function issuedHere(principal: PiRoamPrincipal): boolean {
	return (principal as Issued)[ISSUED] === true;
}

/** A sign-in's row as the authenticator reads it: its hash, identity, principal and last use. */
type SignInRow = SignedIn & { readonly hash: string; readonly lastUsedAt: EpochMs };

/** A sign-in a token is of: its identity (provider and subject) and its principal. */
type SignedIn = { readonly provider: string; readonly subject: string; readonly principal: PiRoamPrincipal };

/**
 * Whether sign-in `signedIn` is honoured on a request `relayed` describes (Rule 2): always unrelayed; relayed, only
 * when it is of the identity the relay names.
 */
function honoured(relayed: Relayed, signedIn: SignedIn): boolean {
	if (relayed.kind === "unrelayed") return true;
	const { identity } = relayed;
	return identity !== undefined && identity.provider === signedIn.provider && identity.subject === signedIn.subject;
}

/**
 * What a use of `token` (naming sign-in `signIn`, whose row is `row`) at `now` is: no sign-in (none of that id, or
 * another secret), one unused too long (it ends), or its principal, with its last use written when that is a minute
 * old.
 */
type Use =
	| { readonly kind: "none" }
	| { readonly kind: "idle" }
	| ({ readonly kind: "signed-in"; readonly touch: boolean } & SignedIn);

/** What a use of `token` is (see `Use`). */
function useOf(token: string, signIn: SignInId, row: SignInRow | undefined, now: EpochMs): Use {
	if (row === undefined || !matchesHash(token.slice(signIn.length + 1), row.hash)) return { kind: "none" };
	if (now - row.lastUsedAt > SIGN_IN_IDLE_MS) return { kind: "idle" };
	const { provider, subject, principal } = row;
	return { kind: "signed-in", provider, subject, principal, touch: now - row.lastUsedAt > TOUCH_MS };
}

/** The id of the sign-in a token names (`signInOf`), none without a token. */
function idOf(token: string | undefined): SignInId | undefined {
	return token === undefined ? undefined : signInOf(token);
}

/** The token `request` carries: its bearer token, else its link's token subprotocol (no cookie). */
function requestToken(request: HttpRequest): string | undefined {
	const header = request.headers.get("authorization");
	const bearer = header === null ? undefined : /^Bearer\s+(\S+)$/i.exec(header)?.[1];
	if (bearer !== undefined) return bearer;
	const offered = request.headers.get("sec-websocket-protocol");
	if (offered === null) return undefined;
	for (const protocol of offered.split(",")) {
		const trimmed = protocol.trim();
		if (trimmed.startsWith(TOKEN_PROTOCOL)) return trimmed.slice(TOKEN_PROTOCOL.length);
	}
	return undefined;
}

/**
 * The sign-in a URL token in `request` names (only for the path it was issued for, before it expired), a single-use one
 * used up now; `undefined` without one. Expired ones are dropped at each issue and use.
 */
function urlTokenOf(request: HttpRequest, tokens: UrlTokens): SignInId | undefined {
	const token = request.query.get(URL_TOKEN_PARAM);
	if (token === null) return undefined;
	const now = epochNow();
	for (const kept of Object.values(tokens)) sweep(kept, now);
	const hash = hashToken(token);
	const once = tokens.once.get(hash);
	if (once !== undefined) {
		if (once.path !== request.path) return undefined;
		tokens.once.delete(hash);
		return once.signIn;
	}
	const lasting = tokens.hour.get(hash) ?? tokens.day.get(hash);
	return lasting === undefined || lasting.path !== request.path ? undefined : lasting.signIn;
}

/** Drops the URL tokens of one lifetime expired by `now`: memory holds only those still valid. */
function sweep(tokens: Map<string, UrlToken>, now: EpochMs): void {
	// Kept in the order issued, each valid as long as the others: the expired ones come first.
	for (const [hash, { expiresAt }] of tokens) {
		if (expiresAt > now) return;
		tokens.delete(hash);
	}
}
