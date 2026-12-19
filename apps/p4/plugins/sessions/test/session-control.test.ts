// `SessionControl` on a session's worker (`session-control.ts`; target §6, "Inputs from server code"): only the server
// is admitted. `send`: the server's input is placed through the harness's one way to start work, its author's sender
// block first and its text after it, as its own entry kind with the author beside the plugin's data, which readers take
// apart again; an input placed as its own entry takes none of the kinds the transcript draws itself. `answer`: the
// newest final answers among the newest entries (one by default), oldest first, whether the conversation works, a key
// of no conversation refused. `stop`: a run stopped as a person's Stop stops it (counted), an idle conversation left
// as it is (nothing counted).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as context, defineFacet, type P4Principal } from "@earendil-works/p4/v1";
import { drawnInput, INPUT_ENTRY, type InputAuthor, inputAuthor } from "@earendil-works/p4/v1/harness";
import { ids, refused } from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, LiveDoc, ROOT_CONVERSATION_ID } from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import type { EntryRecord } from "@earendil-works/pi-durable";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	SENDER,
	SETTINGS,
} from "../../../test/harness-world.ts";
import { eventually } from "../../../test/until.ts";
import { SessionControl } from "../contract.ts";
import { serveSessionControl } from "../session-control.ts";
import { StopsDoc } from "../stop.ts";

/** The sessions plugin's worker facet as far as this file tests it: `SessionControl` alone. */
const CONTROL = { name: "pi.sessions", facet: defineFacet((host) => serveSessionControl(host)) };

/** The server, the only caller `SessionControl` admits. */
const SERVER: P4Principal = { kind: "server" };

/** A CI plugin's webhook speaking for no person. */
const CI: InputAuthor = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" };

let world: HarnessWorld;

beforeEach(async () => {
	world = await harnessWorld(context, {
		facets: [CONTROL],
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
		settings: SETTINGS,
	});
});

afterEach(() => world.close(context));

/** The session's `SessionControl`, held in `ctx`. */
const holdControl = (ctx: Ctx<P4Principal>) => ctx.get(SessionControl, { session: world.session });

/** Runs `fn` with the session's `SessionControl` held as `principal` (the server unless given). */
function controlling<T>(
	fn: (control: Awaited<ReturnType<typeof holdControl>>, ctx: Ctx<P4Principal>) => Promise<T>,
	principal: P4Principal = SERVER,
): Promise<T> {
	return world.host.root(async (ctx) => fn(await holdControl(ctx), ctx), context, { principal });
}

/** The main conversation's entries of kind `kind`, oldest first. */
async function entriesOf(harness: OpenHarness, kind: string): Promise<readonly EntryRecord[]> {
	const root = await harness.durable.root(context);
	return (await root.entries({ order: "ascending" }, 100, undefined, context)).items.filter((e) => e.kind === kind);
}

describe("SessionControl's admission", () => {
	it("admits the server only: a person or the session's worker is refused", async () => {
		const session = world.session;
		const send = (principal: P4Principal) =>
			controlling((control, ctx) => control.send({ text: "hi", author: SENDER, requestId: "r" }, ctx), principal);
		await refused(send({ kind: "person", person: SENDER.person, name: SENDER.name }));
		await refused(send({ kind: "worker", session }));
	});
});

