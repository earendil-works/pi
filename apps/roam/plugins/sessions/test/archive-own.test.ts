// The agents archiving their own session (`archive-own.ts`), run by a real session's main agent on a faux model
// (`testHarness`), the tool called from scripts: the session is archived once the run answered, never during it (the
// model's last request still finds it live); restored, a later run archives nothing. A run stopped after the mark
// archives nothing, nor does the next run. Refused at the call where the agents' role in the session gives no Move
// (Viewer): nothing archived after the run.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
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
import { fauxAssistantMessage, fauxText, fauxToolCall, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [] }, context);
	store = await thingsStore(t.host, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The script calling the tool, its answer or its error's message as the value. */
const ARCHIVE = `return await tools.pi__sessions__session__archive({}).catch((e) => ({ error: e.message }));`;

/** Whether the session is archived now. */
const archived = () =>
	t.host.root(
		async (ctx) => (await (await ctx.get(Things, {})).archivedOf({ workspaces: [h.workspace] }, ctx))[0]!.archived,
		context,
	);

/** The script's value of the latest codemode call. */
function scripted(): unknown {
	const { text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** Waits until the main conversation's run ended, its `afterRun` tasks included. */
async function runEnded(): Promise<void> {
	const harness = await h.harness(context);
	await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.waitForIdle(context);
}

describe("archiving its own session", () => {
	it("archives once the run answered, never during it; restored, a later run archives nothing", async () => {
		let duringRun: boolean | undefined;
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code: ARCHIVE })], { stopReason: "toolUse" }),
			async () => {
				duringRun = await archived();
				return fauxAssistantMessage([fauxText("Archiving this session.")]);
			},
		]);
		assert.equal((await h.ask("archive yourself", context)).status, "done");
		assert.deepEqual(scripted(), { archives: "when this run ends" });
		assert.equal(duringRun, false, "the model's last request finds the session live");
		await runEnded();
		assert.equal(await archived(), true, "archived once the run answered");

		await store.setArchived({ parent: pi, workspace: h.workspace, archived: false }, context);
		h.respond([fauxAssistantMessage([fauxText("Back.")])]);
		assert.equal((await h.ask("hello again", context)).status, "done");
		await runEnded();
		assert.equal(await archived(), false, "a later run archives nothing");
	});

	it("archives nothing for a run stopped after the mark, nor at the next run", async () => {
		const harness = await h.harness(context);
		const conversation = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code: ARCHIVE })], { stopReason: "toolUse" }),
			() => {
				// A person's Stop while the model answers: the run ends without its answer.
				void conversation.abort(context);
				return fauxAssistantMessage([fauxText("Archiving this session.")]);
			},
		]);
		assert.notEqual((await h.ask("archive yourself", context)).status, "done");
		assert.deepEqual(scripted(), { archives: "when this run ends" });
		await runEnded();
		h.respond([fauxAssistantMessage([fauxText("Still here.")])]);
		assert.equal((await h.ask("hello again", context)).status, "done");
		await runEnded();
		assert.equal(await archived(), false, "neither the stopped run nor the next one archives");
	});

	it("refuses at the call where the agents' role in the session gives no Move: Viewer", async () => {
		const agents = { kind: "agent", session: sessionOf(h.workspace) } as const;
		const { here } = (await h.harness(context)).objects!;
		const role = (role: "viewer" | "editor") =>
			store.setRole({ workspace: h.workspace, party: agents, role, source: by, by }, context);
		await role("viewer");
		try {
			await until(here.state, () => withTicks(here, "move") === undefined, within("Move gone", context));
			h.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code: ARCHIVE })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("I may not.")]),
			]);
			assert.equal((await h.ask("archive yourself", context)).status, "done");
			assert.deepEqual(
				scripted(),
				{
					error: "sessions: you may not archive this session: it needs Move (Editor) (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)",
				},
				"refused at the call without Move",
			);
			await runEnded();
			assert.equal(await archived(), false);
		} finally {
			await role("editor");
		}
		await until(here.state, () => withTicks(here, "move") !== undefined, within("Move back", context));
	});
});
