// `thingMention` on the worker (ERNDL-1496; on the session's objects, ERNDL-1547): a kind that opts in with
// `thingMention` alone (the mention kind probe: no harness part, no tools) is never held; a mention's check and its
// expansion open the thing for their call as the agents (`getThing`), so a mentioned card expands to its kind's content
// with its id and the composer's check says readable; once the agents' tick on it is taken back on the server (a None
// row), the next check says unavailable and the next send's mention is unavailable: its ids, no content. A thing of a
// kind without its own `expand` (the probe's pin, a kind with no tools) gives its id and kind only, the kind (and the
// block's type) in agent form, as every listing the agents read names it, and no claim that a tool takes the id; a
// thing that doesn't exist is unavailable, with its ids.
// `testHarness` gives the real holding (the sessions plugin's), the harness and the mentions plugin.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentKind,
	type Contract,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type ThingId,
	type ThingKind,
	uuidv7,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, type InputAuthor, inputMentions } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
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
import { HeldThings } from "@earendil-works/pi-roam/v1/worker/harness";
import { CardKind, PinKind } from "../../../test/plugins/mention-kind/contract.ts";
import { Mentions, type MentionTypeName } from "../contract.ts";
import { Expansion } from "../contract.worker.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/mention-kind/", import.meta.url));
const MENTIONS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	t = await testServer({ plugins: [PROBE, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [PROBE, MENTIONS] }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** Sends "@<label> @<label>…" mentioning `things` of `Kind` to the main conversation as `author`; the input placed. */
async function sendMention(
	Kind: { readonly name: string },
	things: readonly ThingId[],
	author: InputAuthor,
	label = "Card",
): Promise<EntryRecord> {
	h.respond([fauxAssistantMessage("ok")]);
	const harness = await h.harness(context);
	const said = `@${label}`;
	const mentions = things.map((thing, index) => ({
		// A thing kind's mention type is named as the kind (`thingMention`): the same text, another brand.
		type: Kind.name as MentionTypeName,
		subject: { workspace: h.workspace, thing },
		label,
		at: index * (said.length + 1),
		end: index * (said.length + 1) + said.length,
	}));
	const text = things.map(() => said).join(" ");
	await h.host.root(async (ctx) => {
		const expansion = await ctx.get(Expansion, {});
		await harness.submit(
			undefined,
			{
				text,
				requestId: uuidv7(),
				author,
				mentions: (deadline, c) =>
					expansion.expand({ conversation: ROOT_CONVERSATION, text, mentions, deadline }, c),
			},
			ctx,
		);
	}, context);
	await harness.durable.waitForIdle(context);
	const root = await harness.durable.root(context);
	const inputs = (await root.entries({ order: "ascending" }, 100, undefined, context)).items;
	return inputs.filter(({ kind }) => kind === INPUT_ENTRY).at(-1)!;
}

/** Makes a thing of `Kind` named `name` in the harness's workspace as the owner; its id. */
async function make<C extends Contract, F>(
	Kind: ThingKind<C, Record<string, never>, F>,
	name: string,
): Promise<ThingId> {
	const { person } = await owner(t, context);
	return await t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					Kind,
					{ workspace: h.workspace, name, input: {}, by: { kind: "person", person } },
					ctx,
				)
			).thing,
		context,
	);
}

/** What the composer's check answers for mentions of `things` of `Kind`, asked as `person` (the owner: Send). */
async function check(
	Kind: { readonly name: string },
	things: readonly ThingId[],
	person: PiRoamPrincipal,
): Promise<readonly string[]> {
	return await h.host.root(
		async (ctx) =>
			withTicks(await ctx.get(Mentions, { session: h.session, conversation: ROOT_CONVERSATION }), "send")!.check(
				{
					mentions: things.map((thing) => ({
						type: Kind.name as MentionTypeName,
						subject: { workspace: h.workspace, thing },
					})),
				},
				ctx,
			),
		context,
		{ principal: person },
	);
}

it("a mentioned card opens for the call, never held; its agents out, check and mention unavailable, its id kept", async () => {
	const me = await owner(t, context);
	const { person } = me;
	const card = await make(CardKind, "Card");
	assert.deepEqual(await check(CardKind, [card], me), ["readable"], "the check: readable");
	const author = { kind: "person", person, name: "Ann" } as const;
	const read = await sendMention(CardKind, [card], author);
	assert.equal(inputMentions(read)[0]?.outcome, "expanded");
	assert.ok(JSON.stringify(read.model).includes(card), "a card the agents may read: its id reaches the model");
	assert.ok(JSON.stringify(read.model).includes("title: A card"), "its kind's content");
	const held = (await h.host.registry(HeldThings, context)).value;
	assert.equal(held?.things.has(CardKind.name), false, "a mentionable kind is never held");
	// The agents taken out of the card on the server: the check and the mention carry nothing of it.
	await t.host.root(
		async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: h.workspace }), "share")!;
			// A None row on the card for the session's agents takes them out of it (things-decisions 228).
			await share.setRole({ thing: card, party: { kind: "agent", session: h.session }, role: "none" }, ctx);
		},
		context,
		{ principal: me },
	);
	assert.deepEqual(await check(CardKind, [card], me), ["unavailable"], "the check: unavailable once taken out");
	const withdrawn = await sendMention(CardKind, [card], author);
	assert.equal(inputMentions(withdrawn)[0]?.outcome, "unavailable");
	assert.ok(JSON.stringify(withdrawn.model).includes(card), "its id once withdrawn");
	assert.ok(!JSON.stringify(withdrawn.model).includes("A card"), "no content once withdrawn");
});

it("a kind without its own expansion gives its id and kind only, no tool promised; a thing that doesn't exist is unavailable, its id kept", async () => {
	const me = await owner(t, context);
	const pin = await make(PinKind, "Pin");
	const gone = ids.thing("t-never-made");
	const reported = mock.method(console, "error", () => {});
	let input: EntryRecord;
	try {
		assert.deepEqual(await check(PinKind, [pin, gone], me), ["readable", "unavailable"]);
		input = await sendMention(PinKind, [pin, gone], { kind: "person", person: me.person, name: "Ann" }, "Pin");
		const mentions = reported.mock.calls.filter((call) => String(call.arguments[0]).includes("mentions:"));
		assert.equal(mentions.length, 0, "a thing out of reach is no error: nothing reported");
	} finally {
		mock.restoreAll();
	}
	const text = (input.model![0]!.content as readonly { text?: string }[]).map((block) => block.text);
	// The pin kind has no tools here: its mention names no tool that would take the id.
	const agent = await (await (await h.harness(context)).durable.root(context)).agent(context);
	assert.equal(
		agent.callable.some(({ name }) => name.startsWith(`${agentKind(PinKind.name)}__`)),
		false,
	);
	assert.equal(inputMentions(input)[1]?.outcome, "unavailable", "the missing thing is unavailable");
	assert.deepEqual(text.slice(2), [
		`<mention n="1" type="${agentKind(PinKind.name)}" kind="${agentKind(PinKind.name)}" thing="${pin}" label="Pin">`,
		`A thing of kind ${agentKind(PinKind.name)}, id ${pin}.`,
		"</mention>",
		`<mention n="2" type="${agentKind(PinKind.name)}" kind="${agentKind(PinKind.name)}" thing="${gone}" label="Pin" available="false" reason="this session's agents may not read it; a person can give them a role where it is"/>`,
	]);
});
