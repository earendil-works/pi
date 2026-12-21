// An answer delivered to a cold worker (target §12, "The plugin's own"; Durable's spec §2.2 on `signal()`): a worker
// started for the delivery has opened Durable before the harness applied what the agent holds. Delivered in a
// transaction (`durable.commit((tx) => tx.signal(...))`), the answer is stored and scheduling stays paused until the
// harness is ready, so the parked call runs its gate with the gate installed and runs once. Delivered with Durable's
// `signal()`, which starts scheduling at once, the call runs before its tool is installed and ends `tool_unavailable`:
// the reason an inbox delivers in a transaction.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, obj, plugin } from "@earendil-works/pi-roam/v1";
import {
	defineSignal,
	fauxAssistantMessage,
	fauxToolCall,
	hook,
	LiveDoc,
	ROOT_CONVERSATION_ID,
	type TaskId,
	ToolTask,
} from "@earendil-works/pi-roam/v1/worker";
import { bool } from "@earendil-works/pi-schema";
import { eventually } from "../../../test/until.ts";
import { defineTool } from "../harness-part.ts";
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
const Desk = testNames.thing("desk", { version: 1, ticks: {}, input: obj({}) });
const Decision = defineSignal({ name: "test.decision", version: 1, schema: bool() });

const worlds: HarnessWorld[] = [];
afterEach(async () => {
	for (const world of worlds.splice(0)) await world.close(context);
});

/** A worker holding the desk kind, whose `desk` tool a gate parks until `Decision` under `rq` is true. */
function deskFacet(runs: string[]) {
	return partFacet("test.desk", Desk, () => ({
		tools: [
			defineTool({
				name: "desk",
				direct: true,
				description: "The desk.",
				parameters: obj({}),
				execute: async () => {
					runs.push("desk");
					return { output: [{ type: "text", text: "DESK OK" }] };
				},
			}),
		],
		hooks: [
			hook(ToolTask, {
				beforeTool: async (call, api, ctx) => {
					if (call.name !== "desk") return undefined;
					return (await api.readSignal(Decision, "rq", ctx)) === undefined
						? { sleep: { signals: [Decision.key("rq")] } }
						: undefined;
				},
			}),
		],
	}));
}

describe("an answer delivered to a cold worker", () => {
	for (const how of ["transaction", "signal"] as const) {
		it(`${how}: ${how === "transaction" ? "waits for the harness, then runs the call once" : "runs the call before its tool is installed"}`, async () => {
			const runs: string[] = [];
			const facet = deskFacet(runs);
			const held = holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Desk.name]: [PROVIDER] });
			const first = await harnessWorld(context, { facets: [facet], settings: SETTINGS, holding: held });
			worlds.push(first);
			const harness = await first.harness(context);
			FAUX.setResponses([
				fauxAssistantMessage([fauxToolCall("desk", {})], { stopReason: "toolUse" }),
				fauxAssistantMessage("finished"),
			]);
			await harness.submit(undefined, { author: SENDER, text: "hello", requestId: "first" }, context);
			const slot = await eventually(
				async () => (await harness.durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, context))?.tools?.[0],
				(found) => found?.status === "sleeping",
			);
			const task = slot!.taskId as TaskId;
			await first.stop(context);

			// The next worker: Durable open, nothing held or applied yet.
			const next = await harnessWorld(context, { facets: [facet], at: first.path });
			worlds.push(next);
			const durable = (await next.harness(context)).durable;
			assert.equal((await durable.inspect(context)).scheduling, "paused");
			if (how === "transaction") {
				assert.equal(await durable.commit((tx) => tx.signal(task, Decision, "rq", true), context), "delivered");
				assert.equal((await durable.inspect(context)).scheduling, "paused");
				assert.equal((await durable.getTask(task, context))?.state.status, "sleeping");
			} else {
				assert.equal(await durable.signal(task, Decision, "rq", true, context), "delivered");
				assert.equal((await durable.inspect(context)).scheduling, "running");
				await eventually(
					() => durable.getTask(task, context),
					(record) => record?.state.status === "terminal",
				);
			}
			next.hold(held);
			next.settle(SETTINGS);
			await eventually(
				() => durable.getTask(task, context),
				(record) => record?.state.status === "terminal",
			);
			const root = (await durable.root(context))!;
			const results = (await root.entries({ order: "ascending" }, 30, undefined, context)).items
				.filter(({ kind }) => kind === "pi.tool-result")
				.map(({ model }) => JSON.stringify(model));
			assert.equal(runs.length, how === "transaction" ? 1 : 0);
			assert.match(results.join(""), how === "transaction" ? /DESK OK/ : /not available/);
		});
	}
});
