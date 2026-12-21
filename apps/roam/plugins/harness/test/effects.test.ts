// What a part's effect gets (`effects.ts`, target §6): Durable's commit and reads, a submission's status and `abort`
// without its wait, a conversation's agent; its commits and reads enable no scheduling.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	createModels,
	createRegistry,
	ROOT_CONVERSATION_ID,
	type SubmissionId,
} from "@earendil-works/pi-roam/v1/worker";
import { effectsOf } from "../effects.ts";

let durable: Harness | undefined;

afterEach(async () => {
	await durable?.close(context);
	durable = undefined;
});

describe("an effect's harness", () => {
	it("commits, reads and finds an agent without enabling scheduling", async () => {
		durable = await Harness.open(
			new MemoryStorage(),
			{ models: createModels(), registry: createRegistry() },
			context,
		);
		await durable.root(context);
		const h = effectsOf(durable);
		assert.equal(await h.commit(async () => 7, context), 7);
		assert.equal((await h.agent(ROOT_CONVERSATION_ID, context))?.model, undefined);
		assert.equal(await h.submission(99 as SubmissionId, context), undefined);
		assert.equal((await h.inspect(context)).scheduling, "paused");
	});

	it("finds a submission with its status and abort, never its wait", async () => {
		durable = await Harness.open(
			new MemoryStorage(),
			{ models: createModels(), registry: createRegistry() },
			context,
		);
		const root = await durable.root(context);
		const { id } = await root.submit({ type: "input", content: "hi" }, context);
		const h = effectsOf(durable);
		// @ts-expect-error: nothing that enables scheduling (a submit, a wait) is an effect's.
		assert.equal(h.submit, undefined);
		const found = await h.submission(id, context);
		// @ts-expect-error: a submission found by an effect has no wait.
		assert.equal(found?.wait, undefined);
		assert.deepEqual(Object.keys(found ?? {}).sort(), ["abort", "id", "status"]);
		assert.equal((await found?.status(context))?.id, id);
	});
});
