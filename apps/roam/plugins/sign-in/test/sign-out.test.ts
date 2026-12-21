// Signing a page out (`sign-out.ts`). On the plugin's host: a `POST` to the sign-out route with a sign-in's token ends
// that sign-in, answers 204 and has the base close its links (also under the base routes' old prefix, `/_p4/`), by a
// bearer token as by a URL token (both of the authenticator's paths mark the principals they make, which a spread,
// `Object.assign`, JSON or a structured clone drops); one whose sign-in a request just before ended answers 204 too,
// and so does one whose plugin reloaded between its authentication and its handler; a sign-in another authenticator
// issued is refused (403) and nothing ends, also when its token has the plugin's format. On Pi Roam's real server the
// same after a real edit and apply of the plugin (its code built and evaluated again) between a request's
// authentication and its handler. On Pi Roam's real server: the answer, then its links close, another sign-in of the
// same person staying; a request without a token, or with one ended already, gets Chord's 401, as every route that
// needs a principal answers.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	type PluginFacet,
	SIGN_OUT_PATH,
	type SignInId,
	until,
} from "@earendil-works/pi-roam/v1";
import { Authenticators, Http, type HttpRequest, type Router } from "@earendil-works/pi-roam/v1/server";
import { ids, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { SignIns } from "../contract.server.ts";
import { issuedHere } from "../sign-ins.ts";
import { request, SIGN_IN, type SignInWorld, signInWorld } from "./support.ts";

/**
 * The guard of a case whose work is builds, CPU-bound: its apply rebuilds the plugin: 3 s alone, up to 104 s in the
 * gates (ERNDL-1516; ERNDL-1515 would cut the work). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** A WebSocket to the server's links endpoint signed in with `token`, once it opened. */
async function linked(port: number, token: string): Promise<WebSocket> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/chord`, ["pi-roam", `pi.token.${token}`]);
	await new Promise<void>((resolve, reject) => {
		socket.addEventListener("open", () => resolve(), { once: true });
		socket.addEventListener("error", () => reject(new Error("the link did not open")), { once: true });
	});
	return socket;
}

/** Resolves once `socket` closed. */
const closedOf = (socket: WebSocket) =>
	socket.readyState === WebSocket.CLOSED
		? Promise.resolve()
		: new Promise<void>((resolve) => socket.addEventListener("close", () => resolve(), { once: true }));

/** Ada, a person of `w`'s store, with a sign-in of hers. */
async function ada(w: SignInWorld) {
	const signedInPerson = (await person(w, { name: "Ada" }, context)).person;
	const signIns = await w.host.get(SignIns, {}, context);
	const issued = await signIns.issue(
		{
			person: signedInPerson,
			name: "Ada",
			provider: "test",
			subject: signedInPerson,
			label: "laptop",
			kind: "browser",
		},
		context,
	);
	return { person: signedInPerson, signIns, ...issued };
}

/** Ada's sign-ins left, by id. */
async function left(w: SignInWorld, person: PersonId): Promise<readonly SignInId[]> {
	const signIns = await w.host.get(SignIns, {}, context);
	return (await signIns.rows.ofPersonByLastUse.page({ person }, 10, context)).items.map(({ signIn }) => signIn);
}

/** Signs out with `token` on `w`: the answer's status. */
async function out(w: SignInWorld, token: string): Promise<number> {
	return (await w.fetch(request(SIGN_OUT_PATH, { method: "POST", token }))).status;
}

/**
 * An authenticator of another plugin whose tokens have the sign-in plugin's format (`<id>.<secret>`): `token` signs in
 * as `principal`, whose sign-in is the token's id.
 */
function foreignAuthenticator(token: string, principal: PiRoamPrincipal): PluginFacet<PiRoamPrincipal> {
	return {
		name: "test.foreign",
		facet: defineFacet((_host, self) =>
			self.contribute(Authenticators, (sent) =>
				sent.headers.get("authorization") === `Bearer ${token}` ? principal : undefined,
			),
		),
	};
}

/** A request as the HTTP component hands it to the authenticators and the route (the fields they read). */
function asHttp(sent: Request): HttpRequest {
	const url = new URL(sent.url);
	const provenance = { kind: "local" } as const;
	return {
		method: sent.method,
		path: url.pathname,
		query: url.searchParams,
		headers: sent.headers,
		provenance,
	} as HttpRequest;
}

/** The principal `w`'s authenticators sign `sent` in as, asked in order as the HTTP component asks them. */
async function authenticated(w: SignInWorld, sent: HttpRequest): Promise<PiRoamPrincipal | undefined> {
	for (const { authenticate } of (await w.host.registry(Authenticators, context)).value) {
		const principal = (await authenticate(sent, context)) as PiRoamPrincipal | undefined;
		if (principal !== undefined) return principal;
	}
	return undefined;
}

/** A wrap around the sign-out route that ends the request's sign-in first, as a request just before would. */
const ENDED_JUST_BEFORE: PluginFacet<PiRoamPrincipal> = {
	name: "test.ended-before",
	facet: defineFacet((_host, self) =>
		self.contribute(Http, {
			wraps: [
				{
					name: "ended-before",
					phase: "observe",
					scope: "all",
					route: `POST ${SIGN_OUT_PATH}`,
					wrap: async (sent, next, ctx) => {
						const principal = ctx.principal as Extract<PiRoamPrincipal, { kind: "person" }>;
						const signIns = await ctx.get(SignIns, {});
						assert.equal(
							await signIns.revoke({ person: principal.person, signIn: principal.signIn! }, ctx),
							true,
						);
						return next(sent);
					},
				},
			],
		}),
	),
};

describe("the sign-out route", () => {
	it("ends the request's own sign-in, answers 204 and has its links closed", async () => {
		const w = await signInWorld(context);
		try {
			const signedIn = await ada(w);
			assert.equal(await out(w, signedIn.token), 204);
			assert.deepEqual(await left(w, signedIn.person), []);
			assert.deepEqual(w.closed, [signedIn.signIn]);
		} finally {
			await w.close(context);
		}
	});

	// Desktop apps released before the rename sign out there.
	it("is served under the base routes' old prefix too", async () => {
		const w = await signInWorld(context);
		try {
			const signedIn = await ada(w);
			const sent = request("/_p4/sign-out", { method: "POST", token: signedIn.token });
			assert.equal((await w.fetch(sent)).status, 204);
			assert.deepEqual(await left(w, signedIn.person), []);
		} finally {
			await w.close(context);
		}
	});

	// Astra, ERNDL-1271 round 1, should 9: `revoke`'s `false` was taken for an ended sign-in whatever its issuer.
	it("answers 204 for a sign-in a request just before ended", async () => {
		const w = await signInWorld(context, [ENDED_JUST_BEFORE]);
		try {
			const signedIn = await ada(w);
			assert.equal(await out(w, signedIn.token), 204);
			assert.deepEqual(await left(w, signedIn.person), []);
		} finally {
			await w.close(context);
		}
	});

	// Astra, ERNDL-1271 round 2, must 1: the route told its own sign-ins by the token's format.
	it("refuses a sign-in another authenticator issued, ending nothing, also with a token of the plugin's format", async () => {
		const token = "elsewhere.a-secret-of-its-own";
		const principal: PiRoamPrincipal = {
			kind: "person",
			person: ids.person("ada"),
			name: "Ada",
			signIn: ids.signIn("elsewhere"),
		};
		const w = await signInWorld(context, [foreignAuthenticator(token, principal)]);
		try {
			const signedIn = await ada(w);
			assert.equal(await out(w, token), 403);
			assert.deepEqual(await left(w, signedIn.person), [signedIn.signIn]);
			assert.deepEqual(w.closed, []);
		} finally {
			await w.close(context);
		}
	});

	it("marks the principals both of its authenticator's paths make, and ends a sign-in by a URL token too", async () => {
		const w = await signInWorld(context);
		try {
			const signedIn = await ada(w);
			const bearer = await authenticated(
				w,
				asHttp(request(SIGN_OUT_PATH, { method: "POST", token: signedIn.token })),
			);
			assert.equal(bearer !== undefined && issuedHere(bearer), true);
			const { url } = await signedIn.signIns.urlToken({ signIn: signedIn.signIn, path: SIGN_OUT_PATH }, context);
			const byUrl = await authenticated(w, asHttp(request(url, { method: "POST" })));
			assert.equal(byUrl !== undefined && issuedHere(byUrl), true);
			const again = await signedIn.signIns.urlToken({ signIn: signedIn.signIn, path: SIGN_OUT_PATH }, context);
			assert.equal((await w.fetch(request(again.url, { method: "POST" }))).status, 204);
			assert.deepEqual(await left(w, signedIn.person), []);
		} finally {
			await w.close(context);
		}
	});

	// Astra and Opus, ERNDL-1271 round 3: the mark was enumerable, so a spread or `Object.assign` copy kept it.
	it("marks the principal it returns, which a spread, Object.assign, JSON or a structured clone drops; the route refuses such a copy", async () => {
		const w = await signInWorld(context);
		try {
			const signedIn = await ada(w);
			const sent = asHttp(request(SIGN_OUT_PATH, { method: "POST", token: signedIn.token }));
			const principal = await authenticated(w, sent);
			assert.ok(principal !== undefined && issuedHere(principal));
			const copies = {
				spread: { ...principal },
				assign: Object.assign({}, principal),
				clone: structuredClone(principal),
				json: JSON.parse(JSON.stringify(principal)) as PiRoamPrincipal,
			};
			for (const [how, copy] of Object.entries(copies)) {
				assert.deepEqual(copy, principal, how);
				assert.equal(issuedHere(copy), false, how);
			}
			const route = (await w.host.registry(Http, context)).value.route("POST", SIGN_OUT_PATH);
			assert.ok(route !== undefined && route !== "bad_path");
			await assert.rejects(
				w.host.root((ctx) => route.handler(sent, ctx), context, { principal: copies.spread }),
				(error: unknown) => isChordError(error, "forbidden"),
			);
			assert.deepEqual(await left(w, signedIn.person), [signedIn.signIn]);
		} finally {
			await w.close(context);
		}
	});

	it("answers 204 when the plugin reloaded between the request's authentication and its handler", async () => {
		const w = await signInWorld(context);
		try {
			const signedIn = await ada(w);
			const sent = asHttp(request(SIGN_OUT_PATH, { method: "POST", token: signedIn.token }));
			const principal = await authenticated(w, sent);
			await w.reload(SIGN_IN.name, context);
			const route = (await w.host.registry(Http, context)).value.route("POST", SIGN_OUT_PATH);
			assert.ok(route !== undefined && route !== "bad_path");
			const answer = await w.host.root((ctx) => route.handler(sent, ctx), context, { principal });
			assert.deepEqual(answer, { kind: "json", value: null, status: 204 });
			assert.deepEqual(await left(w, signedIn.person), []);
		} finally {
			await w.close(context);
		}
	});
});

describe("signing out on Pi Roam's server", () => {
	it("ends the request's own sign-in and answers, then its links close; another of the person's stays", async () => {
		const server = await testServer({}, context);
		try {
			const ada = (await person(server, { name: "Ada" }, context)).person;
			const [laptop, phone] = await server.host.root(async (ctx) => {
				const signIns = await ctx.get(SignIns, {});
				const issue = (label: string) =>
					signIns.issue({ person: ada, name: "Ada", provider: "test", subject: ada, label, kind: "browser" }, ctx);
				return [await issue("laptop"), await issue("phone")] as const;
			}, context);
			const laptopLink = await linked(server.port, laptop.token);
			const phoneLink = await linked(server.port, phone.token);
			const out = (token?: string) =>
				fetch(`http://127.0.0.1:${server.port}${SIGN_OUT_PATH}`, {
					method: "POST",
					headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
					signal: context.abortSignal,
				});
			const answered = await out(laptop.token);
			assert.equal(answered.status, 204);
			await closedOf(laptopLink);
			assert.equal(phoneLink.readyState, WebSocket.OPEN, "the person's other sign-in stays");
			assert.equal((await out(laptop.token)).status, 401, "a token ended already");
			assert.equal((await out()).status, 401, "no token");
			// A test server's own sign-in (another authenticator's): refused, it goes on.
			const tested = server.token({ kind: "person", person: ids.person("ada"), name: "Ada" });
			assert.equal((await out(tested)).status, 403);
			assert.equal(
				(
					await fetch(`http://127.0.0.1:${server.port}/_pi-roam/signed-in`, {
						headers: { authorization: `Bearer ${tested}` },
					})
				).status,
				200,
			);
			const left = await server.host.root(
				async (ctx) =>
					(await (await ctx.get(SignIns, {})).rows.all.page({}, 10, ctx)).items.map(({ signIn }) => signIn),
				context,
			);
			assert.deepEqual(left, [phone.signIn]);
			phoneLink.close();
		} finally {
			await server.close(context);
		}
	});

	it(
		"answers 204 when an apply rebuilt the plugin between the request's authentication and its handler",
		BUILDS,
		async () => {
			const e = await kindE2E(["sign-in"], context);
			try {
				const ada = (await person(e.t, { name: "Ada" }, context)).person;
				const issued = await e.t.host.root(async (ctx) => {
					const signIns = await ctx.get(SignIns, {});
					const made = await signIns.issue(
						{
							person: ada,
							name: "Ada",
							provider: "test",
							subject: ada,
							label: "laptop",
							kind: "browser",
						},
						ctx,
					);
					return { person: ada, ...made };
				}, context);
				const sent = asHttp(request(SIGN_OUT_PATH, { method: "POST", token: issued.token }));
				let principal: PiRoamPrincipal | undefined;
				for (const { authenticate } of (await e.t.host.registry(Authenticators, context)).value) {
					principal ??= (await authenticate(sent, context)) as PiRoamPrincipal | undefined;
				}
				const handlerOf = (router: Router) => {
					const route = router.route("POST", SIGN_OUT_PATH);
					return route === undefined || route === "bad_path" ? undefined : route.handler;
				};
				const before = handlerOf((await e.t.host.registry(Http, context)).value);
				await e.reload("sign-in");
				// The rebuilt plugin's route is contributed once its old object closed, after the apply.
				const router = await until(
					await e.t.host.registry(Http, context),
					(now) => handlerOf(now) !== before,
					within("the rebuilt route", context),
				);
				const handler = handlerOf(router)!;
				const answer = await e.t.host.root((ctx) => handler(sent, ctx), context, { principal });
				assert.deepEqual(answer, { kind: "json", value: null, status: 204 });
			} finally {
				await e.close();
			}
		},
	);
});
