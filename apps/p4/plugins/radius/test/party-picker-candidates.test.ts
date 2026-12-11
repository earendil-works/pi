// Radius's picker contribution on a real Pi, with the sign-in and organization endpoints served on loopback.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withAbortSignal } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { PartyPickerSources } from "@earendil-works/p4/v1/server/things";
import { type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { ORGANIZATION, oauthStandIn, signInRadius, USER } from "./oauth-stand-in.ts";

const MEMBERS = {
	ok: true,
	members: [
		{ user_id: "principal-1", email: USER },
		{ user_id: "user-2", email: USER, display_name: "Leo", groups: [{ id: "team-1" }], role: "member" },
		{ user_id: "user-3", email: "nina@example.test" },
	],
};
const GROUPS = {
	ok: true,
	groups: [
		{ id: "team-1", name: "Engineering", source: "external", member_count: 0 },
		{ id: "@owners", name: "@owners", source: "role", member_count: 1 },
	],
};

type Listing = "members" | "groups";
type Answer = { readonly status: number; readonly body: unknown };

/** Starts a Pi against the stand-in, whose listings the case can replace or hold. */
async function world(t: TestContext) {
	let gateway = "";
	const oauth = oauthStandIn(() => gateway);
	const requests: string[] = [];
	const directory = {
		answer: (kind: Listing): Answer | Promise<Answer> => ({
			status: 200,
			body: kind === "members" ? MEMBERS : GROUPS,
		}),
	};
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk: Buffer) => {
			body += chunk.toString("utf8");
		});
		request.on("end", () => {
			if (oauth.handle(request, body, response)) return;
			if (request.method === "GET" && request.url === "/v1/pi/servers?kind=env") {
				response.writeHead(200, { "content-type": "application/json" }).end('{"servers":[]}');
				return;
			}
			const base = `/v1/organizations/${encodeURIComponent(oauth.organization)}`;
			const kind =
				request.url === `${base}/members` ? "members" : request.url === `${base}/groups` ? "groups" : undefined;
			if (request.method !== "GET" || kind === undefined) {
				response.writeHead(404).end();
				return;
			}
			requests.push(request.url!);
			if (!oauth.valid.has((request.headers.authorization ?? "").replace(/^Bearer /, ""))) {
				response.writeHead(401).end();
				return;
			}
			void Promise.resolve(directory.answer(kind)).then(({ status, body }) => {
				response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
			});
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	gateway = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const before = process.env.P4_RADIUS_GATEWAY;
	process.env.P4_RADIUS_GATEWAY = gateway;
	let pi: TestServer | undefined;
	t.after(async () => {
		try {
			await pi?.close(context);
		} finally {
			if (before === undefined) delete process.env.P4_RADIUS_GATEWAY;
			else process.env.P4_RADIUS_GATEWAY = before;
			await new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			});
		}
	});
	pi = await testServer({}, context);
	return { pi, oauth, requests, directory };
}

/** Waits for the current Radius source. */
async function candidates(pi: TestServer) {
	const registry = await pi.host.registry(PartyPickerSources, context);
	const entries = await until(registry, (now) => now.length > 0, within("the Radius picker source", context));
	const source = entries.find((entry) => entry.plugin === "radius")?.value;
	assert.ok(source?.groups);
	return { people: source.people, groups: source.groups };
}

