// The coding tools on the server and in their harness part (target §3, §6), given the coding tools an agent holds
// (real references, held as the session's worker on a server with the things plugin, `kindServer`). The server: the
// seeded one in Pi with every tool on, a made one's switches from its input, `setDisabled` storing them deduplicated
// and sorted for an Editor (a Viewer may only read them), the row gone with its thing. The part, contributed to
// `p4.things.harness-parts`: nothing held gives nothing; the nearest held gives exactly Durable's tools it doesn't
// switch off, each `direct`, with Durable's fields unchanged and no `scope`; a nearer one (Override here) replaces
// Pi's whole; a switch flipped calls the part again (its `again`) and a rename doesn't; a call emitted before the
// refresh is refused, as is one on a reference denied or ended since; a call on a reference loading again waits until
// it settles and runs only if it is live and granted then. Agents: a session's own (Editor of it) read and use the
// tools but don't switch them; a setup agent (Admin above) switches them.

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
	withTicks,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	createCodingTools,
	type HarnessPart,
	type HarnessTool,
	type HeldThing,
	NodeExecutionEnv,
} from "@earendil-works/p4/v1/worker";
import { eventually, within } from "../../../test/until.ts";
import { type KindServer, kindServer, refused, toolNames } from "../../things/test/kind-server.ts";
import { ThingHarnessParts } from "../../things/thing-harness.ts";
import { CodingToolsKind } from "../contract.ts";
import toolsServer, { CodingToolsStore } from "../server.ts";

/** The tools plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Session s1, its agents Editors of a place of their own. */
const S1 = ids.session("s1");

/** Session s1's agent as a party. */
const AGENT_PARTY = { kind: "agent", session: S1 } as const;

/** The four tools, sorted: what the part gives with nothing switched off. */
const ALL = ["bash", "edit", "read", "write"];

let n: KindServer<typeof CodingToolsKind>;
let s1: WorkspaceId;
let folder: string;

beforeEach(async () => {
	n = await kindServer({ name: "p4.tools", root: ROOT, server: toolsServer }, CodingToolsKind, context);
	s1 = await n.workspace(S1);
	folder = await realpath(await mkdtemp(join(tmpdir(), "p4-tools-")));
});

afterEach(async () => {
	await n.close();
	await rm(folder, { recursive: true, force: true });
});

/** Pi's seeded coding tools, once made. */
async function seeded(): Promise<CodingToolsId> {
	const one = await n.host.get(OneThing, { kind: CodingToolsKind.name }, context);
	return ids.thing(
		await until(one.thing, (id) => id !== "", within("the seeded coding tools", context)),
		CodingToolsKind,
	);
}

/** Coding tools `thing`'s switched-off tools as stored (`undefined`: no row). */
async function stored(thing: CodingToolsId): Promise<readonly string[] | undefined> {
	const store = await n.host.get(CodingToolsStore, {}, context);
	return (await store.disabled.ofCodingTools.page({ codingTools: thing }, 1, context)).items[0];
}

/** Switches off `disabled` on Pi's coding tools `thing`, as the owner's Editor. */
async function switchOff(thing: CodingToolsId, disabled: string[]): Promise<void> {
	const kim = await n.person("Kim");
	await n.holding(kim, n.pi, thing, (ref, ctx) => withTicks(ref, "edit")!.setDisabled(disabled, ctx));
}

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

/** Starts `part`'s `again`: a promise settling at its first refresh, and its stop. */
function watching(part: HarnessPart): {
	readonly refreshed: Promise<void>;
	readonly count: () => number;
	stop(): void;
} {
	const first = Promise.withResolvers<void>();
	let refreshes = 0;
	const stop = part.again!(() => {
		refreshes++;
		first.resolve();
	});
	return { refreshed: first.promise, count: () => refreshes, stop };
}

describe("the coding tools on the server", () => {
	it("seeds Pi's with every tool on, and a made one's switches come from its input, deduplicated and sorted", async () => {
		assert.deepEqual(await stored(await seeded()), []);
		const own = await n.thingIn(s1, "Own", { disabled: ["edit", "bash", "edit"] });
		assert.deepEqual(await stored(own), ["bash", "edit"]);
	});

	it("stores setDisabled for an Editor, deduplicated and sorted; a Viewer reads them and can't switch", async () => {
		const tools = await seeded();
		await switchOff(tools, ["write", "bash", "bash"]);
		assert.deepEqual(await stored(tools), ["bash", "write"]);
		const leo = await n.person("Leo");
		await n.role(n.pi, n.pi, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, tools, async (ref) => {
			assert.deepEqual(withTicks(ref, "read")?.disabled.value, ["bash", "write"]);
			assert.equal(withTicks(ref, "edit"), undefined);
		});
	});

	it("clears a thing's switches when it goes, and clearing again is safe", async () => {
		const own = await n.thingIn(s1, "Own", { disabled: ["bash"] });
		await n.things.remove({ workspace: s1, thing: own }, context);
		// The `deleted` hook runs after the removal's commit, as the things layer's job.
		await eventually(
			() => stored(own),
			(row) => row === undefined,
		);
		const store = await n.host.get(CodingToolsStore, {}, context);
		await store.remove({ codingTools: own }, context);
		assert.equal(await stored(own), undefined);
	});
});

