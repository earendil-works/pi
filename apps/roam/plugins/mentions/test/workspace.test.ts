// Workspaces on the worker (`workspace.ts`): a mention of a workspace is read as the session's agents. Where they have
// no role, the composer's check says unavailable and the model reads its id and no name, with why and that a person
// can give them a role; once given one, the check says readable and the model reads the workspace's id, kind, name and
// path, the session defaults in effect there (the folder and the machine of a project's own) and the
// `pi__sessions__session__configure` call that moves it there.
// `testHarness` gives the real holding (the sessions plugin's), the harness and the mentions plugin; the coding plugin
// (built in) gives the project kind.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentKind,
	agentTool,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { INPUT_ENTRY, inputMentions } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type EntryRecord, fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { Mentions, WorkspaceMention } from "../contract.ts";
import { Expansion } from "../contract.worker.ts";

const MENTIONS = fileURLToPath(new URL("../", import.meta.url));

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

/** Makes a project "webshop" right below Pi in folder `t.home` on This device, as the owner; its id. */
async function project(): Promise<WorkspaceId> {
	const { person } = await owner(t, context);
	return await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const made = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "webshop", input: { folder: ids.folder(t.home) }, by: { kind: "person", person } },
			ctx,
		);
		return made.workspace;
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

/** What the composer's check answers for a mention of `workspace`, asked as `person` (the owner: Send). */
async function check(workspace: WorkspaceId, person: PiRoamPrincipal): Promise<readonly string[]> {
	return await h.host.root(
		async (ctx) =>
			withTicks(await ctx.get(Mentions, { session: h.session, conversation: ROOT_CONVERSATION }), "send")!.check(
				{ mentions: [{ type: WorkspaceMention.name, subject: { workspace } }] },
				ctx,
			),
		context,
		{ principal: person },
	);
}

/** Sends "@webshop" mentioning `workspace` to the main conversation as the owner; the input placed. */
async function sendMention(workspace: WorkspaceId, me: Awaited<ReturnType<typeof owner>>): Promise<EntryRecord> {
	h.respond([fauxAssistantMessage("ok")]);
	const harness = await h.harness(context);
	const mentions = [{ type: WorkspaceMention.name, subject: { workspace }, label: "webshop", at: 0, end: 8 }];
	await h.host.root(async (ctx) => {
		const expansion = await ctx.get(Expansion, {});
		await harness.submit(
			undefined,
			{
				text: "@webshop",
				requestId: uuidv7(),
				author: { kind: "person", person: me.person, name: "Ann" },
				mentions: (deadline, c) =>
					expansion.expand({ conversation: ROOT_CONVERSATION, text: "@webshop", mentions, deadline }, c),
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

it("a workspace the agents have no role in is unavailable with why, its id and no name; given a role, its defaults and the move", async () => {
	const me = await owner(t, context);
	const webshop = await project();
	assert.deepEqual(await check(webshop, me), ["unavailable"], "the check: no role there");
	const out = await sendMention(webshop, me);
	assert.equal(inputMentions(out)[0]?.outcome, "unavailable");
	assert.equal(
		mentionText(out),
		`<mention n="1" type="${agentKind(WorkspaceMention.name)}" workspace="${webshop}" label="webshop" available="false" ` +
			`reason="this session's agents have no role in this workspace; a person can give them one"/>`,
	);

	await giveAgents(webshop, me);
	assert.deepEqual(await check(webshop, me), ["readable"], "the check: readable once given a role");
	const read = await sendMention(webshop, me);
	assert.equal(inputMentions(read)[0]?.outcome, "expanded");
	const text = mentionText(read);
	assert.ok(
		text.startsWith(
			`<mention n="1" type="${agentKind(WorkspaceMention.name)}" workspace="${webshop}" ` +
				`kind="${agentKind(Project.name)}" name="webshop" path="Root › webshop" label="webshop">`,
		),
		text,
	);
	assert.ok(text.includes(`folder ${t.home} on "This device"`), "the project's folder and machine, by name");
	assert.ok(
		text.includes(`${agentTool(SessionWorkspace.name, "configure")}({ location: { machine: "`),
		"how to work in its folder",
	);
	assert.ok(text.includes(`folder: "${t.home}" } })`), "the edit call's folder");
	assert.ok(text.includes(`${agentTool(Workspace.name, "things")}({ workspace: "${webshop}" })`), "its things");
});
