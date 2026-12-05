// The sign-ins (`SignIns`, ERNDL-1272's core; main's `sign-ins.ts` without the cookie): one row each in
// the server's store, by id and by person, ended after 400 days unused; a request's token is checked by one keyed read
// of its sign-in's row, in the transaction that writes what the check makes due (its last use once a minute, or its
// end); nothing of the table is kept in memory. A request carries
// its token as a bearer token (HTTP), as its link's second subprotocol (`p4.token.<token>`: the server answers the
// first, so the token is never echoed), or as a single-use URL token (a navigation that carries no header). A link
// is recorded under its sign-in by the base before any hook; this plugin's hook only checks that the
// sign-in still exists, and a revoke deletes the row, then closes the sign-in's links (`ServerRuntime.closeLinks`).
// Tokens are random, kept only as SHA-256 hashes, compared in constant time.

import {
	and,
	type Context,
	defineTable,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	inArray,
	json,
	lit,
	lt,
	obj,
	oneOf,
	opt,
	P4Principal,
	PersonId,
	query,
	reportError,
	SessionId,
	SignInId,
	type Static,
	sleep,
	str,
	TOKEN_PROTOCOL,
	union,
	until,
} from "@earendil-works/p4/v1";
import {
	Authenticators,
	type HttpRequest,
	hashToken,
	LinkOpened,
	matchesHash,
	newToken,
	ServerRuntime,
} from "@earendil-works/p4/v1/server";
import { SignOuts } from "../things/contract.server.ts";
import { SignIns } from "./contract.server.ts";
import { signInOf } from "./contract.ts";

/** How long a sign-in lives unused: 400 days. */
const SIGN_IN_IDLE_MS = 400 * 24 * 60 * 60_000;

/** How often a sign-in's `lastUsedAt` is written at most: once a minute. */
const TOUCH_MS = 60_000;

/** How long a URL token is valid: 60 s (a link is followed at once: a decided bound). */
export const URL_TOKEN_MS = 60_000;

/** The query parameter a URL token rides in. */
export const URL_TOKEN_PARAM = "p4-token";

/** The principal as version 1 of `SignInsTable` stored it: a person's id was `id`. */
const P4PrincipalV1 = union([
	obj({ kind: lit("person"), id: PersonId, name: str(), signIn: opt(SignInId) }),
	obj({ kind: lit("worker"), session: SessionId }),
	obj({ kind: lit("server") }),
]);

/** Version 1 of `SignInsTable`: the sign-in's id was `id`, its times `created` and `lastUsed`. */
export const SignInsTableV1 = defineTable("sign-in.sign-ins", {
	version: 1,
	columns: {
		id: SignInId,
		hash: str(),
		provider: str(),
		subject: str(),
		label: str(),
		kind: json(oneOf("browser", "device"), { version: 1 }),
		principal: json(P4PrincipalV1, { version: 1 }),
		person: PersonId,
		created: EpochMs,
		lastUsed: EpochMs,
	},
	key: ["id"],
	indexes: {
		by_person_last_used: ["person", "lastUsed", "id"],
		by_identity: ["provider", "subject", "id"],
		by_last_used: ["lastUsed", "id"],
	},
});

/**
 * One row per sign-in: its secret's hash, provider, label, kind and principal (with its `signIn`), when it was made and
 * last used, and the person it signs in, by which `rows.ofPersonByLastUse` finds it (last used, latest first, then
 * id). Version 2 names the sign-in's id `signIn` and its times `createdAt` and `lastUsedAt`, and the principal's
 * person `person` (its cells of version 1 migrate when read).
 */
export const SignInsTable = evolveTable(SignInsTableV1, (t) =>
	t
		.rename("id", "signIn")
		.rename("created", "createdAt")
		.rename("lastUsed", "lastUsedAt")
		.json("principal", json(P4Principal, { version: 2, migrate: (old) => principalOfV1(old as PrincipalV1) })),
);

/** A principal as version 1 stored it (see `P4PrincipalV1`). */
type PrincipalV1 = Static<typeof P4PrincipalV1>;

/**
 * A principal version 1 stored, as version 2 holds it: a person's `id` is its `person`. Its cell was checked against
 * `P4PrincipalV1` when written, so the migrate's cast above reads it as that.
 */
