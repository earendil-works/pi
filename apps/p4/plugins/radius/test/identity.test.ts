// Who a bearer is at Radius (`identity.ts`), against a scripted gateway on a loopback port: the principal, the
// organization's id and name and the person's name to show (each falling back as Radius leaves names out), the bearer
// sent as such; Radius refusing it (401), another status and an answer of another shape each say so, Radius's body
// never read into a problem.

import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { identityOf } from "../identity.ts";

/** The scripted answer: a status and a JSON body. */
let answer: { status: number; body: unknown };
/** The Authorization headers seen. */
let seen: string[];
let server: Server;
let gateway: string;

beforeEach(async () => {
	seen = [];
	server = createServer((request, response) => {
		seen.push(request.headers.authorization ?? "");
		response.writeHead(answer.status, { "content-type": "application/json" });
		response.end(JSON.stringify(answer.body));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	gateway = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
	server.closeAllConnections();
	await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Whether `error` says the message with key `key`. */
function says(key: string) {
	return (error: { details?: { message?: { key?: string } } }) => error.details?.message?.key === key;
}

describe("who a bearer is", () => {
	it("is the principal, its organization and the person's names, Radius's extra fields ignored", async () => {
		answer = {
			status: 200,
			body: {
				actor: { principal_id: "p-1", email: "ann@example.com", name: "Ann", extra: 1 },
				organization: { id: "org-1", name: "Acme" },
				more: true,
			},
		};
		assert.deepEqual(await identityOf(gateway, "b-1", context), {
			principal: "p-1",
			organization: "org-1",
			organizationName: "Acme",
			user: "ann@example.com",
		});
		assert.deepEqual(seen, ["Bearer b-1"]);
	});

	it("falls back to the ids where Radius gives no names", async () => {
		answer = { status: 200, body: { actor: { principal_id: "p-1" }, organization: { id: "org-1" } } };
		const who = await identityOf(gateway, "b-1", context);
		assert.equal(who.organizationName, "org-1");
		assert.equal(who.user, "p-1");
	});

	it("says Radius refused the bearer, failed, or answered another shape", async () => {
		answer = { status: 401, body: { error: "unauthorized" } };
		await assert.rejects(identityOf(gateway, "b-1", context), says("sessionEnded"));
		answer = { status: 500, body: {} };
		await assert.rejects(identityOf(gateway, "b-1", context), says("radiusFailed"));
		answer = { status: 200, body: { actor: {} } };
		await assert.rejects(identityOf(gateway, "b-1", context), says("radiusFailed"));
	});
});
