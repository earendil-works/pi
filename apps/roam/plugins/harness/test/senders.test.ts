// Who sent an input, on a session's worker (`runtime.ts`'s submit, `senders.ts`; target §6): a submit places one input
// entry (`pi.harness.input`) with its author, its model the sender block and then the text; queued
// behind a run, the input keeps its entry until it is placed; the harness's `senders` section follows code mode's and
// comes before a part's section, and a next request adds no system entry; Durable's own user message (a handoff)
// carries no block, and the section claims none for it.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { EntryRecord } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT as context, obj, plugin, untilAborted } from "@earendil-works/pi-roam/v1";
import {
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type SubmissionId,
	section,
} from "@earendil-works/pi-roam/v1/worker";
import { INPUT_ENTRY } from "../contract.ts";
import type { OpenHarness } from "../contract.worker.ts";
import { defineTool } from "../harness-part.ts";
import { SENDERS_TEXT } from "../senders.ts";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	partFacet,
	SENDER,
	SETTINGS,
} from "./world.ts";

const testNames = plugin("test");

let world: HarnessWorld | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
});

/** A kind whose part gives a prompt section and one tool, `held__wait`, which waits for the test's gate. */
const Held = testNames.thing("held", { version: 1, ticks: {}, input: obj({}) });

/** Lets a running `held__wait` call end; `entered` resolves once one runs. */
let gate = Promise.withResolvers<void>();
let entered = Promise.withResolvers<void>();

const waitTool = defineTool({
	name: "held__wait",
	direct: true,
	description: "Waits.",
	parameters: obj({}),
	execute: async (_args, _api, ctx) => {
		entered.resolve();
		await Promise.race([gate.promise, untilAborted(ctx)]);
		return { output: [{ type: "text", text: "waited" }] };
	},
});

/** A world holding the model provider and a `Held` thing, whose part gives a section and `held__wait`. */
const heldWorld = () =>
	harnessWorld(context, {
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Held.name]: [PROVIDER] }),
		settings: SETTINGS,
		facets: [
			partFacet("test.held", Held, () => ({
				// A namespace, so code mode has a section to order after.
				description: "Held things.",
				prompt: [section("held", () => "A part's section.")],
				tools: [waitTool],
			})),
		],
	});

/** The settled status of submission `id`. */
async function settled(harness: OpenHarness, id: SubmissionId) {
	return (await (await harness.durable.submission(id, context))!.wait(context)).status;
}

/** The main conversation's entries, oldest first. */
async function entries(harness: OpenHarness): Promise<readonly EntryRecord[]> {
	const root = await harness.durable.root(context);
	return (await root.entries({ order: "ascending" }, 100, undefined, context)).items;
}

/** An input entry as the tests compare it: its kind, its data and its user message's content. */
const inputOf = (entry: EntryRecord) => ({
	kind: entry.kind,
	data: entry.data,
	content: (entry.model?.[0] as { content?: unknown } | undefined)?.content,
});

/** What an input by `SENDER` saying `text` is placed as. */
const placed = (text: string) => ({
	kind: INPUT_ENTRY,
	data: { author: SENDER },
	content: [
		{ type: "text", text: '<sender kind="person" person="p1" name="Ann"/>' },
		{ type: "text", text },
	],
});

