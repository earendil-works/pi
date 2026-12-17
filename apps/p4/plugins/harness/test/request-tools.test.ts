// Session request tools through a real worker and Things store. The faux model runs a code-mode script.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Question, Request, type RequestId, withTicks } from "@earendil-works/p4/v1";
import { raiseAsServer, Things } from "@earendil-works/p4/v1/server";
import {
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";

let server: TestServer;
let worker: TestHarness;
let responder: Awaited<ReturnType<typeof person>>;

before(async () => {
	server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	worker = await testHarness(server, { plugins: [] }, context);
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
