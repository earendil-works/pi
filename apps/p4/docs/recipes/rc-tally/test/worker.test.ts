// The tally kind's harness part, given real references held as the session's agent: tally__list always, tally__add only
// with Count, refused when Count is taken back after the offer.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { HookApi, SignalState, ToolHookCall, ToolHooks } from "@earendil-works/pi-durable";
import {
	type KindServer,
	kindServer,
	refused,
	runTool,
	toolNames,
} from "../../../../plugins/things/test/kind-server.ts";
import { within } from "../../../../test/until.ts";
import { TallyKind } from "../contract.ts";
import { tallyPlugin } from "../plugin.ts";
import tallyServer from "../server.ts";
import { BigCount } from "../worker.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const S1 = ids.session("s1");
const AGENT = { kind: "agent", session: S1 } as const;

let k: KindServer<typeof TallyKind>;
let s1: WorkspaceId;
beforeEach(async () => {
	k = await kindServer({ name: tallyPlugin.name, root: ROOT, server: tallyServer }, TallyKind, context);
	s1 = await k.workspace(S1);
});
afterEach(() => k.close());

describe("the tally part", () => {
	it("offers nothing with nothing held", async () => {
		await k.giving({ session: S1, workspace: s1 }, [], async (part) => assert.deepEqual(toolNames(part), []));
	});

	it("lists and counts with Count", async () => {
		const tally = await k.thingIn(s1, "Laps");
		await k.giving({ session: S1, workspace: s1 }, [tally], async (part) => {
			assert.deepEqual(toolNames(part), ["tally__add", "tally__list"]);
			assert.deepEqual(JSON.parse(await runTool(part, "tally__add", { tally, by: 2 }, context)), { count: 2 });
		});
	});

	it("refuses tally__add once Count is taken back after the offer", async () => {
		const tally = await k.thingIn(s1, "Laps");
		// Read given on its own: the agents' default is Count alone, so taking it back would leave the agent nothing here
		// (the reference denied), not a reader whose call is refused.
		await k.tick(s1, tally, AGENT, "read", true);
		await k.giving({ session: S1, workspace: s1 }, [tally], async (part, ctx, [held]) => {
			await k.tick(s1, tally, AGENT, "write", false);
			// The part still offers tally__add; wait until the held reference lost Count, then call it.
			await until(held!.ref.state, () => held!.ref.add === undefined, within("Count taken back", ctx));
			await refused(runTool(part, "tally__add", { tally, by: 1 }, context));
		});
	});

	it("gives the big-count gate while a tally is held: it parks a big count until a person answers", async () => {
		const tally = await k.thingIn(s1, "Laps");
		await k.giving({ session: S1, workspace: s1 }, [tally], async (part) => {
			const { beforeTool } = part.hooks![0]!.handlers as Pick<ToolHooks, "beforeTool">;
			const call = (by: number): ToolHookCall => ({
				type: "toolCall",
				id: "c1",
				name: "tally__add",
				arguments: { tally, by },
			});
			// The hook reads only the answer under its key.
			const answered = (state: SignalState<{ allow: boolean }> | undefined) =>
				({ readSignal: async () => state }) as unknown as HookApi;
			assert.equal(await beforeTool(call(2), answered(undefined), context), undefined);
			assert.deepEqual(await beforeTool(call(500), answered(undefined), context), {
				sleep: { signals: [BigCount.key(`${tally}:500`)] },
			});
			const yes = { kind: "value", value: { allow: true } } as SignalState<{ allow: boolean }>;
			const no = { kind: "value", value: { allow: false } } as SignalState<{ allow: boolean }>;
			assert.equal(await beforeTool(call(500), answered(yes), context), undefined);
			assert.deepEqual(await beforeTool(call(500), answered(no), context), {
				block: "tally: the count was not approved",
			});
		});
	});
});