describe("the Radius party picker contribution", () => {
	it("appears while signed in without fetching either listing, then reads people and groups separately", async (t) => {
		const { pi, requests } = await world(t);
		assert.deepEqual((await pi.host.registry(PartyPickerSources, context)).value, []);
		await signInRadius(pi.host, context);
		const source = await candidates(pi);
		assert.deepEqual(requests, [], "sign-in does not read the directory");
		assert.deepEqual(
			await source.people(context),
			[
				{ key: "user-2", label: "Leo", detail: USER },
				{ key: "user-3", label: "nina@example.test" },
			],
			"only the signed-in Radius principal's ID is excluded",
		);
		assert.deepEqual(requests, [`/v1/organizations/${ORGANIZATION}/members`]);
		assert.deepEqual(await source.groups(context), [
			{ key: "team-1", label: "Engineering" },
			{ key: "@owners", label: "@owners" },
		]);
		assert.deepEqual(requests, [
			`/v1/organizations/${ORGANIZATION}/members`,
			`/v1/organizations/${ORGANIZATION}/groups`,
		]);
	});

	it("withdraws on sign-out, rejects old listings, and reads the next account separately", async (t) => {
		const { pi, oauth, requests, directory } = await world(t);
		await signInRadius(pi.host, context);
		const source = await candidates(pi);
		const registry = await pi.host.registry(PartyPickerSources, context);
		const started = Promise.withResolvers<void>();
		const reply = Promise.withResolvers<Answer>();
		t.after(() => reply.resolve({ status: 200, body: GROUPS }));
		directory.answer = () => {
			started.resolve();
			return reply.promise;
		};
		const pending = source.groups(context).then(
			(rows) => ({ kind: "rows" as const, rows }),
			(error: unknown) => ({ kind: "failed" as const, error }),
		);
		await started.promise;
		const commands = (await pi.host.registry(ServerCommands, context)).value;
		await commands.get("radius-logout")?.run(context);
		await until(registry, (now) => now.length === 0, within("Radius picker source withdraws", context));
		await assert.rejects(source.people(context), /the Radius account changed/);
		assert.deepEqual(requests, [`/v1/organizations/${ORGANIZATION}/groups`], "old sources make no new requests");
		oauth.organization = "next/org";
		await signInRadius(pi.host, context);
		const next = await candidates(pi);
		assert.notEqual(next.groups, source.groups);
		directory.answer = () => ({ status: 200, body: { ok: true, groups: [{ id: "next-team", name: "New team" }] } });
		reply.resolve({ status: 200, body: GROUPS });
		const old = await pending;
		assert.equal(old.kind, "failed", "an in-flight listing from a previous account is rejected");
		assert.match(String(old.error), /the Radius account changed/);
		assert.deepEqual(await next.groups(context), [{ key: "next-team", label: "New team" }]);
		assert.equal(requests.at(-1), "/v1/organizations/next%2Forg/groups");
	});

	it("rejects bad or refused listings and keeps a genuine empty list", async (t) => {
		const { pi, directory } = await world(t);
		const access = await signInRadius(pi.host, context);
		const source = await candidates(pi);
		directory.answer = () => ({ status: 200, body: { ok: true, members: [{ email: USER }] } });
		await assert.rejects(source.people(context), /unexpected Radius organization listing/);
		directory.answer = () => ({ status: 200, body: { ok: true, groups: [GROUPS.groups[0], GROUPS.groups[0]] } });
		await assert.rejects(source.groups(context), /duplicate candidate IDs/);
		const bearer = await access.token(context);
		directory.answer = () => ({ status: 403, body: { error: `untrusted text with bearer ${bearer}` } });
		await assert.rejects(source.groups(context), (error: Error) => {
			assert.match(error.message, /Radius answered 403/);
			assert.doesNotMatch(error.message, /untrusted text/);
			assert.equal(error.message.includes(bearer), false);
			return true;
		});
		directory.answer = () => ({ status: 200, body: { ok: true, groups: [] } });
		assert.deepEqual(await source.groups(context), []);
	});

	it("does not request members if the bearer names a different organization or the request is cancelled", async (t) => {
		const { pi, oauth, requests } = await world(t);
		await signInRadius(pi.host, context);
		const source = await candidates(pi);
		const stop = new AbortController();
		stop.abort(new Error("picker closed"));
		await assert.rejects(source.groups(withAbortSignal(stop.signal, context)), /picker closed/);
		oauth.organization = "another-org";
		await assert.rejects(source.people(context), /the Radius account changed/);
		assert.deepEqual(requests, [], "a context mismatch never lists the previously signed-in organization's members");
	});
});
