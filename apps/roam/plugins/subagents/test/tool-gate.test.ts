// A subagent tool's check at the call (`tool-gate.ts`, target §6), over a real reference to subagent tools held as
// session s1's worker (`kindServer`): a call runs while the thing is in effect, live, given with Use and switched on;
// one emitted before a flip off is refused, as is one from a thing no longer in effect, or on a reference the holding
// let go (each refusal naming the tool); a call on a reference loading again waits until it settles and runs once it
// is live.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	obj,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { kindServerOn } from "../../../test/things/kind-server.ts";
import { type SubagentToolsId, SubagentToolsKind } from "../contract.ts";
import { subagentTool } from "../names.ts";
import subagentsServer from "../server.ts";
import { gatedTool, type HeldSubagentTools } from "../tool-gate.ts";

/** The subagents plugin's folder. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Session s1, its agents Editors of a place of their own. */
const S1 = ids.session("s1");

/** Session s1's worker: who holds the agents' things. */
const WORKER: PiRoamPrincipal = { kind: "worker", session: S1 };

/** The subagents plugin's server facet and the things plugin's on a test host. */
type World = Awaited<ReturnType<typeof world>>;

/** Starts the subagents plugin's server facet beside the things plugin's. */
function world() {
	return kindServerOn(
		{ name: "pi.subagents", root: ROOT, server: subagentsServer },
		SubagentToolsKind,
		context,
		[],
		"recorded",
	);
}

let n: World;
let s1: WorkspaceId;
let pi: SubagentToolsId;

beforeEach(async () => {
	n = await world();
	s1 = await n.workspace(S1);
	const one = await n.host.get(OneThing, { kind: SubagentToolsKind.name }, context);
	try {
		pi = ids.thing(
			await until(one.thing, (id) => id !== "", within("the seeded subagent tools", context)),
			SubagentToolsKind,
		);
	} finally {
		one.release();
	}
});

afterEach(async () => {
	await n.close();
});

/** A code-mode tool standing in for the subagent tools' spawn: answers that it ran. */
const RAN = defineTool({
	name: subagentTool("spawn"),
	description: "stands in for spawn",
	parameters: obj({}),
	structuredOutputSchema: obj({}),
	execute: async () => answered({}),
});

/** Switches Pi's subagent tools on or off, as a new Editor of Pi. */
async function switchTo(enabled: boolean): Promise<void> {
	const kim = await n.person("Kim");
	await n.holding(kim, n.pi, pi, (ref, ctx) => withTicks(ref, "edit")!.set({ enabled }, ctx));
}

/** Runs `fn` with Pi's subagent tools held as s1's worker, as the holding hands them to the part. */
function holding<T>(fn: (held: HeldSubagentTools, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return n.holding(WORKER, s1, pi, (ref, ctx) => {
		// A kind's contract is remote, so its reference has `granted`, as the holding reads it.
		const { granted } = ref as unknown as { readonly granted: ReadonlySet<string> };
		const held: HeldSubagentTools = {
			thing: pi,
			workspace: s1,
			depth: 1,
			kind: SubagentToolsKind.name,
			implements: SubagentToolsKind.name,
			ref,
			granted,
		};
		return fn(held, ctx);
	});
}

/** Calls `tool` as Durable would. */
const call = (tool: CodeModeTool) => tool.execute({}, {} as never, context);

/** Always in effect. */
const IN_EFFECT = () => true;

describe("a subagent tool's check at the call", () => {
	it("runs a call while the thing is in effect, given with Use and switched on", async () => {
		await holding(async (held) => {
			assert.deepEqual((await call(gatedTool(RAN, held, IN_EFFECT))).structuredOutput, {});
		});
	});

	it("refuses a call emitted before a flip off", async () => {
		await holding(async (held, ctx) => {
			const tool = gatedTool(RAN, held, IN_EFFECT);
			await switchTo(false);
			await until(withTicks(held.ref, "use")!.enabled, (on) => !on, within("the switch", ctx));
			await assert.rejects(call(tool), /subagents are switched off here/);
		});
	});

	it("refuses a call from a thing no longer in effect, its reference still live", async () => {
		await holding(async (held) => {
			assert.equal(held.ref.state.value.kind, "live");
			await assert.rejects(
				call(gatedTool(RAN, held, () => false)),
				/pi__subagents__tools__spawn comes from subagent tools no longer in effect/,
			);
		});
	});

	it("refuses a call once the holding let the thing go, its reference ended", async () => {
		// `holding` releases its reference when `fn` returns: the tool outlives it, as a call the model emitted before
		// the holding let the thing go does.
		const tool = await holding(async (held) => gatedTool(RAN, held, IN_EFFECT));
		await assert.rejects(call(tool), /pi__subagents__tools__spawn is no longer given here/);
	});

	it("waits out a reload of a live thing (loading) and runs the call once it is live again", async () => {
		await holding(async (held, ctx) => {
			const loading = until(held.ref.state, (state) => state.kind === "loading", within("the reload", ctx));
			const reloaded = n.reload();
			await loading;
			assert.deepEqual((await call(gatedTool(RAN, held, IN_EFFECT))).structuredOutput, {});
			assert.equal(held.ref.state.value.kind, "live");
			await reloaded;
		});
	});
});