function principalOfV1(old: PrincipalV1): P4Principal {
	if (old.kind !== "person") return old;
	const { id, ...rest } = old;
	return { ...rest, person: id };
}

/** A single-use URL token not yet used: its sign-in, path and end. */
type UrlToken = { readonly signIn: SignInId; readonly path: string; readonly expiresAt: EpochMs };

/** Serves `SignIns` on `host`, its authenticator, its link check and its sign-outs (`SignOuts`). */
export function serveSignIns(host: FacetHost<P4Principal>): void {
	host.serve(SignIns, (_params, self) => {
		const table = self.table(SignInsTable);
		const runtime = self.registry(ServerRuntime);
		// The URL tokens issued in the last 60 s, by their hash.
		const urlTokens = new Map<string, UrlToken>();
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
		/**
		 * The principal `token` signs in, or `undefined`. Its sign-in's row is read by key, and what the read makes due
		 * written in the same transaction: its last use (at most once a minute), or its end when it was unused too long
		 * (its links closed after the commit). Of concurrent requests of one sign-in, one writes; the others read its
		 * write.
		 */
		const authenticate = async (token: string, context: Context): Promise<P4Principal | undefined> => {
			const signIn = idOf(token);
			// A trust boundary: `signIn` is the client's; the keyed read finds only a sign-in of that id.
			if (signIn === undefined) return undefined;
			const found = await self.tx(async (tx) => {
				const now = epochNow();
				const use = useOf(token, signIn, await tx.get(table, { signIn }), now);
				if (use.kind === "idle") tx.delete(table, { signIn });
				if (use.kind === "signed-in" && use.touch) tx.update(table, { signIn }, { lastUsedAt: now });
				return use;
			}, context);
			if (found.kind === "idle") closeLinks([signIn]);
			return found.kind === "signed-in" ? found.principal : undefined;
		};
		const revokeOf = async (persons: readonly PersonId[], ctx: Context): Promise<null> => {
			const signIns = await self.tx(async (tx) => {
				const gone: SignInId[] = [];
				const theirs = query(SignInsTable)
					.where((r) => inArray(r.person, persons))
					.orderBy((r) => r.person, "desc")
					.orderBy((r) => r.lastUsedAt, "desc")
					.orderBy((r) => r.signIn, "desc");
				for await (const { signIn } of tx.rows(table, theirs)) gone.push(signIn);
				tx.deleteWhere(table, (r) => inArray(r.person, persons));
				return gone;
			}, ctx);
			return closeLinks(signIns);
		};
		// The requests this attempt signed in with a URL token, with their sign-in (weakly: each lives as long as its
		// request): a URL token is used up at its authentication, so the link check can't read its sign-in off it
		// again.
		const byUrlToken = new WeakMap<HttpRequest, SignInId>();
		self.contribute(Authenticators, async (request, context) => {
			const url = urlTokenOf(request, urlTokens);
			if (url !== undefined) {
				const row = await rowOf(url, context);
				if (row === undefined) return undefined;
				byUrlToken.set(request, url);
				return issued(row.principal);
			}
			const token = requestToken(request);
			const principal = token === undefined ? undefined : await authenticate(token, context);
			return principal === undefined ? undefined : issued(principal);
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
			void rowOf(signIn, live!).then(
				(row) => {
					if (row === undefined) close();
				},
				(error: unknown) => reportError(`sign-in: ${signIn}: the link check`, error, live!),
			);
			return undefined;
		});
		// The persons a cleanup removed: their sign-ins end (the things store calls it after the commit).
		self.contribute(SignOuts, async (persons, ctx) => void (await revokeOf(persons, ctx)));
		return {
			rows: self.queries(
				table,
				// Never the hash; `person` is the principal's.
				{ map: ({ hash: _hash, person: _person, ...shown }) => shown },
				{
					// Index `by_person_last_used`, walked backwards: one person's, the latest used first, then by id
					// (descending, so one walk serves both). `lastUsedAt` is written at most once a minute.
					ofPersonByLastUse: ({ person }: { person: PersonId }) =>
						query(SignInsTable)
							.where((r) => eq(r.person, person))
							.orderBy((r) => r.lastUsedAt, "desc")
							.orderBy((r) => r.signIn, "desc"),
					// Index `by_identity`: one identity's.
					ofIdentity: ({ provider, subject }: { provider: string; subject: string }) =>
						query(SignInsTable)
							.where((r) => and(eq(r.provider, provider), eq(r.subject, subject)))
							.orderBy((r) => r.signIn, "asc"),
					// The key: every sign-in.
					all: (_args: Record<never, never>) => query(SignInsTable),
				},
			),
			issue: async ({ person, name, provider, subject, label, kind }, ctx) => {
				// A sign-in's id is made here.
				const signIn = newToken(12) as SignInId;
				const secret = newToken(32);
				const now = epochNow();
				const hash = hashToken(secret);
				const signedIn: P4Principal = { kind: "person", person, name, signIn };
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
			verify: async (token, ctx) => (await authenticate(token, ctx)) ?? null,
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
			urlToken: async ({ signIn, path }) => {
				const now = epochNow();
				sweep(urlTokens, now);
				const token = newToken();
				// A time ahead of now: still ms since the epoch.
				urlTokens.set(hashToken(token), { signIn, path, expiresAt: (now + URL_TOKEN_MS) as EpochMs });
				return { url: `${path}?${URL_TOKEN_PARAM}=${token}` };
			},
		};
	});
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
const ISSUED: unique symbol = Symbol.for("@earendil-works/p4-sign-in.issued");

/** A principal this plugin's authenticator signed a request in as: `ISSUED`'s mark on it. */
type Issued = P4Principal & { readonly [ISSUED]?: true };

/** `principal` marked as this plugin's: a new object (the row's stays as it is) with the mark not enumerable. */
function issued(principal: P4Principal): Issued {
	return Object.defineProperty({ ...principal }, ISSUED, { value: true });
}

/** Whether this plugin's authenticator signed in the request `principal` is of (see `ISSUED`). */
export function issuedHere(principal: P4Principal): boolean {
	return (principal as Issued)[ISSUED] === true;
}

/** A sign-in's row as the authenticator reads it: its hash, principal and last use. */
type SignInRow = { readonly hash: string; readonly principal: P4Principal; readonly lastUsedAt: EpochMs };

/**
 * What a use of `token` (naming sign-in `signIn`, whose row is `row`) at `now` is: no sign-in (none of that id, or another
 * secret), one unused too long (it ends), or its principal, with its last use written when that is a minute old.
 */
type Use =
	| { readonly kind: "none" }
	| { readonly kind: "idle" }
	| { readonly kind: "signed-in"; readonly principal: P4Principal; readonly touch: boolean };

/** What a use of `token` is (see `Use`). */
function useOf(token: string, signIn: SignInId, row: SignInRow | undefined, now: EpochMs): Use {
	if (row === undefined || !matchesHash(token.slice(signIn.length + 1), row.hash)) return { kind: "none" };
	if (now - row.lastUsedAt > SIGN_IN_IDLE_MS) return { kind: "idle" };
	return { kind: "signed-in", principal: row.principal, touch: now - row.lastUsedAt > TOUCH_MS };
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
 * The sign-in a URL token in `request` names, used up now (only for the path it was issued for, before it expired);
 * `undefined` without one. Expired ones are dropped at each issue and use.
 */
function urlTokenOf(request: HttpRequest, tokens: Map<string, UrlToken>): SignInId | undefined {
	const token = request.query.get(URL_TOKEN_PARAM);
	if (token === null) return undefined;
	const now = epochNow();
	sweep(tokens, now);
	const hash = hashToken(token);
	const found = tokens.get(hash);
	if (found === undefined || found.path !== request.path) return undefined;
	tokens.delete(hash);
	return found.signIn;
}

/** Drops the URL tokens expired by `now`: memory holds only the last 60 s. */
function sweep(tokens: Map<string, UrlToken>, now: EpochMs): void {
	// Kept in the order issued, each valid the same 60 s: the expired ones come first.
	for (const [hash, { expiresAt }] of tokens) {
		if (expiresAt > now) return;
		tokens.delete(hash);
	}
}
