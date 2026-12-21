// A version 1 worker's Question and withdrawal over a link to the current things server.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	memoryLinkPair,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	type PiRoamPrincipal,
	Question,
	Request,
	type RequestId,
	Server,
	SessionId,
	type SessionRequestDelivery,
	SessionRequestWrites,
	sessionOf,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { SessionDeliveries } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { eventually } from "../until.ts";
import { TestSession } from "./kinds.ts";
import { type World, world } from "./world.ts";

// A frozen copy of the old wire shape, not the current provider's declaration or its history.
const RequestKey = str<RequestId>();
const Receipt = obj({ request: RequestKey, status: oneOf("open", "resolved", "declined", "expired", "closed") });
const DurableIdText = str({ pattern: "^[1-9][0-9]{0,15}$" });
const OldWrites = thingsPlugin.remote("session-request-writes", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		raise: method(
			obj({
				input: obj({
					question: str({ min: 1, max: 4000 }),
					choices: opt(arr(str({ min: 1, max: 400 }), { min: 2, max: 10 })),
				}),
				why: str({ max: 4000 }),
				to: opt(arr(PersonId)),
				origin: obj({ conversation: DurableIdText, toolCall: str({ min: 1, max: 400 }) }),
				invocation: DurableIdText,
			}),
			Receipt,
		),
		withdraw: method(obj({ request: RequestKey }), Receipt),
	},
});
const BY = { kind: "plugin", plugin: ids.plugin("test.request-worker-compat") } as const;

async function setup(t: TestContext) {
	const deliveries: { session: SessionId; delivery: SessionRequestDelivery }[] = [];
	const w = await world(context, [
		{
			name: BY.plugin,
			facet: defineFacet((_host, self) =>
				self.contribute(SessionDeliveries, {
					deliver: async (session, delivery) => {
						deliveries.push({ session, delivery });
						return { kind: "delivered", entry: "committed card" };
					},
					main: async () => ({ kind: "main", conversation: "1" }),
				}),
			),
		},
	]);
	t.after(() => w.close(context));
	const store = await thingsStore(w.host, context);
	const session = sessionOf(
		await store.makeWorkspace(
			{ workspace: store.pi, kind: TestSession.name, name: "Asking session", input: { shared: true }, by: BY },
			context,
		),
	);
	const name = "Recipient";
	const person = await store.createPerson({ name, madeBy: BY }, context);
	const recipient = { kind: "person", person, name } as const;
	await store.setRole(
		{ workspace: session, party: { kind: "person", person }, role: "participant", source: BY, by: BY },
		context,
	);
	return { w, session, recipient, deliveries };
}

async function reader(w: World, principal: PiRoamPrincipal, t: TestContext) {
	const [server, client] = memoryLinkPair();
	const host = createHost<PiRoamPrincipal>({ onError: (error) => assert.fail(`request reader error ${error.kind}`) });
	t.after(() => host.close(context));
	w.host.accept(server, { principal }, context);
	host.connect(client, { principal: { kind: "server" } }, context);
	await host.load([], context);
	return host;
}

test("a v1 worker raises a Question, shares retries with v2, and still withdraws", async (t) => {
	const { w, session, recipient, deliveries } = await setup(t);
	const worker = { kind: "worker", session } as const;
	const old = (await reader(w, worker, t)).hold(OldWrites, { session }, context);
	const binding = await until(
		old.state,
		({ kind }) => kind === "live" || kind === "failed",
		within("v1 hold", context),
	);
	assert.equal(binding.kind, "live", "the current server binds the shipped v1 contract");
	const current = await (await reader(w, worker, t)).get(SessionRequestWrites, { session }, context);
	const ask = {
		input: { question: "Proceed?", choices: ["Yes", "No"] },
		why: "Ready for review",
		to: [recipient.person],
		origin: { conversation: "2", toolCall: "call_1" },
		invocation: "11",
	};
	const open = await old.raise(ask, context);
	assert.equal(open.status, "open");
	assert.deepEqual(
		await current.raise({ ...ask, type: Question.name }, context),
		open,
		"v2 retries the same v1 raise",
	);
	const { request } = open;
	const row = await eventually(() => {
		const row = w.rows("requests")[0];
		assert.equal(row?.entry, "committed card");
		return row;
	});
	assert.partialDeepStrictEqual(row, { request, type: Question.name, workspace: session, why: ask.why });
	assert.ok(typeof row?.input === "string");
	assert.deepEqual(JSON.parse(row.input), ask.input);

	const held = await (await reader(w, recipient, t)).get(Request, { request }, context);
	assert.ok(held.answer);
	const answer = { text: "Yes" };
	assert.equal((await held.answer({ answer }, context))?.kind, "resolved");
	await eventually(() => assert.equal(w.rows("requests")[0]?.delivery, "delivered"));
	assert.deepEqual(await old.raise(ask, context), { request, status: "resolved" });
	assert.equal(w.rows("requests").length, 1);
	assert.deepEqual(deliveries, [
		{ session, delivery: { kind: "raised", request, ...ask.origin } },
		{ session, delivery: { kind: "settled", request, ...ask.origin, status: "resolved", answer } },
	]);

	const next = { ...ask, invocation: "12" };
	const pending = await old.raise(next, context);
	assert.equal(pending.status, "open");
	assert.deepEqual(await old.withdraw({ request: pending.request }, context), {
		request: pending.request,
		status: "closed",
	});
	assert.deepEqual(await current.raise({ ...next, type: Question.name }, context), {
		request: pending.request,
		status: "closed",
	});
});

test("v1 and v2 worker writes share admission", async (t) => {
	const { w, session, recipient } = await setup(t);
	for (const principal of [
		{ kind: "worker", session: ids.session("another-session") },
		recipient,
		{ kind: "server" },
	] as const) {
		const host = await reader(w, principal, t);
		await refused(host.get(OldWrites, { session }, context), "forbidden", "notGiven");
		await refused(host.get(SessionRequestWrites, { session }, context), "forbidden", "notGiven");
	}
});
