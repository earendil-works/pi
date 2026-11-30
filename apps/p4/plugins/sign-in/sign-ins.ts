// The sign-ins (`SignIns`, ERNDL-1272's core; main's `sign-ins.ts` without the cookie): one row each in
// the server's store, by id and by person, ended after 400 days unused; every sign-in also kept in memory by id
// (Chord's authenticators answer from it without a read; about 150 B each, bounded by the rows). A request carries
// its token as a bearer token (HTTP), as its link's second subprotocol (`p4.token.<token>`: the server answers the
// first, so the token is never echoed), or as a single-use URL token (a navigation that carries no header). A link
// is recorded under its sign-in by the base before any hook; this plugin's hook only checks that the
// sign-in still exists, and a revoke deletes the row, then closes the sign-in's links (`ServerRuntime.closeLinks`).
// Tokens are random, kept only as SHA-256 hashes, compared in constant time.

import {
	and,
	type Context,
	defineTable,
	eq,
	type FacetHost,
	inArray,
	int,
	json,
	lt,
	oneOf,
	P4Principal,
	query,
	reportError,
	sleep,
	str,
	TOKEN_PROTOCOL,
	untilAborted,
	withCancel,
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

/** How long a sign-in lives unused: 400 days. */
const SIGN_IN_IDLE_MS = 400 * 24 * 60 * 60_000;

/** How often a sign-in's `lastUsed` is written at most: once a minute. */
const TOUCH_MS = 60_000;

/** How long a URL token is valid: 60 s (a link is followed at once: a decided bound). */
export const URL_TOKEN_MS = 60_000;

/** The query parameter a URL token rides in. */
export const URL_TOKEN_PARAM = "p4-token";

/**
 * One row per sign-in: its secret's hash, provider, label, kind and principal (with its `signIn`), when it was made and
 * last used, and the person it signs in, by which `rows.ofPerson` finds it in one order (created, then id).
 */
export const SignInsTable = defineTable("sign-in.sign-ins", {
	version: 1,
	columns: {
		id: str(),
		hash: str(),
		provider: str(),
		subject: str(),
		label: str(),
		kind: json(oneOf("browser", "device"), { version: 1 }),
		principal: json(P4Principal, { version: 1 }),
		person: str(),
		created: int(),
		lastUsed: int(),
	},
	key: ["id"],
	indexes: {
		by_person: ["person", "created", "id"],
		by_identity: ["provider", "subject", "id"],
		by_last_used: ["lastUsed", "id"],
	},
});

/** What the authenticator needs of a sign-in, kept in memory: its hash, principal and last use. */
type Known = { readonly hash: string; readonly principal: P4Principal; lastUsed: number };

/** A single-use URL token not yet used: its sign-in, path and end. */
type UrlToken = { readonly signIn: string; readonly path: string; readonly expires: number };

/** Serves `SignIns` on `host`, its authenticator, its link check and its sign-outs (`SignOuts`). */
export function serveSignIns(host: FacetHost<P4Principal>): void {
	host.serve(SignIns, (_params, self) => {
		const table = self.table(SignInsTable);
		const runtime = self.registry(ServerRuntime);
		// Every sign-in by id, as the table has it (this object is its one writer), loaded before anyone signs in.
		const known = new Map<string, Known>();
		// The URL tokens issued in the last 60 s, by their hash.
		const urlTokens = new Map<string, UrlToken>();
		/** Sign-ins `ids`, whose rows a commit deleted: out of memory, then their open links closed. */
		const forget = (ids: readonly string[]): null => {
			for (const id of ids) {
				known.delete(id);
				runtime.value.closeLinks(id);
			}
			return null;
		};
		self.open(
			async (ctx) => {
				const now = Date.now();
				const idle = await self.tx(async (tx) => {
					const gone: string[] = [];
					for await (const { id, hash, principal, lastUsed } of tx.rows(table, query(SignInsTable))) {
						// Unused too long while the server was down: it ends here, never loaded.
						if (now - lastUsed > SIGN_IN_IDLE_MS) gone.push(id);
						else known.set(id, { hash, principal, lastUsed });
					}
					for (const id of gone) tx.delete(table, { id });
					return gone;
				}, ctx);
				// A reload of this plugin keeps the base and its links: an ended sign-in's links close as on any end.
				return forget(idle);
			},
			() => {},
		);
		// The object's own context, set in the turn it goes live: a touch and an idle end run under it, not a request's.
		let live: Context | undefined;
		// Wakes the idle routine while it waits with no sign-in at all; set only then. A sign-in issued while another
		// exists never ends before the earliest one, so it wakes nothing.
		let wake: (() => void) | undefined;
		self.onLive(async (ctx) => {
			live = ctx;
			await retireIdle(ctx).catch((error: unknown) => {
				if (ctx.abortSignal?.aborted !== true) reportError("sign-in: ending idle sign-ins", error, ctx);
			});
		});
		/**
		 * Ends every sign-in unused for 400 days while the server runs (a device that never comes back), its links closed:
		 * waits until the earliest one is due (one keyed read of `by_last_used`), ends those due (a range of the same
		 * index), and waits again, until the object ends. One wait at a time: a timer until the earliest end, or, with no
		 * sign-in, a context of its own that the next issue cancels.
		 */
		const retireIdle = async (ctx: Context): Promise<void> => {
			const byLastUsed = query(SignInsTable)
				.orderBy((r) => r.lastUsed, "asc")
				.orderBy((r) => r.id, "asc");
			for (;;) {
				const [first] = (await table.page(byLastUsed, 1, ctx)).items;
				const due = first === undefined ? undefined : first.lastUsed + SIGN_IN_IDLE_MS;
				const now = Date.now();
				if (due !== undefined && due < now) {
					const ended = await self.tx(async (tx) => {
						const gone: string[] = [];
						const dueRows = query(SignInsTable)
							.where((r) => lt(r.lastUsed, now - SIGN_IN_IDLE_MS))
							.orderBy((r) => r.lastUsed, "asc")
							.orderBy((r) => r.id, "asc");
						for await (const { id } of tx.rows(table, dueRows)) gone.push(id);
						for (const id of gone) tx.delete(table, { id });
						return gone;
					}, ctx);
					forget(ended);
					continue;
				}
				if (due !== undefined) await sleep(due - now + 1, ctx);
				else if (known.size === 0) {
					// Nothing to end until a sign-in is issued (one issued since the read is in `known`: read again).
					const waiting = withCancel(ctx);
					wake = waiting.cancel;
					await untilAborted(waiting.context);
					wake = undefined;
				}
				if (ctx.abortSignal?.aborted === true) return;
			}
		};
		const end = async (id: string, context: Context): Promise<null> => {
			await self.tx(async (tx) => {
				tx.delete(table, { id });
				return null;
			}, context);
			return forget([id]);
		};
		const touch = (id: string, now: number, context: Context): Promise<null> =>
			self.tx(async (tx) => {
				tx.update(table, { id }, { lastUsed: now });
				return null;
			}, context);
		// `live` is set: nothing authenticates before the object is live.
		const authenticate = (token: string) => authenticated(known, token, end, touch, live!);
		const revokeOf = async (persons: readonly string[], ctx: Context): Promise<null> => {
			const ids = await self.tx(async (tx) => {
				const gone: string[] = [];
				const theirs = query(SignInsTable)
					.where((r) => inArray(r.person, persons))
					.orderBy((r) => r.person, "asc")
					.orderBy((r) => r.created, "asc")
					.orderBy((r) => r.id, "asc");
				for await (const { id } of tx.rows(table, theirs)) gone.push(id);
				tx.deleteWhere(table, (r) => inArray(r.person, persons));
				return gone;
			}, ctx);
			return forget(ids);
		};
		// The requests this attempt signed in with a URL token, with their sign-in (weakly: each lives as long as its
		// request): a URL token is used up at its authentication, so the link check can't read its sign-in off it again.
		const byUrlToken = new WeakMap<HttpRequest, string>();
		self.contribute(Authenticators, (request) => {
			const url = urlTokenOf(request, urlTokens);
			if (url !== undefined) {
				const signIn = known.get(url);
				if (signIn === undefined) return undefined;
				byUrlToken.set(request, url);
				return signIn.principal;
			}
			const token = requestToken(request);
			return token === undefined ? undefined : authenticate(token)?.principal;
		});
		// The base recorded the link under its sign-in before this hook: a sign-in ended in between closes it at once.
		// The link is judged by what it carries, whichever attempt of this plugin authenticated it (one before a reload
		// too): a token of this plugin's shape (`<id>.<secret>`) whose sign-in is gone, or a URL token this attempt did
		// not take (URL tokens don't outlive their attempt). Another authenticator's token (a test server's own, of
		// another shape) is left alone.
		self.contribute(LinkOpened, (request, close) => {
			if (request.query.has(URL_TOKEN_PARAM)) {
				const id = byUrlToken.get(request);
				if (id === undefined || !known.has(id)) close();
				return undefined;
			}
			const token = requestToken(request);
			const id = token === undefined ? undefined : signInOf(token);
			if (id !== undefined && !known.has(id)) close();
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
					// Index `by_person`: one person's, by the time they were made, then by id.
					ofPerson: ({ person }: { person: string }) =>
						query(SignInsTable)
							.where((r) => eq(r.person, person))
							.orderBy((r) => r.created, "asc")
							.orderBy((r) => r.id, "asc"),
					// Index `by_identity`: one identity's.
					ofIdentity: ({ provider, subject }: { provider: string; subject: string }) =>
						query(SignInsTable)
							.where((r) => and(eq(r.provider, provider), eq(r.subject, subject)))
							.orderBy((r) => r.id, "asc"),
					// The key: every sign-in.
					all: (_args: Record<never, never>) => query(SignInsTable),
				},
			),
			issue: async ({ person, provider, subject, label, kind }, ctx) => {
				const id = newToken(12);
				const secret = newToken(32);
				const now = Date.now();
				const hash = hashToken(secret);
				const signedIn: P4Principal = { kind: "person", id: person.id, name: person.name, signIn: id };
				await self.tx(async (tx) => {
					tx.put(table, {
						id,
						hash,
						provider,
						subject,
						label,
						kind,
						principal: signedIn,
						person: person.id,
						created: now,
						lastUsed: now,
					});
					return null;
				}, ctx);
				known.set(id, { hash, principal: signedIn, lastUsed: now });
				wake?.();
				return { id, token: `${id}.${secret}` };
			},
			verify: async (token) => authenticate(token)?.principal ?? null,
			revoke: async ({ person, id }, ctx) => {
				// The check and the delete in one transaction: of two revokes at once, only the one that deleted the row
				// says it ended one.
				const ended = await self.tx(async (tx) => {
					if ((await tx.get(table, { id }))?.person !== person) return false;
					tx.delete(table, { id });
					return true;
				}, ctx);
				if (ended) forget([id]);
				return ended;
			},
			revokeOf: async ({ persons }, ctx) => revokeOf(persons, ctx),
			urlToken: async ({ signIn, path }) => {
				const now = Date.now();
				sweep(urlTokens, now);
				const token = newToken();
				urlTokens.set(hashToken(token), { signIn, path, expires: now + URL_TOKEN_MS });
				return { url: `${path}?${URL_TOKEN_PARAM}=${token}` };
			},
		};
	});
}

