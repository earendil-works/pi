// The coding tools' harness part (target §6), as the worker facet contributes it to
// `@earendil-works/p4-things.harness-parts`, given the coding tools an agent holds (real references, held as the
// session's worker on a server with the things plugin, `kindServer`): nothing held gives nothing; each tick gives
// exactly Durable's tool of its name, all four by default, each `direct`, with Durable's fields unchanged and no
// `scope`; a tick withheld drops only its tool; a tick taken back after the offer refuses the call at `execute`, and so
// does a reference denied or ended since; a call on a reference loading again waits until it settles and runs only if
// it is live and granted then.

import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type CodingToolsId,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	until,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	createCodingTools,
	type HarnessPart,
	type HarnessTool,
	type HeldThing,
	NodeExecutionEnv,
} from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { type KindServer, kindServer, toolNames } from "../../things/test/kind-server.ts";
import { ThingHarnessParts } from "../../things/thing-harness.ts";
import { CodingToolsKind } from "../contract.ts";
import toolsServer from "../server.ts";

/** The tools plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Session s1. */
const S1 = ids.session("s1");

/** Session s1's agent as a party. */
const AGENT_PARTY = { kind: "agent", session: S1 } as const;

/** The four tools, sorted: what the part gives by default. */
const ALL = ["bash", "edit", "read", "write"];

let n: KindServer<typeof CodingToolsKind>;
let s1: WorkspaceId;
let folder: string;

beforeEach(async () => {
	n = await kindServer(
		{ name: "@earendil-works/p4-tools", root: ROOT, server: toolsServer },
		CodingToolsKind,
		context,
	);
	s1 = await n.workspace(S1);
	folder = await realpath(await mkdtemp(join(tmpdir(), "p4-tools-")));
});

afterEach(async () => {
	await n.close();
	await rm(folder, { recursive: true, force: true });
});

/** Runs `fn` with s1's agent holding coding tools `things` there: the part given for them, and the held things. */
const giving = <T>(
	things: readonly CodingToolsId[],
	fn: (part: HarnessPart, ctx: Ctx<P4Principal>, held: readonly HeldThing<typeof CodingToolsKind>[]) => Promise<T>,
) => n.giving({ session: S1, workspace: s1 }, things, fn);

/** `part`'s tool `name`. */
function toolOf(part: HarnessPart, name: string): HarnessTool {
	const tool = part.tools?.find((each) => each.name === name);
	if (tool === undefined) throw new Error(`no tool ${name}`);
	return tool;
}

/** Runs `part`'s tool `name` with `args` in the test's folder, as Durable calls it; its output's text. */
async function run(part: HarnessPart, name: string, args: object) {
	// Durable's coding tools read the environment and report diagnostics; nothing else of the execution API.
	const api = { env: new NodeExecutionEnv({ cwd: folder }), diagnostic: () => {}, output: () => {} };
	const result = await toolOf(part, name).execute(args as never, api as never, context);
	return (result.output ?? []).map((piece) => (piece.type === "text" ? piece.text : "")).join("");
}

