// Signing a page out (`sign-out.ts`) on p4's real server: a `POST` to the sign-out route with a sign-in's token ends
// that sign-in and answers, then its links close, another sign-in of the same person staying; a request without a
// token, or with one ended already, gets Chord's 401, as every route that needs a principal answers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_OUT_PATH } from "@earendil-works/p4/v1";
import { testServer } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";
import { SignIns } from "../contract.server.ts";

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

describe("signing out", () => {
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
			assert.equal(answered.status, 200);
			await closedOf(laptopLink);
			assert.equal(phoneLink.readyState, WebSocket.OPEN, "the person's other sign-in stays");
			assert.equal((await out(laptop.token)).status, 401, "a token ended already");
			assert.equal((await out()).status, 401, "no token");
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