/**
 * The sign-in `token` authenticates with (its id and principal), or `undefined`. It touches that sign-in (at most once
 * a minute), or ends it when it was unused too long; neither is awaited, both run under `context` (the object's).
 */
function authenticated(
	known: Map<string, Known>,
	token: string,
	end: (id: string, context: Context) => Promise<null>,
	touch: (id: string, now: number, context: Context) => Promise<null>,
	context: Context,
): { readonly id: string; readonly principal: P4Principal } | undefined {
	const id = signInOf(token);
	// A trust boundary: `id` is the client's; the map finds only a sign-in of that id.
	const signIn = id === undefined ? undefined : known.get(id);
	if (id === undefined || signIn === undefined || !matchesHash(token.slice(id.length + 1), signIn.hash))
		return undefined;
	const now = Date.now();
	if (now - signIn.lastUsed > SIGN_IN_IDLE_MS) {
		void end(id, context).catch((error: unknown) => reportError(`sign-in: ${id}: ending it`, error, context));
		return undefined;
	}
	if (now - signIn.lastUsed > TOUCH_MS) {
		signIn.lastUsed = now;
		void touch(id, now, context).catch((error: unknown) =>
			reportError(`sign-in: ${id}: its last use`, error, context),
		);
	}
	return { id, principal: signIn.principal };
}

/** The id of the sign-in a token `<id>.<secret>` names, or `undefined` for a text that is no token. */
function signInOf(token: string): string | undefined {
	const dot = token.indexOf(".");
	return dot > 0 ? token.slice(0, dot) : undefined;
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
function urlTokenOf(request: HttpRequest, tokens: Map<string, UrlToken>): string | undefined {
	const token = request.query.get(URL_TOKEN_PARAM);
	if (token === null) return undefined;
	const now = Date.now();
	sweep(tokens, now);
	const hash = hashToken(token);
	const found = tokens.get(hash);
	if (found === undefined || found.path !== request.path) return undefined;
	tokens.delete(hash);
	return found.signIn;
}

/** Drops the URL tokens expired by `now`: memory holds only the last 60 s. */
function sweep(tokens: Map<string, UrlToken>, now: number): void {
	// Kept in the order issued, each valid the same 60 s: the expired ones come first.
	for (const [hash, { expires }] of tokens) {
		if (expires > now) return;
		tokens.delete(hash);
	}
}
