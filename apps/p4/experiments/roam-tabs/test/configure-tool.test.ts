// `configure_session` (`configure-tool.ts`) run as a session's agent against the real server objects: the title, the
// use and the report target through `TabsSetup`, the model through the agent thing's `setModel` (an id or a unique
// name among the session's models; anything else refused with the models offered), the folder through `moveLocation`
// on the machine the conversation works on; the setup hint only while the session is unconfigured, and only in the
// main conversation. The tool's chord scope is the session's worker's: a root of the test's host as that worker.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Host,
	MAIN_CONVERSATION,
	type P4Principal,
	ThisDevice,
	until,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { testModelProvider } from "@earendil-works/p4/v1/testing";
import {
	type ConversationId,
	type HarnessSession,
	ROOT_CONVERSATION_ID,
	withChordHost,
} from "@earendil-works/p4/v1/worker";
import {
	type SessionsServer,
	sessionsServer,
	WITH_MACHINES,
	WITH_MODELS,
} from "../../../plugins/sessions/test/sessions.ts";
import { refused } from "../../../plugins/things/test/kind-server.ts";
import { configureTool } from "../configure-tool.ts";
import roamTabsServer from "../server.ts";
import { hintSection } from "../setup-hint.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [
		...WITH_MACHINES,
		...WITH_MODELS,
		{ name: "@earendil-works/p4-roam-tabs", facet: roamTabsServer },
	]);
});

afterEach(() => s.close());

/** A context whose chord scope is session `session`'s worker on the test's host, as the harness gives a tool. */
function asAgent(session: string): Context {
	const worker: P4Principal = { kind: "worker", session };
	// What `chord()` reads of the host: its `root`, here a root of the test's host as the worker.
	const host = {
		root: <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>, inner: Context) =>
			s.n.host.root(fn, inner, { principal: worker }),
	} as unknown as Host<P4Principal>;
	return withChordHost(host, context);
}

/** Session `session` as the harness gives it to a part, its main conversation working at `folder` on This device. */
async function harnessSession(session: string, folder: string): Promise<HarnessSession> {
	const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
	const device = await until(one.thing, (id) => id !== "", context);
	return {
		session,
		workspace: session,
		things: () => [],
		hold: () => {
			throw new Error("no holds in this test");
		},
		location: async () => ({ machine: device, folder }),
	} as unknown as HarnessSession;
}

/** Runs `configure_session` with `args` in conversation `conversation`; what it answered, read back. */
async function configure(session: HarnessSession, args: object, conversation = ROOT_CONVERSATION_ID) {
	const tool = configureTool(session);
	const result = await tool.execute(
		args as never,
		{ conversationId: conversation } as never,
		asAgent(session.session),
	);
	const text = (result.output ?? []).map((part) => (part.type === "text" ? part.text : "")).join("");
	return JSON.parse(text) as { changes: { field: string; from: string; to: string }[] };
}

describe("configure_session", () => {
	it("names the session, makes it a piece of work and sets its model by name", async () => {
		const ann = await s.n.person("Ann");
		await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context);
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const answer = await configure(await harnessSession(session, "/tmp"), {
			title: "Release plan",
			use: "work",
			model: "faux-1",
		});
		assert.deepEqual(
			answer.changes.map(({ field, to }) => [field, to]),
			[
				["title", "Release plan"],
				["use", "work"],
				["model", "faux-1"],
			],
		);
		const settings = await s.store.settings.of.page({ agent }, 10, context);
		assert.equal(settings.items.find((row) => row.conversation === MAIN_CONVERSATION)?.model?.model, "faux-1");
	});

	it("refuses a model the session isn't offered, naming those it is", async () => {
		const ann = await s.n.person("Ann");
		await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context);
		const session = await s.session("Robot");
		await assert.rejects(
			configure(await harnessSession(session, "/tmp"), { model: "gpt-17" }),
			(error: Error) => error.message.includes("no model gpt-17") && error.message.includes("faux-1"),
		);
	});

	it("moves the conversation's folder on its machine", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const answer = await configure(await harnessSession(session, "/tmp"), { cwd: "/tmp/project" });
		assert.deepEqual(answer.changes, [{ field: "cwd", from: "/tmp", to: "/tmp/project" }]);
		const settings = await s.store.settings.of.page({ agent }, 10, context);
		assert.equal(
			settings.items.find((row) => row.conversation === MAIN_CONVERSATION)?.location?.folder,
			"/tmp/project",
		);
	});

	it("refuses a report target that is no session", async () => {
		const session = await s.session("Robot");
		await refused(configure(await harnessSession(session, "/tmp"), { report_to: s.n.pi }), "invalid");
	});
});

describe("the setup hint", () => {
	it("is in the main conversation's prompt until the session is configured, never in another's", async () => {
		const session = await s.session("Robot");
		const harness = await harnessSession(session, "/tmp");
		const hint = hintSection(harness);
		const render = (conversation: ConversationId) =>
			hint.render({ conversationId: conversation } as never, asAgent(session));
		assert.match((await render(ROOT_CONVERSATION_ID)) ?? "", /not configured yet/);
		assert.equal(await render(2 as ConversationId), undefined);
		await configure(harness, {});
		assert.equal(await render(ROOT_CONVERSATION_ID), undefined);
	});
});
