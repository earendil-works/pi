// Instructions in the real harness (`harnessWorld`: a worker's host with the things and harness plugins' worker
// facets, a fixture holding, a faux model): Coding's and a project's instructions reach the model's request in one
// section of the system prompt, after the harness's senders section, Coding's before the project's; a text changed
// between two requests sends that section again at the second; a thing the holding no longer lists is gone from the
// next request. The held things are the fixture's, their references stand-ins with a live state, Read, a name and a
// text the test sets; their depths count from the session, as the holding's do (Coding 2, the project 1).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	fauxAssistantMessage,
	type HeldThing,
	type OpenHarness,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/p4/v1/worker";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	SENDER,
	SETTINGS,
} from "../../harness/test/world.ts";
import { InstructionsKind } from "../contract.ts";
import promptWorker from "../worker.ts";

/** A stand-in reference's text, which the test changes between requests. */
type Value = { text: { value: string } };

/** Instructions thing `thing` as the holding gives it, held with Read; its stand-in reference reads `value`. */
const held = (thing: string, depth: number, value: Value) =>
	({
		thing,
		workspace: "w1",
		depth,
		kind: InstructionsKind.name,
		implements: "",
		ref: { ...value, name: { value: thing }, state: { value: { kind: "live" } }, granted: new Set(["read"]) },
		granted: new Set(["read"]),
	}) as unknown as HeldThing;

let world: HarnessWorld | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
});

/** Submits `text` and waits for the faux model's answer. */
async function ask(harness: OpenHarness, text: string): Promise<void> {
	FAUX.setResponses([fauxAssistantMessage("ok")]);
	const id = await harness.submit(undefined, { text, requestId: `r-${text}`, author: SENDER }, context);
	assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
}

/** The sections of each system message of the main conversation, in order: the model's prompt, request by request. */
async function systemSections(harness: OpenHarness): Promise<Record<string, string | null>[]> {
	const { messages } = await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.context(context);
	return messages.flatMap((message) => (message.role === "system" ? [message.sections ?? {}] : []));
}

describe("instructions in the harness", () => {
	it("reach the request after the senders section, Coding's before the project's", async () => {
		const coding: Value = { text: { value: "Run the tests first." } };
		const project: Value = { text: { value: "Use pnpm." } };
		world = await harnessWorld(context, {
			settings: SETTINGS,
			facets: [{ name: "p4.prompt", facet: promptWorker }],
		});
		world.hold(
			holdingOf({
				[ModelProviderKind.name]: [PROVIDER],
				[InstructionsKind.name]: [held("coding-rules", 2, coding), held("project-rules", 1, project)],
			}),
		);
		const harness = await world.harness(context);
		await ask(harness, "one");
		const [first] = await systemSections(harness);
		const keys = Object.keys(first ?? {});
		assert.deepEqual(
			keys.filter((key) => key === "senders" || key === "workspace_instructions"),
			["senders", "workspace_instructions"],
		);
		assert.match(
			first!.workspace_instructions ?? "",
			/<instructions id="coding-rules" name="coding-rules">\nRun the tests first\.\n<\/instructions>\n\n<instructions id="project-rules" name="project-rules">\nUse pnpm\./,
		);

		project.text.value = "Use pnpm, never npm.";
		await ask(harness, "two");
		const all = await systemSections(harness);
		assert.equal(all.length, 2, "a second system message for the changed section");
		assert.deepEqual(Object.keys(all[1]!), ["workspace_instructions"]);
		assert.match(all[1]!.workspace_instructions ?? "", /Run the tests first\.[\s\S]*Use pnpm, never npm\./);

		// The project's rules go (deleted, unlinked, Read withheld): the holding publishes without them, the part is
		// given again, and the next request has Coding's alone.
		world.hold(
			holdingOf({
				[ModelProviderKind.name]: [PROVIDER],
				[InstructionsKind.name]: [held("coding-rules", 2, coding)],
			}),
		);
		await ask(harness, "three");
		const last = (await systemSections(harness)).at(-1)!;
		assert.match(last.workspace_instructions ?? "", /Run the tests first\./);
		assert.doesNotMatch(last.workspace_instructions ?? "", /pnpm/);
		assert.deepEqual(world.errors, []);
	});
});