describe("an input's entry", () => {
	it("is one pi.harness.input entry with its author, the model reading the sender block before the text", async () => {
		world = await heldWorld();
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-author", author: SENDER }, context);
		assert.equal(await settled(harness, id), "done");
		const inputs = (await entries(harness)).filter(({ kind }) => kind !== "pi.system" && kind !== "pi.assistant");
		assert.deepEqual(
			inputs.map(inputOf),
			[placed("hi")],
			"placed as pi.harness.input with its author, the block first",
		);
	});

	it("keeps its entry while it waits behind a run, and is placed as it", async () => {
		world = await heldWorld();
		const harness = await world.harness(context);
		gate = Promise.withResolvers<void>();
		entered = Promise.withResolvers<void>();
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("held__wait", {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("done")]),
			fauxAssistantMessage([fauxText("and done")]),
		]);
		const running = await harness.submit(undefined, { text: "run", requestId: "r-run", author: SENDER }, context);
		await entered.promise;
		const queued = await harness.submit(
			undefined,
			{ text: "and then", requestId: "r-queued", author: SENDER },
			context,
		);
		const root = await harness.durable.root(context);
		const watch = await root.watch(context);
		// Durable's view types its documents as JSON: the inbox's items are Durable's `InboxItem`s.
		const inbox = watch.value.docs["pi.inbox"] as unknown as {
			readonly items: readonly { readonly entry?: unknown; readonly content: unknown }[];
		};
		await watch.stop();
		const { content } = placed("and then");
		assert.deepEqual(
			inbox.items.map((item) => ({ entry: item.entry, content: item.content })),
			[{ entry: { kind: INPUT_ENTRY, data: { author: SENDER } }, content }],
		);
		gate.resolve();
		assert.equal(await settled(harness, running), "done");
		assert.equal(await settled(harness, queued), "done");
		const inputs = (await entries(harness)).filter(({ kind }) => kind === INPUT_ENTRY);
		assert.deepEqual(inputs.map(inputOf), [placed("run"), placed("and then")]);
	});
});

describe("the senders section", () => {
	it("follows code mode's and comes before a part's; the next request adds no system entry", async () => {
		world = await heldWorld();
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("one"), fauxAssistantMessage("two")]);
		const first = await harness.submit(undefined, { text: "one", requestId: "r-one", author: SENDER }, context);
		assert.equal(await settled(harness, first), "done");
		const second = await harness.submit(undefined, { text: "two", requestId: "r-two", author: SENDER }, context);
		assert.equal(await settled(harness, second), "done");
		const systems = (await entries(harness)).filter(({ kind }) => kind === "pi.system");
		assert.equal(systems.length, 1, "one system entry for both requests: the section's text is fixed");
		const sections = (systems[0]!.model?.[0] as { sections?: Record<string, string | null> }).sections ?? {};
		const keys = Object.keys(sections);
		assert.deepEqual(
			keys.filter((key) => ["codemode", "senders", "held"].includes(key)),
			["codemode", "senders", "held"],
			"code mode's section, then the senders section, then a part's",
		);
		assert.ok(sections.senders?.includes(SENDERS_TEXT), sections.senders ?? "no senders section");
	});

	// Astra, round 1 (must 2): the section said every user message starts with a block; Durable's handoff, summary and
	// hook continuations are user messages without one.
	it("tells the model that inputs from people and agents carry the block, and Durable's own context may not", async () => {
		world = await heldWorld();
		const harness = await world.harness(context);
		const root = await harness.durable.root(context);
		await root.reset("Carry over the chosen color: blue.", context);
		let request: { readonly messages: readonly { readonly role: string; readonly content?: unknown }[] } | undefined;
		FAUX.setResponses([
			(sent) => {
				request = sent as typeof request;
				return fauxAssistantMessage("Done.");
			},
		]);
		const id = await harness.submit(
			undefined,
			{ text: "Continue.", requestId: "r-handoff", author: SENDER },
			context,
		);
		assert.equal(await settled(harness, id), "done");
		const users = (request?.messages ?? [])
			.filter(({ role }) => role === "user")
			.map(({ content }) =>
				typeof content === "string" ? content : (content as { text?: string }[]).map((part) => part.text).join(" "),
			);
		assert.deepEqual(
			users,
			["Carry over the chosen color: blue.", '<sender kind="person" person="p1" name="Ann"/> Continue.'],
			"the handoff has no block, the input has",
		);
		assert.doesNotMatch(SENDERS_TEXT, /Every user message/, "the section claims no block for Durable's own context");
		assert.match(SENDERS_TEXT, /Internal context, such as a summary or a handoff, may have no sender/);
	});

	it("names the in-session sends (kind conversation), says a reported subagent stays idle until sent more and a subagent's final answer is its report", () => {
		assert.match(SENDERS_TEXT, /conversation: a message from another agent of this session/);
		assert.match(SENDERS_TEXT, /A subagent that reported stays idle until it is sent another message/);
		assert.match(
			SENDERS_TEXT,
			/your final answer is your report to the main agent/,
			"a subagent's result is its answer",
		);
		assert.match(
			SENDERS_TEXT,
			/`pi__subagents__tools__send` is for questions and notes while you work, never the result/,
		);
	});
});
