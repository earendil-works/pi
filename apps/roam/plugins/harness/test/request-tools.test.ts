// Session request tools through a real worker and Things store. The faux model runs a code-mode script. The elevation
// tools: an ask at Global reused while pending, Admin once approved, taken back by a person (the agents told of it:
// `plugins/sessions/test/request-delivery.test.ts`), a second ask a renewal, a pending ask withdrawn.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	checkValue,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	NO_TIME,
	Question,
	Request,
	type RequestId,
	sessionOf,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import {
	AskElevation,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	raiseAsAgents,
	ThingRequest,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";

const PROBE = fileURLToPath(new URL("../../../test/plugins/request-raise-probe/", import.meta.url));

let server: TestServer;
let worker: TestHarness;
let responder: Awaited<ReturnType<typeof person>>;

before(async () => {
	server = await testServer({ plugins: [TEST_MODEL_PROVIDER, PROBE] }, context);
	worker = await testHarness(server, { plugins: [PROBE] }, context);
	responder = await person(
		server,
		{ name: "Private responder name", role: "participant", in: [worker.workspace] },
		context,
	);
});

after(async () => {
	try {
		await worker?.close(context);
	} finally {
		await server?.close(context);
	}
});

async function script(code: string, callId?: string): Promise<string> {
	worker.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code }, { id: callId })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await worker.ask("go", context)).status, "done");
	const result = worker
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1);
	assert.ok(result);
	assert.equal(result.isError, false, result.text);
	return result.text;
}

function parsed(text: string) {
	return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

function reply(request: RequestId, value: { text: string } | { why: string }) {
	return server.host.root(
		async (ctx) => {
			const ref = withTicks(await ctx.get(Request, { request }), "respond");
			assert.ok(ref);
			return "text" in value ? ref.answer({ answer: value }, ctx) : ref.decline(value, ctx);
		},
		context,
		{ principal: responder },
	);
}

it("requires a running tool invocation even with the session worker's host", () => {
	assert.throws(
		() =>
			raiseAsAgents(
				Question,
				{ input: { question: "Can we send it?" }, why: "" },
				withChordHost(worker.host, context),
			),
		/needs an active harness tool invocation/,
	);
});

it("creates distinct open receipts when a model reuses a tool-call id on separate turns", async () => {
	const ask = 'return await tools.pi__things__workspace__ask({ question: "Can we send it?" });';
	const first = parsed(await script(ask, "reused-call-id"));
	const second = parsed(await script(ask, "reused-call-id"));
	assert.equal(typeof first.request, "string");
	assert.equal(typeof second.request, "string");
	assert.deepEqual(first, { request: first.request, status: "open" });
	assert.deepEqual(second, { request: second.request, status: "open" });
	assert.notEqual(first.request, second.request, "distinct durable invocations must have different request ids");
});

it("keeps answers, respondent identities and decline reasons out of tool results and the stored tool transcript", async () => {
	const [{ request: answered }, { request: declined }, { request: pending }] = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const raise = () =>
			raiseAsServer(
				things,
				Question,
				{
					workspace: worker.workspace,
					input: { question: "May we publish?" },
					why: "Private question context",
					by: { kind: "agent", session: worker.session },
					to: [responder.person],
				},
				ctx,
			);
		return Promise.all([raise(), raise(), raise()]);
	}, context);
	const answer = "Private answer text";
	const reason = "Private decline reason";
	assert.equal((await reply(answered, { text: answer }))?.kind, "resolved");
	assert.equal((await reply(declined, { why: reason }))?.kind, "declined");
	const text = await script(`
		const read = (request) => tools.pi__things__workspace__requests({ request });
		const withdraw = () => tools.pi__things__workspace__withdraw({ request: ${JSON.stringify(pending)} });
		const withdrawn = await withdraw();
		const page = await tools.pi__things__workspace__requests({ closed: true });
		return {
			answered: await read(${JSON.stringify(answered)}), declined: await read(${JSON.stringify(declined)}),
			withdrawn, page,
		};
	`);
	const result = parsed(text);
	assert.deepEqual(result.withdrawn, { request: pending, status: "closed" });
	assert.equal(result.answered.status, "resolved");
	assert.equal(result.declined.status, "declined");
	assert.deepEqual(
		new Set(result.page.rows.map(({ request }: { request: RequestId }) => request)),
		new Set([answered, declined, pending]),
	);

	const root = await (await worker.harness(context)).durable.root(context);
	const { items } = await root.entries({ order: "ascending" }, 100, undefined, context);
	const savedResults = JSON.stringify(items.filter(({ kind }) => kind === "pi.tool-result"));
	assert.ok(savedResults.includes(answered));
	for (const privateValue of [answer, reason, responder.person, responder.name, "Private question context"]) {
		assert.ok(!text.includes(privateValue));
		assert.ok(!savedResults.includes(privateValue));
	}
});

