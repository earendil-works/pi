// Code mode as the nearest code mode thing gives it (`codemode-choice.ts`, `settings.ts` `selection`): Pi's seeded
// one, on, gives the `codemode` tool and its section; one switched off leaves both out of the next request, and the
// tools behind it with them; on again, they come back; a script's default output budget is the thing's
// `maxOutputTokens`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DEFAULT_MAX_OUTPUT_TOKENS } from "@earendil-works/pi-roam/v1/harness";
import { fauxAssistantMessage, fauxText, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { codemodeIn } from "../codemode-choice.ts";
import type { OpenHarness } from "../contract.worker.ts";
import type { HeldThing } from "../harness-part.ts";
import {
	CODEMODE_OFF_HELD,
	codemodeHeld,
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

/** The tools offered to the main conversation's model now, sorted. */
async function offered(harness: OpenHarness): Promise<string[]> {
	const agent = await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.agent(context);
	return agent.tools.map(({ name }) => name).sort();
}

/** One turn answered `ok`: the next request is made with the selection as it is now. */
async function turn(harness: OpenHarness, requestId: string): Promise<void> {
	FAUX.setResponses([fauxAssistantMessage([fauxText("ok")])]);
	const id = await harness.submit(undefined, { text: "go", requestId, author: SENDER }, context);
	assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
}

/** A holding with the model provider and `codemode` as the nearest code mode things. */
const holding = (codemode: readonly HeldThing[]) =>
	holdingOf({ [ModelProviderKind.name]: [PROVIDER], "pi.harness.codemode": codemode });

describe("code mode's switch", () => {
	it("leaves code mode out while the nearest code mode thing is off, and brings it back once on", async () => {
		world = await harnessWorld(context, { holding: holding([codemodeHeld(true)]), settings: SETTINGS });
		const harness = await world.harness(context);
		await turn(harness, "r-on");
		assert.ok((await offered(harness)).includes("codemode"));
		world.hold(holding([codemodeHeld(true), CODEMODE_OFF_HELD]));
		await turn(harness, "r-off");
		assert.deepEqual(
			await eventually(
				() => offered(harness),
				(tools) => !tools.includes("codemode"),
			),
			(await offered(harness)).filter((name) => name !== "codemode"),
		);
		world.hold(holding([CODEMODE_OFF_HELD, codemodeHeld(true)]));
		await turn(harness, "r-again");
		assert.ok(
			(
				await eventually(
					() => offered(harness),
					(tools) => tools.includes("codemode"),
				)
			).includes("codemode"),
		);
		assert.deepEqual(world.errors, []);
	});
});

describe("code mode's choice", () => {
	it("is off with no code mode thing held, or one without Use, and on with its budget otherwise", () => {
		const none = { things: new Map() } as never;
		assert.deepEqual(codemodeIn(undefined), { kind: "off" });
		assert.deepEqual(codemodeIn(none), { kind: "off" });
		const unused = { ...codemodeHeld(true), ref: { ...codemodeHeld(true).ref, granted: new Set(["read"]) } };
		assert.deepEqual(codemodeIn({ things: new Map([["pi.harness.codemode", [unused]]]) } as never), { kind: "off" });
		assert.deepEqual(codemodeIn({ things: new Map([["pi.harness.codemode", [codemodeHeld(true)]]]) } as never), {
			kind: "on",
			maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
		});
		assert.deepEqual(
			codemodeIn({ things: new Map([["pi.harness.codemode", [codemodeHeld(true), CODEMODE_OFF_HELD]]]) } as never),
			{ kind: "off" },
			"the nearest decides",
		);
	});
});