describe("send", () => {
	it("is placed through the harness: the author's sender block, then the text, as its own entry with the author beside its data", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("seen")]);
		await controlling((control, ctx) =>
			control.send(
				{
					text: "CI passed: https://ci.example/1",
					author: CI,
					entry: { kind: "acme.ci.run", data: { status: "passed" } },
					requestId: "run-1",
				},
				ctx,
			),
		);
		const [entry] = await eventually(
			() => entriesOf(harness, "acme.ci.run"),
			(found) => found.length === 1,
		);
		assert.deepEqual(
			entry?.data,
			{ harness: "drawn", author: CI, drawn: { status: "passed" } },
			"the harness's mark, the author beside the plugin's data",
		);
		assert.deepEqual(
			(entry?.model?.[0] as { content?: unknown } | undefined)?.content,
			[
				{ type: "text", text: '<sender kind="plugin" plugin="acme.ci" name="CI"/>' },
				{ type: "text", text: "CI passed: https://ci.example/1" },
			],
			"the model reads the plugin's sender block, then the text",
		);
		assert.deepEqual(drawnInput(entry), { author: CI, data: { status: "passed" } }, "readers take it apart");
		assert.deepEqual(inputAuthor(entry), CI);
		// An answer follows: the input started a run, as a person's message does.
		await eventually(
			() => entriesOf(harness, "pi.assistant"),
			(answers) => answers.length === 1,
		);
	});

	it("as its own entry takes none of the kinds the transcript draws itself", async () => {
		const harness = await world.harness(context);
		for (const kind of [INPUT_ENTRY, "pi.user", "pi.assistant", "pi.tool-result", "pi.system"]) {
			await refused(
				harness.submit(
					undefined,
					{ text: "x", requestId: `r-${kind}`, author: SENDER, entry: { kind, data: {} } },
					context,
				),
				"invalid",
			);
		}
	});
});

describe("answer", () => {
	it("gives the newest final answer by default, the final answers among more entries oldest first, and whether it works", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("first answer"), fauxAssistantMessage("second answer")]);
		for (const [requestId, text] of [
			["a", "one"],
			["b", "two"],
		] as const) {
			await controlling((control, ctx) => control.send({ text, author: CI, requestId }, ctx));
			await harness.durable.waitForIdle(context);
		}
		await controlling(async (control, ctx) => {
			const newest = await control.answer({}, ctx);
			assert.deepEqual(
				newest.answers.map(({ text }) => text),
				["second answer"],
				"one entry by default: the newest, an answer",
			);
			assert.equal(newest.state, "idle");
			// Two inputs and two answers.
			const all = await control.answer({ entries: 4 }, ctx);
			assert.deepEqual(
				all.answers.map(({ text }) => text),
				["first answer", "second answer"],
				"the final answers among them, oldest first; the inputs are none",
			);
		});
	});

	it("says working, with no answer, while a run waits for its model", async () => {
		const harness = await world.harness(context);
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await gate.promise;
				return fauxAssistantMessage("late");
			},
		]);
		await controlling(async (control, ctx) => {
			await control.send({ text: "go", author: CI, requestId: "w" }, ctx);
			await running(harness);
			const now = await control.answer({}, ctx);
			assert.equal(now.state, "working");
			assert.deepEqual(now.answers, [], "the newest entry is the input, no answer");
		});
		gate.resolve();
		await harness.durable.waitForIdle(context);
	});

	it("refuses a key of no conversation", async () => {
		await world.harness(context);
		await controlling((control, ctx) =>
			refused(control.answer({ conversation: ids.conversation("99") }, ctx), "invalid"),
		);
	});
});

describe("stop", () => {
	it("stops a run as a person's Stop does (counted), and leaves an idle conversation as it is", async () => {
		const harness = await world.harness(context);
		await controlling(async (control, ctx) => {
			assert.deepEqual(await control.stop({}, ctx), { stopped: false }, "nothing runs");
			assert.equal(await stops(harness), 0, "no Stop counted for nothing");
		});
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await gate.promise;
				return fauxAssistantMessage("late");
			},
		]);
		await controlling(async (control, ctx) => {
			await control.send({ text: "go", author: CI, requestId: "s" }, ctx);
			await running(harness);
			const stopping = control.stop({}, ctx);
			// The run waits for the model, which hears no abort here: it answers, and the stop completes.
			gate.resolve();
			assert.deepEqual(await stopping, { stopped: true });
		});
		assert.equal(await stops(harness), 1, "counted as a person's Stop is");
		const live = await harness.durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, context);
		assert.equal(live?.runFailure?.reason, "aborted", "stopped, never a failure");
	});
});

/** Waits until the main conversation has a run under way. */
async function running(harness: OpenHarness): Promise<void> {
	await eventually(
		() => harness.durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, context),
		(live) => live?.run !== undefined,
	);
}

/** How many times p4 stopped the main conversation (`StopsDoc`). */
async function stops(harness: OpenHarness): Promise<number> {
	return (await harness.durable.snapshot(StopsDoc, ROOT_CONVERSATION_ID, context))?.count ?? 0;
}