it("keeps Question choices, reason and explicit recipients on the workspace tool", async () => {
	const other = await person(
		server,
		{ name: "Another participant", role: "participant", in: [worker.workspace] },
		context,
	);
	const input = { question: "When?", choices: ["Monday", "Tuesday"] };
	const why = "We need a day for the review.";
	const args = JSON.stringify({ ...input, why, to: [responder.person] });
	const { request, status } = parsed(await script(`return await tools.pi__things__workspace__ask(${args});`));
	assert.equal(status, "open");
	const read = () =>
		server.host.root(async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx), context, {
			principal: responder,
		});
	assert.partialDeepStrictEqual(await read(), { input, why, workspace: worker.workspace, eligible: 1 });
	await assert.rejects(() => server.host.root((ctx) => ctx.get(Request, { request }), context, { principal: other }));
	await assert.rejects(() => reply(request, { text: "Wednesday" }), /Choose one of the offered answers/);
	assert.equal((await reply(request, { text: "Tuesday" }))?.kind, "resolved");
});

it("raises a separately registered type from an independently bundled tool", async () => {
	const { request, status } = parsed(
		await script('return await tools.request_raise_probe__review({ subject: "Notes" });'),
	);
	assert.equal(status, "open");
	await server.host.root(
		async (ctx) => {
			const held = await ctx.get(Request, { request });
			assert.partialDeepStrictEqual(await held.read!({}, ctx), {
				type: "roam-test-request-raise-probe.review",
				workspace: worker.workspace,
				input: { subject: "Notes" },
			});
			assert.equal((await held.answer!({ answer: { accepted: true } }, ctx))?.kind, "resolved");
		},
		context,
		{ principal: responder },
	);
	const row = parsed(
		await script(`return await tools.pi__things__workspace__requests({request: ${JSON.stringify(request)}});`),
	);
	assert.equal(row.status, "resolved");
});

it("raises a Make request with only a kind from an independently bundled tool", async () => {
	const maker = await person(server, { name: "Document editor", role: "editor", in: [worker.workspace] }, context);
	const input = JSON.stringify({ kind: DocumentKind.name });
	const { request, status } = parsed(await script(`return await tools.request_raise_probe__make(${input});`));
	assert.equal(status, "open");
	await server.host.root(
		async (ctx) => {
			const held = withTicks(await ctx.get(Request, { request }), "view", "respond");
			assert.ok(held);
			assert.partialDeepStrictEqual(await held.read({}, ctx), {
				type: ThingRequest.name,
				workspace: worker.workspace,
				input: { kind: DocumentKind.name, category: "kind" },
			});
		},
		context,
		{ principal: maker },
	);
});

it("discovers the registered Make schema and suggests a name and a nested transport through code mode", async () => {
	const kind = "pi__mcp__server";
	const schema = parsed(await script(`return await tools.pi__things__workspace__request_schema({kind: "${kind}"});`));
	const prefill = { name: "Example", input: { transport: { kind: "http", url: "https://example.org/mcp" } } };
	assert.equal(checkValue(schema, prefill), undefined);
	assert.equal(checkValue(schema, { input: {} }), undefined);
	assert.ok(checkValue(schema, { input: { transport: { kind: "http" } } }));
	const args = JSON.stringify({ kind, prefill, why: "Connect this server." });
	const receipt = parsed(await script(`return await tools.pi__things__workspace__request(${args});`));
	assert.deepEqual(receipt, { request: receipt.request, status: "open" });
	await server.host.root(
		async (ctx) => {
			const held = withTicks(await ctx.get(Request, { request: receipt.request }), "view");
			assert.ok(held);
			assert.deepEqual((await held.read({}, ctx)).input, { kind: "pi.mcp.server", category: "kind", prefill });
		},
		context,
		{ principal: await owner(server, context) },
	);
});

