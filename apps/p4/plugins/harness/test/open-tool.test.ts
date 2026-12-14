// The agents' `open` tool (`open-tool.ts`) on a real session's worker with a faux model, called from a script (it is
// behind code mode): a thing in the session is shown to the person whose message started the turn, named; its call's
// details (written before it answers) name the thing and the author of the run's first entry; a thing at a place
// elsewhere where the agents have a role is shown too; one they can't reach is refused with the one refusal (gone
// alike), and so is one hidden in the session (a hidden row is no way in) whose home they have no role at; a turn
// another session's agent started has nobody to show it to. Mutation rules: `test/mutations.ts` (`open-tool`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	sessionOf,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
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
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, withChordHost } from "@earendil-works/p4/v1/worker";
import { INPUT_ENTRY } from "../contract.ts";
import { OPEN_TOOL } from "../open-shown.ts";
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

/** A notebook named `name` made by the owner in `workspace`. */
const notebook = (workspace: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), NotesKind, { workspace, name, input: {}, by: by() }, ctx)).thing,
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
	it("shows a thing in the session to the person who started the turn, its details naming them", async () => {
		const plan = await notebook(h.workspace, "Plan");
		const { isError, text } = await script(`return await tools.pi__things__workspace__open({ thing: "${plan}" });`);
		assert.equal(isError, false, text);
		assert.deepEqual(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)), {
			opened: true,
			for: owner.name,
		});
	});

	it("writes its details before answering: the thing and the asker (read from the run's first entry)", async () => {
		const plan = await notebook(h.workspace, "Details");
		const extension = await thingsExtension(h.host, context);
		const tool = extension.tools!.find(({ name }) => name === OPEN_TOOL)!;
		const written: unknown[] = [];
		const first = 7;
		const input = { kind: INPUT_ENTRY, data: { author: { kind: "person", person: owner.person, name: "Ann" } } };
		// The parts of a tool call's api `open` uses: the live doc's run, the entry by id (read in a commit), details.
		const api = {
			conversationId: 1,
			snapshot: async () => ({ run: { first } }),
			commit: async (change: (tx: object) => unknown) =>
				change({ entry: async (id: number) => (id === first ? input : undefined) }),
			details: async (value: unknown) => {
				written.push(value);
			},
		};
		const answer = (await tool.execute({ thing: plan } as never, api as never, withChordHost(h.host, context))) as {
			structuredOutput: unknown;
			details: unknown;
		};
		const details = { thing: plan, to: { person: owner.person, name: "Ann" } };
		assert.deepEqual(
			[answer.structuredOutput, answer.details, written],
			[{ opened: true, for: "Ann" }, details, [details]],
		);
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
		const hidden = await notebook(other, "Hidden");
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
		const there = await notebook(shared, "There");
		const extension = await thingsExtension(h.host, context);
		const tool = extension.tools!.find(({ name }) => name === OPEN_TOOL)!;
		const input = { kind: INPUT_ENTRY, data: { author: { kind: "person", person: owner.person, name: "Ann" } } };
		const api = {
			conversationId: 1,
			snapshot: async () => ({ run: { first: 1 } }),
			commit: async (change: (tx: object) => unknown) => change({ entry: async () => input }),
			details: async () => {},
		};
		const answer = (await tool.execute({ thing: there } as never, api as never, withChordHost(h.host, context))) as {
			structuredOutput: unknown;
			details: unknown;
		};
		assert.deepEqual(
			[answer.structuredOutput, answer.details],
			[
				{ opened: true, for: "Ann" },
				{ thing: there, to: { person: owner.person, name: "Ann" } },
			],
		);
	});

	it("refuses a thing hidden in the session whose home the agents have no role at", async () => {
		// The agents are Admin of the session, so they hold Hide there and its row shows; a hidden row is no way in.
		const agents = { kind: "agent", session: sessionOf(h.workspace) } as const;
		const hidden = await notebook(pi, "Hidden");
		await store.setRole({ workspace: h.workspace, party: agents, role: "admin", source: by(), by: by() }, context);
		await store.setSwitch({ workspace: h.workspace, item: { kind: "thing", thing: hidden }, shown: false }, context);
		const { isError, text } = await script(
			`return await tools.pi__things__workspace__open({ thing: "${hidden}" }).catch((e) => e.message);`,
		);
		assert.equal(isError, false, text);
		assert.match(text, new RegExp(`${hidden} is no thing you can reach`));
	});

	it("has nobody to show it to in a turn another session's agent started", async () => {
		const plan = await notebook(h.workspace, "Agenda");
		scripted(`return await tools.pi__things__workspace__open({ thing: "${plan}" }).catch((e) => e.message);`);
		const harness = await h.harness(context);
		const author = { kind: "agent", session: "s-other" as SessionId, name: "Other" } as const;
		const id = await harness.submit(undefined, { text: "go", requestId: uuidv7(), author }, context);
		assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
		const { text } = h
			.results()
			.filter(({ tool }) => tool === "codemode")
			.at(-1)!;
		assert.match(text, /nobody to show it to: this turn was not started by a person's message/);
	});
});
