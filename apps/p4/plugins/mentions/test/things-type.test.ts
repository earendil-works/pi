// `thingMention` on the worker through the production holding (ERNDL-1496 review round 1: Astra's must 4, Astra's
// and Opus's must 2, Opus's must 3): a kind that opts in with `thingMention` alone (the mention kind probe: no harness
// part) is held for its mentions, so a mentioned card expands to its kind's content with its id; once the agents' tick
// on it is withdrawn on the server, the holding drops it and the next send's mention is unavailable: no id, no
// content. A held thing of a kind without its own `expand` (the probe's pin) gives its id and kind; a thing not held
// (an id the holding never listed) is unavailable. `testHarness` gives the real holding (the sessions plugin's), the
// harness and the mentions plugin.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Contract,
	BACKGROUND_CONTEXT as context,
	INPUT_ENTRY,
	type InputAuthor,
	inputMentions,
	MAIN_CONVERSATION,
	type MentionTypeName,
	type ThingId,
	type ThingKind,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import {
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { type EntryRecord, Expansion, fauxAssistantMessage } from "@earendil-works/p4/v1/worker";
import { CardKind, PinKind } from "../../../test/plugins/mention-kind/contract.ts";
import { eventually, within } from "../../../test/until.ts";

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
	await h.host.root(async (ctx) => {
		const expansion = await ctx.get(Expansion, {});
		await harness.submit(
			undefined,
			{
				text: things.map(() => said).join(" "),
				requestId: crypto.randomUUID(),
				author,
				mentions: (deadline, c) => expansion.expand({ conversation: MAIN_CONVERSATION, mentions, deadline }, c),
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

it("a kind mentionable alone is held for its mentions; its agents taken out, the mention is unavailable with no id", async () => {
	const me = await owner(t, context);
	const { person } = me;
	const card = await make(CardKind, "Card");
	await h.held(card, (held) => held.granted.has("read"), within("the card held for its mention", context));
	const author = { kind: "person", person, name: "Ann" } as const;
	const read = await sendMention(CardKind, [card], author);
	assert.equal(inputMentions(read)[0]?.outcome, "expanded");
	assert.ok(JSON.stringify(read.model).includes(card), "a held card's id reaches the model");
	assert.ok(JSON.stringify(read.model).includes("title: A card"), "its kind's content");
	// The agents taken out of the card on the server: the holding drops the card, and the mention carries nothing of it.
	await t.host.root(
		async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: h.workspace }), "share")!;
			// A None row on the card for the session's agents takes them out of it (things-decisions 228).
			await share.setRole({ thing: card, party: { kind: "agent", session: h.session }, role: "none" }, ctx);
		},
		context,
		{ principal: me },
	);
	const harness = await h.harness(context);
	await eventually(
		() => harness.session?.things(CardKind).length ?? 0,
		(n) => n === 0,
	);
	const withdrawn = await sendMention(CardKind, [card], author);
	assert.equal(inputMentions(withdrawn)[0]?.outcome, "unavailable");
	assert.ok(!JSON.stringify(withdrawn.model).includes(card), "no id once withdrawn");
	assert.ok(!JSON.stringify(withdrawn.model).includes("A card"), "no content once withdrawn");
});

it("a held thing of a kind without its own expansion gives its id and kind; a thing not held is unavailable", async () => {
	const { person } = await owner(t, context);
	const pin = await make(PinKind, "Pin");
	await h.held(pin, (held) => held.granted.has("read"), within("the pin held for its mention", context));
	const gone = ids.thing("t-never-held");
	const input = await sendMention(PinKind, [pin, gone], { kind: "person", person, name: "Ann" }, "Pin");
	assert.ok(!JSON.stringify(input.model).includes(gone), "the unheld thing's id stays out");
	const text = (input.model![0]!.content as readonly { text?: string }[]).map((block) => block.text);
	assert.deepEqual(text.slice(2), [
		`<mention n="1" type="${PinKind.name}" kind="${PinKind.name}" thing="${pin}" label="Pin">`,
		`A thing of kind ${PinKind.name}, id ${pin}: tools of its kind take the id.`,
		"</mention>",
		`<mention n="2" type="${PinKind.name}" label="Pin" available="false"/>`,
	]);
});
