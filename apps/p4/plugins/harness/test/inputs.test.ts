// A session's inputs from server code (`inputs.ts`, `SessionInputs`; target §6): the server's input is placed through
// the harness's one way to start work, its author's sender block first and its text after it, as its own entry kind
// with the author beside the plugin's data, which readers take apart again; only the server is admitted; an input
// placed as its own entry takes no mentions and none of the kinds the transcript draws itself.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type P4Principal } from "@earendil-works/p4/v1";
import { ids, refused } from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/p4/v1/worker";
import type { EntryRecord } from "@earendil-works/pi-durable";
import { eventually } from "../../../test/until.ts";
import { drawnData, INPUT_ENTRY, type InputAuthor, inputAuthor, SessionInputs } from "../contract.ts";
import type { OpenHarness } from "../contract.worker.ts";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	SENDER,
	SETTINGS,
} from "./world.ts";

let world: HarnessWorld | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
});

/** A world whose session's agent has a model. */
const modelWorld = () =>
	harnessWorld(context, { holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }), settings: SETTINGS });

/** The main conversation's entries of kind `kind`, oldest first. */
async function entriesOf(harness: OpenHarness, kind: string): Promise<readonly EntryRecord[]> {
	const root = await harness.durable.root(context);
	return (await root.entries({ order: "ascending" }, 100, undefined, context)).items.filter((e) => e.kind === kind);
}

/** A CI plugin's webhook speaking for no person. */
const CI: InputAuthor = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" };

describe("an input from server code", () => {
	it("is placed through the harness: the author's sender block, then the text, as its own entry with the author beside its data", async () => {
		world = await modelWorld();
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("seen")]);
		const session = world.session;
		// On the worker's host as the server would reach it (the route between them is the base's).
		await world.host.root(
			async (ctx) =>
				(await ctx.get(SessionInputs, { session })).submit(
					{
						text: "CI passed: https://ci.example/1",
						author: CI,
						entry: { kind: "acme.ci.run", data: { status: "passed" } },
						requestId: "run-1",
					},
					ctx,
				),
			context,
			{ principal: { kind: "server" } },
		);
		const [entry] = await eventually(
			() => entriesOf(harness, "acme.ci.run"),
			(found) => found.length === 1,
		);
		assert.deepEqual(entry?.data, { author: CI, drawn: { status: "passed" } }, "the author beside the plugin's data");
		assert.deepEqual(
			(entry?.model?.[0] as { content?: unknown } | undefined)?.content,
			[
				{ type: "text", text: '<sender kind="plugin" plugin="acme.ci" name="CI"/>' },
				{ type: "text", text: "CI passed: https://ci.example/1" },
			],
			"the model reads the plugin's sender block, then the text",
		);
		assert.deepEqual([inputAuthor(entry), drawnData(entry)], [CI, { status: "passed" }], "readers take it apart");
		// An answer follows: the input started a run, as a person's message does.
		await eventually(
			() => entriesOf(harness, "pi.assistant"),
			(answers) => answers.length === 1,
		);
	});

	it("admits the server only: a person or the session's worker is refused", async () => {
		world = await modelWorld();
		const session = world.session;
		const submit = (principal: P4Principal) =>
			world!.host.root(
				async (ctx) =>
					(await ctx.get(SessionInputs, { session })).submit({ text: "hi", author: SENDER, requestId: "r" }, ctx),
				context,
				{ principal },
			);
		await refused(submit({ kind: "person", person: SENDER.person, name: SENDER.name }));
		await refused(submit({ kind: "worker", session }));
	});
});

describe("an input placed as its own entry", () => {
	it("takes no mentions, and none of the kinds the transcript draws itself", async () => {
		world = await modelWorld();
		const harness = await world.harness(context);
		const entry = (kind: string) => ({ kind, data: {} });
		await refused(
			harness.submit(
				undefined,
				{
					text: "x",
					requestId: "r-mentions",
					author: SENDER,
					entry: entry("acme.ci.run"),
					mentions: async () => ({ text: "x", mentions: [] }),
				},
				context,
			),
			"invalid",
		);
		for (const kind of [INPUT_ENTRY, "pi.user", "pi.assistant", "pi.tool-result", "pi.system"]) {
			await refused(
				harness.submit(
					undefined,
					{ text: "x", requestId: `r-${kind}`, author: SENDER, entry: entry(kind) },
					context,
				),
				"invalid",
			);
		}
	});
});
