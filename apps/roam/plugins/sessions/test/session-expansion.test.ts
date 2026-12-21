// Sessions on the worker (`session-expansion.ts`): a mention of a session is read as the session's agents. Where they
// have no role, the composer's check says unavailable and the model reads its id and no name, with why and that a
// person can give them a role; once given one, the check says readable and the model reads the session's id, name and
// path, and how to list its things. `testHarness`'s fixture registers the type as the sessions plugin's worker facet
// does; the mentions plugin runs as shipped.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentKind,
	agentTool,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputMentions } from "@earendil-works/pi-roam/v1/harness";
import { Mentions } from "@earendil-works/pi-roam/v1/mentions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionMention, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type EntryRecord, fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { Expansion } from "@earendil-works/pi-roam/v1/worker/mentions";

const MENTIONS = fileURLToPath(new URL("../../mentions/", import.meta.url));

let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [MENTIONS] }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** Makes a session "Fix login" right below Pi, as the owner; its id. */
async function session(): Promise<SessionId> {
	const { person } = await owner(t, context);
	return await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: pi, name: "Fix login", input: {}, by: { kind: "person", person } },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
}

/** Gives the session's agents Viewer at `workspace`, as the owner. */
async function giveAgents(workspace: WorkspaceId, me: PiRoamPrincipal): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace }), "share")!;
			await share.setRole({ party: { kind: "agent", session: h.session }, role: "viewer" }, ctx);
		},
		context,
		{ principal: me },
	);
}

/** What the composer's check answers for a mention of `session`, asked as `person` (the owner: Send). */
async function check(session: SessionId, person: PiRoamPrincipal): Promise<readonly string[]> {
	return await h.host.root(
		async (ctx) =>
			withTicks(await ctx.get(Mentions, { session: h.session, conversation: ROOT_CONVERSATION }), "send")!.check(
				{ mentions: [{ type: SessionMention.name, subject: { session } }] },
				ctx,
			),
		context,
		{ principal: person },
	);
}

/** Sends "@Fix login" mentioning `session` to the main conversation as the owner; the input placed. */
async function sendMention(session: SessionId, me: Awaited<ReturnType<typeof owner>>): Promise<EntryRecord> {
	h.respond([fauxAssistantMessage("ok")]);
	const harness = await h.harness(context);
	const mentions = [{ type: SessionMention.name, subject: { session }, label: "Fix login", at: 0, end: 10 }];
	await h.host.root(async (ctx) => {
		const expansion = await ctx.get(Expansion, {});
		await harness.submit(
			undefined,
			{
				text: "@Fix login",
				requestId: uuidv7(),
				author: { kind: "person", person: me.person, name: "Ann" },
				mentions: (deadline, c) =>
					expansion.expand({ conversation: ROOT_CONVERSATION, text: "@Fix login", mentions, deadline }, c),
			},
			ctx,
		);
	}, context);
	await harness.durable.waitForIdle(context);
	const root = await harness.durable.root(context);
	const inputs = (await root.entries({ order: "ascending" }, 100, undefined, context)).items;
	return inputs.filter(({ kind }) => kind === INPUT_ENTRY).at(-1)!;
}

/** The text blocks of `input`'s model message after the sender block and the said text. */
const mentionText = (input: EntryRecord) =>
	(input.model![0]!.content as readonly { text?: string }[])
		.slice(2)
		.map((block) => block.text)
		.join("\n");

it("a session the agents have no role in is unavailable with why, its id and no name; given a role, its name and path", async () => {
	const me = await owner(t, context);
	const login = await session();
	assert.deepEqual(await check(login, me), ["unavailable"], "the check: no role there");
	const out = await sendMention(login, me);
	assert.equal(inputMentions(out)[0]?.outcome, "unavailable");
	assert.equal(
		mentionText(out),
		`<mention n="1" type="${agentKind(SessionMention.name)}" session="${login}" label="Fix login" available="false" ` +
			`reason="this session's agents have no role in that session; a person can give them one"/>`,
	);

	await giveAgents(login, me);
	assert.deepEqual(await check(login, me), ["readable"], "the check: readable once given a role");
	const read = await sendMention(login, me);
	assert.equal(inputMentions(read)[0]?.outcome, "expanded");
	const text = mentionText(read);
	assert.ok(
		text.startsWith(
			`<mention n="1" type="${agentKind(SessionMention.name)}" session="${login}" name="Fix login" ` +
				`path="Root › Fix login" label="Fix login">`,
		),
		text,
	);
	assert.ok(text.includes(`Session "Fix login" (${login}), in Root.`), text);
	assert.ok(text.includes(`${agentTool(Workspace.name, "things")}({ workspace: "${login}" })`), "its things");
});