it("asks for a thing by kind and leaves Make input to the responder", async () => {
	const maker = await person(server, { name: "Responder", role: "editor", in: [worker.workspace] }, context);
	const args = JSON.stringify({ kind: DocumentKind.name, why: "I need a place to record the decision." });
	const { request, status } = parsed(await script(`return await tools.pi__things__workspace__request(${args});`));
	assert.equal(status, "open");
	await server.host.root(
		async (ctx) => {
			const held = withTicks(await ctx.get(Request, { request }), "view", "respond");
			assert.ok(held);
			assert.partialDeepStrictEqual(await held.read({}, ctx), {
				type: ThingRequest.name,
				workspace: worker.workspace,
				input: { kind: DocumentKind.name, category: "kind" },
			});
			const result = await held.answer({ answer: { kind: DocumentKind.name, name: "Decisions", input: {} } }, ctx);
			assert.equal(result?.kind, "resolved");
		},
		context,
		{ principal: maker },
	);
	const row = parsed(
		await script(`return await tools.pi__things__workspace__requests({request: ${JSON.stringify(request)}});`),
	);
	assert.equal(row.status, "resolved");
	assert.deepEqual(Object.keys(row).sort(), ["closedAt", "expiresAt", "raisedAt", "request", "status", "type"]);
	const canceled = parsed(
		await script(`
		const { request } = await tools.pi__things__workspace__request(${args});
		return await tools.pi__things__workspace__withdraw({ request });
	`),
	);
	assert.equal(canceled.status, "closed");
	assert.notEqual(canceled.request, request);
});

it("asks for Admin at Global, holds it once approved, loses it when taken back, and asks again as a renewal", async () => {
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const args = JSON.stringify({ workspace: pi, why: "Set up the release sessions." });
	const code = `return await tools.pi__things__workspace__ask_elevation(${args});`;
	const first = parsed(await script(code));
	assert.deepEqual(first, { request: first.request, status: "open" });
	assert.deepEqual(parsed(await script(code)), first, "a pending ask at the place is reused");
	const roleAt = async () => {
		const rows = JSON.parse(
			await script("return await tools.pi__things__workspace__workspaces({});").then((text) =>
				text.slice(text.indexOf("["), text.lastIndexOf("]") + 1),
			),
		) as { workspace: string; role: string }[];
		return rows.find((row) => row.workspace === pi)?.role;
	};
	assert.notEqual(await roleAt(), "admin", "no Admin before approval");
	const admin = await owner(server, context);
	const approve = (request: RequestId, until: EpochMs) =>
		server.host.root(
			async (ctx) => {
				const held = withTicks(await ctx.get(Request, { request }), "view", "respond");
				assert.ok(held);
				assert.partialDeepStrictEqual(await held.read({}, ctx), { type: AskElevation.name, workspace: pi });
				return (await held.answer({ answer: { workspace: pi, until } }, ctx))?.kind;
			},
			context,
			{ principal: admin },
		);
	assert.equal(await approve(first.request, NO_TIME), "resolved");
	assert.equal(await roleAt(), "admin", "the agents hold Admin by the elevation");
	await server.host.root(
		async (ctx) =>
			withTicks(await ctx.get(Workspace, { workspace: pi }), "share")!.takeBack(
				{ party: { kind: "agent", session: sessionOf(worker.workspace) } },
				ctx,
			),
		context,
		{ principal: admin },
	);
	assert.notEqual(await roleAt(), "admin", "taken back");
	// (The agents told of it in their main conversation: `plugins/sessions/test/request-delivery.test.ts`.)
	const renewal = parsed(await script(code));
	assert.notEqual(renewal.request, first.request);
	const input = await server.host.root(
		async (ctx) =>
			(await withTicks(await ctx.get(Request, { request: renewal.request }), "view")!.read({}, ctx)).input,
		context,
		{ principal: await owner(server, context) },
	);
	assert.deepEqual(input, { renewal: { lasted: 0, workspace: pi } }, "asked again: a renewal of the last approval");
	const dropped = parsed(
		await script(
			`
			const { request } = await tools.pi__things__workspace__ask_elevation(${args});
			return await tools.pi__things__workspace__withdraw({ request });
		`,
		),
	);
	assert.equal(dropped.status, "closed", "the agents withdraw a pending ask");
});
