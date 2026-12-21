// The tally kind's tools as its worker facet declares them (`thingTools`, the things plugin's `KindTools`): make, read
// and add in the namespace "Tallies: ...", the add tool's installed name (`ADD_TOOL`, the gate's and the transcript
// card's key), and the big-count gate with them, parking a count over 100 until a person answers. A mentioned tally
// expands to its count and goal as the session's agents; one out of their reach is unavailable, its ids given. The
// tools themselves, run by an agent: `harness.test.ts`.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { HookApi, SignalState, ToolHookCall, ToolHooks } from "@earendil-works/pi-durable";
import { agentKind, BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { KindTools, type SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { type ExpandAt, MentionExpanders } from "@earendil-works/pi-roam/v1/worker/mentions";
import { ADD_TOOL, TallyKind } from "../contract.ts";
import { tallyPlugin } from "../plugin.ts";
import tallyServer from "../server.ts";
import { BigCount } from "../worker.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const S1 = ids.session("s1");

let k: KindServer<typeof TallyKind>;
let s1: WorkspaceId;
beforeEach(async () => {
	k = await kindServer({ name: tallyPlugin.name, root: ROOT, server: tallyServer }, TallyKind, context);
	s1 = await k.workspace(S1);
});
afterEach(() => k.close());

/** The tally kind's tools as the worker facet declares them (`KindTools`). */
const declared = async () => {
	const contributed = (await k.worker(S1)).contributions(KindTools);
	const entry = contributed.flatMap(({ value }) => value).find(({ kind }) => kind === TallyKind.name);
	assert.ok(entry !== undefined, "the worker facet declares the tally kind's tools");
	return entry;
};

describe("the tally kind's tools", () => {
	it("are make, read and add, with the namespace's description", async () => {
		const entry = await declared();
		assert.equal(entry.description, "Tallies: numbers people count up, with goals.");
		assert.deepEqual(
			entry
				.tools({} as SessionObjects)
				.map(({ name }) => name)
				.sort(),
			["add", "make", "read"],
		);
		// The gate's and the page's card key: the add verb's installed name (the agent's tool inventory pins it too).
		assert.equal(ADD_TOOL, "acme__tally__tally__add");
	});

	it("come with the big-count gate: it parks a big count until a person answers", async () => {
		const tally = await k.thingIn(s1, "Laps");
		const { beforeTool } = (await declared()).hooks![0]!.handlers as Pick<ToolHooks, "beforeTool">;
		const call = (by: number): ToolHookCall => ({
			type: "toolCall",
			id: "c1",
			name: "acme__tally__tally__add",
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

describe("a mentioned tally", () => {
	it("expands to its count and goal as the session's agents; one out of their reach is unavailable", async () => {
		const laps = await k.thingIn(s1, "Laps", { start: 7 });
		const elsewhere = await k.thingIn(await k.workspace(ids.session("s2")), "Secret");
		const contributed = (await k.worker(S1)).contributions(MentionExpanders);
		const entry = contributed
			.flatMap(({ value }) => value)
			.find(({ type }) => type.name === (TallyKind.name as string));
		assert.ok(entry !== undefined, "the worker facet makes tallies mentionable");
		// As a send expands it: in a call scope of session s1's worker (a thing's expansion reads no `at`).
		const expand = (thing: ThingId) =>
			k.host.root(
				(ctx) =>
					entry.worker.expand(
						{ workspace: s1, thing },
						{} as ExpandAt,
						{ bytes: 1000, lines: 10, images: 1 },
						ctx,
					),
				context,
				{ principal: { kind: "worker", session: S1 } },
			);
		// Its ids, on every block of it, read or not.
		assert.deepEqual(entry.worker.ids({ workspace: s1, thing: elsewhere }), [
			["kind", agentKind(TallyKind.name)], // agent form: acme__tally__tally
			["thing", elsewhere],
		]);
		assert.deepEqual(await expand(laps), {
			kind: "expanded",
			attributes: [],
			content: [{ type: "text", text: "count 7, goal 0" }],
		});
		assert.deepEqual(await expand(elsewhere), { kind: "unavailable" });
	});
});
