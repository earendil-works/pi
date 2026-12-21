// The agents' `open` tool (`open-tool.ts`) on a real session's worker with a faux model, called from a script (it is
// behind code mode): a thing in the session is shown to everyone viewing it (emitted on the worker's `Shows`, which
// every page showing the session hears through `ShownThings`), also from a turn no person started; its
// call's details (written before it answers) name the thing; a thing at a place elsewhere where the agents have a role
// is shown too; one they can't reach is refused with the one refusal (gone alike), and so is one hidden in the session
// (a hidden row is no way in) whose home they have no role at. Mutation rules: `test/mutations.ts` (`open-tool`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT as context,
	sessionOf,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner as machineOwner,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, withChordHost } from "@earendil-works/pi-roam/v1/worker";
import { OPEN_TOOL } from "../open-shown.ts";
import { Shows } from "../shown-things.ts";
import { thingsExtension } from "./world.ts";

let t: TestServer;
let h: TestHarness;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let pi: WorkspaceId;
let store: TestThings;

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [] }, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	store = await thingsStore(t.host, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const by = () => ({ kind: "person", person: owner.person }) as const;

/** A document named `name` made by the owner in `workspace`. */
const ownersDocument = (workspace: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), DocumentKind, { workspace, name, input: {}, by: by() }, ctx))
				.thing,
		context,
	);

/** The faux model's turn: one script, then "ok". */
function scripted(code: string): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
}

/** The script's result's text and whether it is an error, after the turn the owner's `go` started. */
async function script(code: string): Promise<{ readonly isError: boolean; readonly text: string }> {
	scripted(code);
	assert.equal((await h.ask("go", context)).status, "done");
	return h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
}

describe("open from a script", () => {
	it("shows a thing in the session: emitted to every page viewing it", async () => {
		const plan = await ownersDocument(h.workspace, "Plan");
		// Held while the call runs, as a page showing the session holds `ShownThings`.
		await h.host.root(async (ctx) => {
			const heard = Promise.withResolvers<unknown>();
			await (await ctx.get(Shows, {})).shown.on(({ value }) => heard.resolve(value), ctx);
			const { isError, text } = await script(
				`return await tools.pi__things__workspace__open({ thing: "${plan}" });`,
			);
			assert.equal(isError, false, text);
			assert.deepEqual(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)), { opened: true });
			// A named wait: a call that emitted nothing fails at the case's deadline, naming it.
			assert.deepEqual(await awaitWithContext(heard.promise, within("the shown thing", ctx)), { thing: plan });
		}, context);
	});

	it("shows a thing from a turn another session's agent started: no person asked", async () => {
		const plan = await ownersDocument(h.workspace, "From an agent");
		scripted(`return await tools.pi__things__workspace__open({ thing: "${plan}" });`);
		const harness = await h.harness(context);
		const author = { kind: "agent", session: ids.session("elsewhere"), name: "Elsewhere" } as const;
		const id = await harness.submit(undefined, { text: "go", requestId: uuidv7(), author }, context);
		assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
		const { isError, text } = h
			.results()
			.filter(({ tool }) => tool === "codemode")
			.at(-1)!;
		assert.equal(isError, false, text);
		assert.deepEqual(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)), { opened: true });
	});

	it("writes its details before answering: the thing", async () => {
		const plan = await ownersDocument(h.workspace, "Details");
		const extension = await thingsExtension(h.host, context);
		const tool = extension.tools!.find(({ name }) => name === OPEN_TOOL)!;
		const written: unknown[] = [];
		// The one part of a tool call's api `open` uses: its details.
		const api = {
			details: async (value: unknown) => {
				written.push(value);
			},
		};
		const answer = (await tool.execute({ thing: plan } as never, api as never, withChordHost(h.host, context))) as {
			structuredOutput: unknown;
			details: unknown;
		};
		const details = { thing: plan };
		assert.deepEqual([answer.structuredOutput, answer.details, written], [{ opened: true }, details, [details]]);
	});

	it("refuses a thing elsewhere the agents can't reach, and a gone one, alike", async () => {
		const other = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: pi, name: "Other", input: {}, by: by() },
						ctx,
					)
				).workspace,
			context,
		);
		const hidden = await ownersDocument(other, "Hidden");
		const { isError, text } = await script(`
			const elsewhere = await tools.pi__things__workspace__open({ thing: "${hidden}" }).catch((e) => e.message);
			const gone = await tools.pi__things__workspace__open({ thing: "t_nothing" }).catch((e) => e.message);
			return { elsewhere, gone };
		`);
		assert.equal(isError, false, text);
		const { elsewhere, gone } = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
		assert.match(elsewhere, new RegExp(`^${hidden} is no thing you can reach: it is gone, or you have no role`));
		assert.equal(gone, elsewhere.replace(hidden, "t_nothing"));
	});

	it("shows a thing at a place elsewhere where the agents have a role", async () => {
		const shared = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: pi, name: "Shared", input: {}, by: by() },
						ctx,
					)
				).workspace,
			context,
		);
		const agents = { kind: "agent", session: sessionOf(h.workspace) } as const;
		await store.setRole({ workspace: shared, party: agents, role: "viewer", source: by(), by: by() }, context);
		const there = await ownersDocument(shared, "There");
		const extension = await thingsExtension(h.host, context);
		const tool = extension.tools!.find(({ name }) => name === OPEN_TOOL)!;
		const api = { details: async () => {} };
		const answer = (await tool.execute({ thing: there } as never, api as never, withChordHost(h.host, context))) as {
			structuredOutput: unknown;
			details: unknown;
		};
		assert.deepEqual([answer.structuredOutput, answer.details], [{ opened: true }, { thing: there }]);
	});

	it("refuses a thing hidden in the session whose home the agents have no role at", async () => {
		// The agents are Admin of the session, so they hold Hide there and its row shows; a hidden row is no way in.
		const agents = { kind: "agent", session: sessionOf(h.workspace) } as const;
		const hidden = await ownersDocument(pi, "Hidden");
		await store.setRole({ workspace: h.workspace, party: agents, role: "admin", source: by(), by: by() }, context);
		await store.setSwitch({ workspace: h.workspace, item: { kind: "thing", thing: hidden }, shown: false }, context);
		const { isError, text } = await script(
			`return await tools.pi__things__workspace__open({ thing: "${hidden}" }).catch((e) => e.message);`,
		);
		assert.equal(isError, false, text);
		assert.match(text, new RegExp(`${hidden} is no thing you can reach`));
	});
});