describe("the coding tools' harness part", () => {
	it("is the worker facet's one part, for the coding tools, and gives nothing while none is held", async () => {
		const contributed = (await n.worker(S1)).contributions(ThingHarnessParts);
		assert.deepEqual(
			contributed.flatMap(({ value }) => value.map(({ kind }) => kind)),
			[CodingToolsKind.name],
		);
		await giving([], async (part) => assert.deepEqual(part, {}, "nothing held gives nothing"));
	});

	it("gives Durable's four tools with nothing switched off, each direct, with Durable's fields unchanged", async () => {
		const tools = await seeded();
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

	it("leaves out the tools switched off", async () => {
		const tools = await seeded();
		await switchOff(tools, ["bash", "edit"]);
		await giving([tools], async (part) => assert.deepEqual(toolNames(part), ["read", "write"]));
	});

	it("is called again when a switch flips: the part given again lacks bash, and a call emitted before is refused", async () => {
		const tools = await seeded();
		await giving([tools], async (part, ctx, [held]) => {
			const again = watching(part);
			try {
				await switchOff(tools, ["bash"]);
				await again.refreshed;
				await until(
					withTicks(held!.ref, "use")!.disabled,
					(off) => off.includes("bash"),
					within("the switch", ctx),
				);
				await assert.rejects(run(part, "bash", { command: "touch marker" }), /bash is switched off here/);
				await assert.rejects(readFile(join(folder, "marker")), { code: "ENOENT" });
			} finally {
				again.stop();
			}
		});
		await giving([tools], async (part) => assert.deepEqual(toolNames(part), ["edit", "read", "write"]));
	});

	it("is not called again by a change that isn't a switch: a rename", async () => {
		const tools = await seeded();
		await giving([tools], async (part, ctx, [held]) => {
			const again = watching(part);
			try {
				await n.things.rename({ thing: tools, name: "Renamed" }, context);
				// The rename reached the worker's reference: a switch's frame would have come with it or before.
				await until(held!.ref.name, (name) => name === "Renamed", within("the rename", ctx));
				assert.equal(again.count(), 0);
				await switchOff(tools, ["bash"]);
				await again.refreshed;
			} finally {
				again.stop();
			}
		});
	});

	it("gives the nearest alone: a session's own (Override here) replaces Pi's whole", async () => {
		const pi = await seeded();
		await switchOff(pi, ["write"]);
		const own = await n.thingIn(s1, "Own", { disabled: ["bash"] });
		await giving([pi, own], async (part) => assert.deepEqual(toolNames(part), ["edit", "read", "write"]));
	});

	it("gives every tool to the session's agents present, none past their None row on it", async () => {
		const tools = await seeded();
		await giving([tools], async (part) => assert.deepEqual(toolNames(part), ALL));
		const other = await n.thingIn(s1, "Other", { disabled: [] });
		await n.role(s1, other, AGENT_PARTY, "none");
		await refused(giving([other], async () => {}));
	});

	it("lets a session's own agents read and use the tools but not switch them; a setup agent with Admin switches", async () => {
		const own = await n.thingIn(s1, "Own", { disabled: [] });
		const worker: P4Principal = { kind: "worker", session: S1 };
		assert.deepEqual(await n.granted(worker, s1, own), ["disabled", "read", "use"]);
		// A setup agent: session s2's agents with Admin at Pi.
		const S2 = ids.session("s2");
		await n.workspace(S2);
		await n.role(n.pi, n.pi, { kind: "agent", session: S2 }, "admin");
		const setup: P4Principal = { kind: "worker", session: S2 };
		const tools = await seeded();
		await n.holding(setup, n.pi, tools, (ref, ctx) => withTicks(ref, "edit")!.setDisabled(["bash"], ctx));
		assert.deepEqual(await stored(tools), ["bash"]);
	});

	it("refuses every call once the agent is no longer let in on the thing, whose last grant it keeps", async () => {
		const tools = await seeded();
		await giving([tools], async (part, ctx, [held]) => {
			// Hidden in the session by a quiet place (an override thing is never hidden by itself): the grant the denied
			// reference keeps (its last state) still has Use.
			await n.things.setDefaults({ workspace: s1, showsThings: false }, context);
			await until(held!.ref.state, (state) => state.kind === "failed", within("the agent denied", ctx));
			assert.ok(held!.ref.granted.has("use"));
			await assert.rejects(run(part, "write", { path: "a.txt", content: "x" }), /write is no longer given here/);
			await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
		});
	});

	it("waits out a reload of a denied thing (loading) and refuses the call: its last grant never runs a tool", async () => {
		const tools = await seeded();
		await giving([tools], async (part, ctx, [held]) => {
			await n.things.setDefaults({ workspace: s1, showsThings: false }, context);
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
		const tools = await seeded();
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
			const tools = await seeded();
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
		const tools = await seeded();
		// `giving` releases its references when `fn` returns: the part's tools outlive them, as a call the model emitted
		// before the holding let the thing go does. Astra's reproduction, review round 1.
		const part = await giving([tools], async (given) => given);
		await assert.rejects(run(part, "write", { path: "a.txt", content: "x" }), /write is no longer given here/);
		await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
	});
});
