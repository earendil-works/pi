// The agent to agent tools on a session's worker (`worker.ts`, `tools.ts`, `receiver.ts`) as the model calls them, from
// scripts, on a test server with real workers for the other sessions (their faux model answers "Seen."): `send` places
// the message in the other session's main conversation by the agents' author (`{ kind: "agent", session, name }`),
// which its answer names, `{ as: "message" }`; `answer` reads that session's newest answer with the author of the input
// it followed; `stop` of an idle session stops nothing; `list` names the sessions of the network; a message from a
// session the agent can't start with gives one reply, spent once (`{ as: "reply" }`, then refused); each refusal
// reaches the script in its words (the agent's own session, an inbox of replies only); `inbox` reads a session's inbox,
// refuses a session's own agents setting it, and is withheld with the kind's other own tools while `manage` is off; the
// receiver's section is in the main conversation's requests while `send` is callable and goes with its switch; every
// tool is the main conversation's only (`scope: "main"`), so the main agent never offers their namespace to a subagent.
// One server and one harness for the file: each case's other sessions are its own, and a case changing the tools does
// it in an override of its own at the harness's session, removed at its end.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { type MessagesId, MessagesKind } from "../contract.ts";
import { RECEIVER_TEXT } from "../receiver.ts";
import { brokerTools } from "../tools.ts";

/** The plugin's folder: its worker facet is the session's. */
const A2A = fileURLToPath(new URL("../", import.meta.url));