describe("the coding tools' harness part", () => {
	it("is the worker facet's one part, for the coding tools, and gives nothing while none is held", async () => {
		const contributed = (await n.worker(S1)).contributions(ThingHarnessParts);
		assert.deepEqual(
			contributed.flatMap(({ value }) => value.map(({ kind }) => kind)),
			[CodingToolsKind.name],
		);
		await giving([], async (part) => assert.deepEqual(part, {}, "nothing held gives nothing"));
	});

	it("gives Durable's four tools by default, each direct, with Durable's fields unchanged", async () => {
		const tools = await n.thingIn(n.pi);
		const durable = createCodingTools().tools ?? [];
		await giving([tools], async (part) => {
			assert.deepEqual(toolNames(part), ALL);
			assert.equal(part.namespace, undefined);
			for (const tool of part.tools ?? []) {
				const original = durable.find(({ name }) => name === tool.name)!;
				assert.equal(tool.direct, true, `${tool.name} offered directly`);
				assert.equal(tool.scope, undefined);
				assert.deepEqual(
					[tool.parameters, tool.structuredOutputSchema, tool.outputLimits, tool.replay],
					[original.parameters, original.structuredOutputSchema, original.outputLimits, original.replay],
				);
			}
		});
	});

	it("gives exactly the tool of each tick given alone", async () => {
		for (const tick of ALL) {
			const session = ids.session(`s-${tick}`);
			const where = await n.workspace(session);
			const tools = await n.thingIn(where);
			for (const other of ALL) {
				if (other !== tick) await n.tick(where, tools, { kind: "agent", session }, other, false);
			}
			await n.giving({ session, workspace: where }, [tools], async (part) =>
				assert.deepEqual(toolNames(part), [tick]),
			);
		}
	});

	it("drops only the withheld tick's tool", async () => {
		const tools = await n.thingIn(n.pi);
		await n.tick(n.pi, tools, AGENT_PARTY, "bash", false);
		await giving([tools], async (part) =>
			assert.deepEqual(toolNames(part), ["edit", "read", "write"], "the others without bash"),
		);
	});

	it("refuses a call whose tick was taken back after the offer", async () => {
		const tools = await n.thingIn(n.pi);
		await giving([tools], async (part, ctx, [held]) => {
			await n.tick(n.pi, tools, AGENT_PARTY, "write", false);
			await until(held!.ref.state, () => !held!.ref.granted.has("write"), within("Write withheld", ctx));
			await assert.rejects(run(part, "write", { path: "a.txt", content: "x" }), /write is no longer given here/);
			await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
		});
	});

	it("refuses every call once the agent is no longer let in on the thing, whose last grant it keeps", async () => {
		const tools = await n.thingIn(n.pi);
		await giving([tools], async (part, ctx, [held]) => {
			// Write is taken back last: the grant the denied reference keeps (its last state) still has it.
			for (const tick of ALL) await n.tick(n.pi, tools, AGENT_PARTY, tick, false);
			await until(held!.ref.state, (state) => state.kind === "failed", within("the agent denied", ctx));
			assert.ok(held!.ref.granted.has("write"));
			await assert.rejects(run(part, "write", { path: "a.txt", content: "x" }), /write is no longer given here/);
			await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
		});
	});

	it("waits out a reload of a denied thing (loading) and refuses the call: its last grant never runs a tool", async () => {
		const tools = await n.thingIn(n.pi);
		await giving([tools], async (part, ctx, [held]) => {
			for (const tick of ALL) await n.tick(n.pi, tools, AGENT_PARTY, tick, false);
			await until(held!.ref.state, (state) => state.kind === "failed", within("the agent denied", ctx));
			const loading = until(held!.ref.state, (state) => state.kind === "loading", within("the reload", ctx));
			const reloaded = n.reload();
			await loading;
			const writing = run(part, "write", { path: "a.txt", content: "x" });
			await assert.rejects(writing, /write is no longer given here/);
			await reloaded;
			await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
		});
	});

	it("waits out a reload of a live thing (loading) and runs the call once it is live again", async () => {
		const tools = await n.thingIn(n.pi);
		await giving([tools], async (part, ctx, [held]) => {
			const loading = until(held!.ref.state, (state) => state.kind === "loading", within("the reload", ctx));
			const reloaded = n.reload();
			await loading;
			await run(part, "write", { path: "a.txt", content: "x" });
			assert.equal(held!.ref.state.value.kind, "live");
			assert.equal(await readFile(join(folder, "a.txt"), "utf8"), "x");
			await reloaded;
		});
	});

	// Astra, round 1: a call waiting out `loading` ends with its caller's cancellation, or refused with its reference.
	for (const why of ["aborted", "ended"] as const) {
		it(`stops a call waiting on a loading reference when ${why}, running nothing`, async () => {
			const tools = await n.thingIn(n.pi);
			await giving([tools], async (part, ctx, [held]) => {
				const controller = new AbortController();
				const canceled = new Error("caller canceled");
				const loading = until(held!.ref.state, (state) => state.kind === "loading", within("the reload", ctx));
				const reloaded = n.reload();
				await loading;
				const api = { env: new NodeExecutionEnv({ cwd: folder }), diagnostic: () => {}, output: () => {} };
				const args = { path: "marker", content: "x" };
				const writing = toolOf(part, "write").execute(
					args as never,
					api as never,
					withAbortSignal(controller.signal, context),
				);
				if (why === "aborted") controller.abort(canceled);
				else held!.ref.release();
				await assert.rejects(
					writing,
					why === "aborted" ? (error: unknown) => error === canceled : /no longer given/,
				);
				await reloaded;
				await assert.rejects(readFile(join(folder, "marker")), { code: "ENOENT" });
			});
		});
	}

	it("refuses a call once the holding let the thing go, its reference ended", async () => {
		const tools = await n.thingIn(n.pi);
		// `giving` releases its references when `fn` returns: the part's tools outlive them, as a call the model emitted
		// before the holding let the thing go does. Astra's reproduction, review round 1.
		const part = await giving([tools], async (given) => given);
		await assert.rejects(run(part, "write", { path: "a.txt", content: "x" }), /write is no longer given here/);
		await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
	});
});
