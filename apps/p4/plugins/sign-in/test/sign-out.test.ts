// Signing a page out (`sign-out.ts`). On the plugin's host: a `POST` to the sign-out route with a sign-in's token ends
// that sign-in, answers 204 and has the base close its links; one whose sign-in a request just before ended answers 204
// too; a sign-in another authenticator issued is refused (403) and nothing ends. On p4's real server: the answer, then
// its links close, another sign-in of the same person staying; a request without a token, or with one ended already,
// gets Chord's 401, as every route that needs a principal answers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	SIGN_OUT_PATH,
} from "@earendil-works/p4/v1";
import { Authenticators, Http } from "@earendil-works/p4/v1/server";
import { testServer } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";
import { SignIns } from "../contract.server.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

/** A WebSocket to the server's links endpoint signed in with `token`, once it opened. */
async function linked(port: number, token: string): Promise<WebSocket> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/chord`, ["p4", `p4.token.${token}`]);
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
	const store = await w.host.get(ThingsStore, {}, context);
	const person = await store.createPerson({ name: "Ada", madeBy: { kind: "plugin", plugin: "test" } }, context);
	const signIns = await w.host.get(SignIns, {}, context);
	const issued = await signIns.issue(
		{ person: { id: person, name: "Ada" }, provider: "test", subject: person, label: "laptop", kind: "browser" },
		context,
	);
	return { person, signIns, ...issued };
}

/** Ada's sign-ins left, by id. */
async function left(w: SignInWorld, person: string): Promise<readonly string[]> {
	const signIns = await w.host.get(SignIns, {}, context);
	return (await signIns.rows.ofPerson.page({ person }, 10, context)).items.map(({ id }) => id);
}

/** Signs out with `token` on `w`: the answer's status. */
async function out(w: SignInWorld, token: string): Promise<number> {
	return (await w.fetch(request(SIGN_OUT_PATH, { method: "POST", token }))).status;
}

/** An authenticator of another plugin: the token `foreign` signs in as `principal`, with a sign-in of its own. */
function foreignAuthenticator(principal: P4Principal): PluginFacet<P4Principal> {
	return {
		name: "test.foreign",
		facet: defineFacet((_host, self) =>
			self.contribute(Authenticators, (sent) =>
				sent.headers.get("authorization") === "Bearer foreign" ? principal : undefined,
			),
		),
	};
}

/** A wrap around the sign-out route that ends the request's sign-in first, as a request just before would. */
const ENDED_JUST_BEFORE: PluginFacet<P4Principal> = {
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
						const principal = ctx.principal as Extract<P4Principal, { kind: "person" }>;
						const signIns = await ctx.get(SignIns, {});
						assert.equal(await signIns.revoke({ person: principal.id, id: principal.signIn! }, ctx), true);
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
			assert.deepEqual(w.closed, [signedIn.id]);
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

	it("refuses a sign-in another authenticator issued, ending nothing", async () => {
		const principal: P4Principal = { kind: "person", id: "ada", name: "Ada", signIn: "elsewhere" };
		const w = await signInWorld(context, [foreignAuthenticator(principal)]);
		try {
			const signedIn = await ada(w);
			assert.equal(await out(w, "foreign"), 403);
			assert.deepEqual(await left(w, signedIn.person), [signedIn.id]);
			assert.deepEqual(w.closed, []);
		} finally {
			await w.close(context);
		}
	});
});

describe("signing out on p4's server", () => {
	it("ends the request's own sign-in and answers, then its links close; another of the person's stays", async () => {
		const server = await testServer({}, context);
		try {
			const [laptop, phone] = await server.host.root(async (ctx) => {
				const store = await ctx.get(ThingsStore, {});
				const person = await store.createPerson({ name: "Ada", madeBy: { kind: "plugin", plugin: "test" } }, ctx);
				const signIns = await ctx.get(SignIns, {});
				const issue = (label: string) =>
					signIns.issue(
						{ person: { id: person, name: "Ada" }, provider: "test", subject: person, label, kind: "browser" },
						ctx,
					);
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
			const tested = server.token({ kind: "person", id: "ada", name: "Ada" });
			assert.equal((await out(tested)).status, 403);
			assert.equal(
				(
					await fetch(`http://127.0.0.1:${server.port}/_p4/signed-in`, {
						headers: { authorization: `Bearer ${tested}` },
					})
				).status,
				200,
			);
			const left = await server.host.root(
				async (ctx) => (await (await ctx.get(SignIns, {})).rows.all.page({}, 10, ctx)).items.map(({ id }) => id),
				context,
			);
			assert.deepEqual(left, [phone.id]);
			phoneLink.close();
		} finally {
			await server.close(context);
		}
	});
});