/** The subagents plugin's folder: what the main agent may give a subagent (its `list`). */
const SUBAGENTS = fileURLToPath(new URL("../../subagents/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let anna: PagePerson;
let pi: WorkspaceId;
let seed: MessagesId;
let model: ModelChoice;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	anna = await machineOwner(t, context);
	pi = (await thingsStore(t.host, context)).pi;
	const provider = await testModelProvider(t, { workspace: pi, by: anna, script: ["Seen."], name: "Peers" }, context);
	model = { provider, model: ids.model("faux-1"), thinking: "off" };
	h = await testHarness(t, { plugins: [A2A, SUBAGENTS] }, context);
	const one = await t.host.get(OneThing, { kind: MessagesKind.name }, context);
	// The seed's id, as the things layer made it for the kind.
	seed = (await until(one.thing, (id) => id !== "", within("the seeded thing", context))) as MessagesId;
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The harness's session: the agents whose scripts call the tools. */
const me = (): SessionId => sessionOf(h.workspace);

/** Makes another session named `name` in Pi (Pi's network) with the faux model, Private when `closed`. */
async function peer(name: string, closed = false): Promise<SessionId> {
	return t.host.root(async (ctx) => {
		const input = { model, ...(closed ? { shared: false } : {}) };
		const by = { kind: "person", person: anna.person } as const;
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name, input, by },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
}

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** The newest answers of session `session` among its newest `entries`, read by the agents' `answer` until `done`. */
async function answersOf(session: SessionId, entries: number, done: (value: Answered) => boolean): Promise<Answered> {
	return eventually(
		async () =>
			(await script(
				`return await tools.pi__agent_to_agent__messages__answer({ session: "${session}", entries: ${entries} });`,
			)) as Answered,
		done,
	);
}

/** What `answer` answers, as a script returns it. */
type Answered = { state: string; answers: { text: string; author: unknown }[] };

describe("send and answer", () => {
	it("place the message by the agents' author, and read the answer it got with that author", async () => {
		const target = await peer("Target");
		assert.deepEqual(
			await script(
				`return await tools.pi__agent_to_agent__messages__send({ session: "${target}", message: "Status?" });`,
			),
			{ as: "message" },
		);
		const answered = await answersOf(target, 10, ({ answers }) => answers.length > 0);
		const name = await t.host.root(
			async (ctx) => (await ctx.get(Workspace, { workspace: me() })).info.value.name,
			context,
		);
		assert.deepEqual(
			answered.answers.map(({ text, author }) => ({ text, author })),
			[{ text: "Seen.", author: { kind: "agent", session: me(), name } }],
		);
	});
});

describe("stop and list", () => {
	it("stop an idle session as nothing stopped, and list the network's sessions", async () => {
		const quiet = await peer("Quiet");
		assert.deepEqual(
			await script(`return await tools.pi__agent_to_agent__messages__stop({ session: "${quiet}" });`),
			{ stopped: false },
		);
		const { sessions } = (await script("return await tools.pi__agent_to_agent__messages__list({});")) as {
			sessions: { may: string; session: string }[];
		};
		assert.ok(
			sessions.some((row) => row.session === quiet && row.may === "start"),
			"the new session is in the network",
		);
		assert.ok(!sessions.some((row) => row.session === me()), "never the agent's own session");
	});
});

describe("replies", () => {
	it("give one send back to a session that wrote, spent once", async () => {
		const asker = await peer("Asker", true);
		// The asker's agents send to the harness's session (its own call, as its worker): the harness's agent answers it.
		h.respond([fauxAssistantMessage([fauxText("noted")])]);
		await t.host.root(
			async (ctx) => {
				const ref = await ctx.get(MessagesKind.contract, { workspace: asker, thing: seed });
				await ref.send!({ session: me(), message: "Please confirm.", call: "t1:c1" }, ctx);
			},
			context,
			{ principal: { kind: "worker", session: asker } },
		);
		const send = `return await tools.pi__agent_to_agent__messages__send({ session: "${asker}", message: "Confirmed." });`;
		// The asker's message started a run here; the next script waits for it as a person's would.
		assert.deepEqual(await script(send), { as: "reply" });
		assert.deepEqual(await script(send), {
			error: `Error: agent-to-agent: session ${asker} takes only replies: it may be written to once it wrote to you`,
		});
	});
});

describe("refusals", () => {
	it("reach the script in the rule's words", async () => {
		const closed = await peer("Closed", true);
		assert.deepEqual(
			await script(`return await tools.pi__agent_to_agent__messages__answer({ session: "${closed}" });`),
			{
				error: `Error: agent-to-agent: session ${closed} takes only replies: it may be written to once it wrote to you`,
			},
		);
		assert.deepEqual(
			await script(`return await tools.pi__agent_to_agent__messages__send({ session: "${me()}", message: "hi" });`),
			{ error: "Error: agent-to-agent: that is your own session" },
		);
	});
});

describe("the inbox tool", () => {
	it("reads a session's inbox, and refuses its own agents setting it", async () => {
		assert.deepEqual(
			await script(`return await tools.pi__agent_to_agent__messages__inbox({ session: "${me()}" });`),
			{ inbox: "open", set: false, private: false },
		);
		assert.deepEqual(
			await script(
				`return await tools.pi__agent_to_agent__messages__inbox({ session: "${me()}", inbox: "replies" });`,
			),
			{
				error: `Error: agent-to-agent: setting session ${me()}'s inbox needs Admin there (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			},
		);
	});

	it("is withheld with the kind's other own tools while manage is off", async () => {
		const store = await thingsStore(t.host, context);
		const by = { kind: "person", person: anna.person } as const;
		const own = (await store.make(
			{ kind: MessagesKind.name, workspace: h.workspace, name: "Unmanaged", input: { disabled: ["manage"] }, by },
			context,
		)) as MessagesId;
		try {
			await eventually(callable, (names) => !names.includes("pi__agent_to_agent__messages__inbox"));
			assert.ok((await callable()).includes("pi__agent_to_agent__messages__send"), "the broker stays");
		} finally {
			await store.remove({ workspace: h.workspace, thing: own }, context);
		}
	});
});

/** The tools the main conversation's agent may call now. */
async function callable(): Promise<string[]> {
	const agent = await (await (await h.harness(context)).durable.root(context)).agent(context);
	return agent.callable.map(({ name }) => name);
}

describe("the receiver's section", () => {
	it("is in the main conversation's requests while send is callable, and goes with its switch", async () => {
		const store = await thingsStore(t.host, context);
		const by = { kind: "person", person: anna.person } as const;
		const own = (await store.make(
			{ kind: MessagesKind.name, workspace: h.workspace, name: "Here", input: { disabled: [] }, by },
			context,
		)) as MessagesId;
		try {
			await script("return {};");
			assert.ok(h.sections().get("a2a")?.includes(RECEIVER_TEXT) === true, "given");
			await t.host.root(async (ctx) => {
				const ref = await ctx.get(MessagesKind.contract, { workspace: h.workspace, thing: own });
				await ref.switchTool!({ tool: "send", on: false }, ctx);
			}, context);
			await eventually(
				async () => {
					await script("return {};");
					return h.sections();
				},
				(sections) => !sections.has("a2a"),
			);
		} finally {
			await store.remove({ workspace: h.workspace, thing: own }, context);
		}
	});
});

describe("the tools' scope", () => {
	it("keeps every broker tool to the main conversation", () => {
		for (const tool of brokerTools({ value: undefined })) assert.equal(tool.scope, "main", tool.name);
	});

	it("leaves the namespace out of what the main agent may give a subagent: all its tools are the main one's", async () => {
		const { tools } = (await script("return await tools.pi__subagents__tools__list({});")) as {
			tools: { name: string }[];
		};
		assert.ok(tools.length > 0, "the subagent tools offer some");
		assert.deepEqual(
			tools.filter(({ name }) => name.startsWith("pi__agent_to_agent")),
			[],
		);
	});
});
