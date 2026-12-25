// The coding tools' harness part (target §6), as the worker facet contributes it to `pi.harness.parts`, given
// the coding tools an agent holds (real references, held as the session's worker on a server with the things plugin,
// `kindServer`): nothing held gives nothing; the nearest held gives exactly Durable's tools it doesn't switch off, each
// `direct`, with Durable's fields unchanged and no `scope`, read and bash within the thing's output limits; a nearer one (Override here) replaces Pi's whole, and a
// tool built from Pi's before refuses its call; a switch flipped calls the part again (its `again`), `manage`'s too
// (withholding the kind's own tools while off, Durable's kept), and a rename doesn't; a call emitted before the refresh is refused, as is one on a reference denied or ended since; a call on a
// reference loading again waits until it settles and runs only if it is live and granted then. Agents: a session's own
// (Editor of it) read and use the tools but don't switch them; a setup agent (Admin above) switches them; a quiet
// session holds none of Pi's until it shows them again.

import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ids, refused, toolNames, within } from "@earendil-works/pi-roam/v1/testing";
import { createCodingTools, NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import {
	type HarnessPart,
	type HarnessTool,
	type HeldThing,
	ThingHarnessParts,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type CodingToolsId, CodingToolsKind } from "../contract.ts";
import { seeded, stored, switchOff, type ToolsWorld, toolsWorld } from "./tools-world.ts";

/** Session s1, its agents Editors of a place of their own. */
const S1 = ids.session("s1");

/** Session s1's agent as a party. */
const AGENT_PARTY = { kind: "agent", session: S1 } as const;

/** The four tools, sorted: what the part gives with nothing switched off. */
const ALL = ["bash", "edit", "read", "write"];

let n: ToolsWorld;
let s1: WorkspaceId;
let folder: string;

beforeEach(async () => {
	n = await toolsWorld();
	s1 = await n.workspace(S1);
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-tools-")));
});

afterEach(async () => {
	await n.close();
	await rm(folder, { recursive: true, force: true });
});

/** Runs `fn` with s1's agent holding coding tools `things` there: the part given for them, and the held things. */
const giving = <T>(
	things: readonly CodingToolsId[],
	fn: (part: HarnessPart, ctx: Ctx<PiRoamPrincipal>, held: readonly HeldThing<typeof CodingToolsKind>[]) => Promise<T>,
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

describe("the coding tools' harness part", () => {
	it("is the worker facet's one part, for the coding tools, and gives nothing, the kind's own tools neither, while none is held", async () => {
		const contributed = (await n.worker(S1)).contributions(ThingHarnessParts);
		assert.deepEqual(
			contributed.flatMap(({ value }) => value.map(({ kind }) => kind)),
			[CodingToolsKind.name],
		);
		await giving([], async (part) => assert.deepEqual(part, { kindTools: "withheld" }, "nothing held gives nothing"));
	});

	it("gives Durable's four tools with nothing switched off, each direct, with Durable's fields unchanged", async () => {
		const tools = await seeded(n);
		const durable = createCodingTools().tools ?? [];
		await giving([tools], async (part) => {
			assert.deepEqual(toolNames(part), ALL);
			assert.equal(part.description, undefined);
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

	it("makes read and bash with the thing's output limits, and makes them anew when the limits change", async () => {
		const tools = await seeded(n);
		await writeFile(join(folder, "long.txt"), Array.from({ length: 300 }, (_, i) => `line ${i + 1}`).join("\n"));
		const kim = await n.person("Kim");
		await n.holding(kim, n.pi, tools, (ref, ctx) => withTicks(ref, "edit")!.configure({ maxLines: 100 }, ctx));
		await giving([tools], async (part, ctx, [held]) => {
			await until(withTicks(held!.ref, "use")!.maxLines, (lines) => lines === 100, within("the limit", ctx));
			assert.match(toolOf(part, "read").description, /truncated to 100 lines/);
			assert.match(toolOf(part, "bash").description, /last 100 lines/);
			const read = await run(part, "read", { path: "long.txt" });
			assert.ok(read.includes("line 100") && !read.includes("line 101\n"), read.slice(-200));
		});
	});

	it("leaves out the tools switched off", async () => {
		const tools = await seeded(n);
		await switchOff(n, tools, ["bash", "edit"]);
		await giving([tools], async (part) =>
			assert.deepEqual(toolNames(part), ["read", "write"], "without the tools switched off"),
		);
	});

	it("is called again when a switch flips: the part given again lacks bash, and a call emitted before is refused", async () => {
		const tools = await seeded(n);
		await giving([tools], async (part, ctx, [held]) => {
			const again = watching(part);
			try {
				await switchOff(n, tools, ["bash"]);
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

	it("withholds the kind's own tools while `manage` is off, Durable's kept, and is called again when it flips", async () => {
		const tools = await seeded(n);
		await giving([tools], async (part) => {
			assert.equal(part.kindTools, undefined, "the kind's own tools given while manage is on");
			const again = watching(part);
			try {
				await switchOff(n, tools, ["manage"]);
				await again.refreshed;
			} finally {
				again.stop();
			}
		});
		await giving([tools], async (part) =>
			assert.deepEqual([toolNames(part), part.kindTools], [ALL, "withheld"], "withheld, Durable's tools kept"),
		);
	});

	it("is not called again by a change that isn't a switch: a rename", async () => {
		const tools = await seeded(n);
		await giving([tools], async (part, ctx, [held]) => {
			const again = watching(part);
			try {
				await n.things.rename({ thing: tools, name: "Renamed" }, context);
				// The rename reached the worker's reference: a switch's frame would have come with it or before.
				await until(held!.ref.name, (name) => name === "Renamed", within("the rename", ctx));
				assert.equal(again.count(), 0, "a rename gave the part again");
				await switchOff(n, tools, ["bash"]);
				await again.refreshed;
			} finally {
				again.stop();
			}
		});
	});

	it("gives the nearest alone: a session's own (Override here) replaces Pi's whole", async () => {
		const pi = await seeded(n);
		await switchOff(n, pi, ["write"]);
		const own = await n.thingIn(s1, "Own", { disabled: ["bash"] });
		await giving([pi, own], async (part) =>
			assert.deepEqual(toolNames(part), ["edit", "read", "write"], "the session's own switches alone"),
		);
	});

	// Astra, review round 1: a nearer thing made while Pi's reference stays live (held further up, still granting Use).
	it("refuses a call from Pi's tools once a nearer coding tools thing applies, its reference still live", async () => {
		const pi = await seeded(n);
		await giving([pi], async (before, _ctx, [old]) => {
			const own = await n.thingIn(s1, "Own", { disabled: ["read"] });
			await giving([pi, own], async (now) => {
				assert.deepEqual(toolNames(now), ["bash", "edit", "write"]);
				assert.equal(old!.ref.state.value.kind, "live");
				assert.deepEqual(withTicks(old!.ref, "use")!.disabled.value, []);
				await assert.rejects(
					run(before, "write", { path: "a.txt", content: "x" }),
					/no longer in effect/,
					"Pi's tools refused once a nearer one applies",
				);
				await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
				await run(now, "write", { path: "a.txt", content: "x" });
			});
		});
	});

	it("gives a quiet session none of Pi's coding tools, and them again once it shows them", async () => {
		const pi = await seeded(n);
		await n.things.setDefaults({ workspace: s1, showsThings: false }, context);
		await refused(giving([pi], async () => {}));
		await n.things.setSwitch({ workspace: s1, item: { kind: "thing", thing: pi }, shown: true }, context);
		await giving([pi], async (part) => assert.deepEqual(toolNames(part), ALL));
	});

	it("gives every tool to the session's agents present, none past their None row on it", async () => {
		const tools = await seeded(n);
		await giving([tools], async (part) => assert.deepEqual(toolNames(part), ALL));
		const other = await n.thingIn(s1, "Other", { disabled: [] });
		await n.role(s1, other, AGENT_PARTY, "none");
		await refused(giving([other], async () => {}));
	});

	it("lets a session's own agents read and use the tools but not switch them; a setup agent with Admin switches", async () => {
		const own = await n.thingIn(s1, "Own", { disabled: [] });
		const worker: PiRoamPrincipal = { kind: "worker", session: S1 };
		assert.deepEqual(await n.granted(worker, s1, own), ["disabled", "maxBytes", "maxLines", "read", "use"]);
		// A setup agent: session s2's agents with Admin at Pi.
		const S2 = ids.session("s2");
		await n.workspace(S2);
		await n.role(n.pi, n.pi, { kind: "agent", session: S2 }, "admin");
		const setup: PiRoamPrincipal = { kind: "worker", session: S2 };
		const tools = await seeded(n);
		await n.holding(setup, n.pi, tools, (ref, ctx) =>
			withTicks(ref, "edit")!.switchTool({ tool: "bash", on: false }, ctx),
		);
		assert.deepEqual(await stored(n, tools), ["bash"]);
	});

	it("refuses every call once the agent is no longer let in on the thing, whose last grant it keeps", async () => {
		const tools = await seeded(n);
		await giving([tools], async (part, ctx, [held]) => {
			// Hidden in the session by a quiet place: the grant the denied reference keeps (its last state) still has Use.
			await n.things.setDefaults({ workspace: s1, showsThings: false }, context);
			await until(held!.ref.state, (state) => state.kind === "failed", within("the agent denied", ctx));
			assert.ok(held!.ref.granted.has("use"));
			await assert.rejects(run(part, "write", { path: "a.txt", content: "x" }), /write is no longer given here/);
			await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
		});
	});

	it("waits out a reload of a denied thing (loading) and refuses the call: its last grant never runs a tool", async () => {
		const tools = await seeded(n);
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
		const tools = await seeded(n);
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
			const tools = await seeded(n);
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
		const tools = await seeded(n);
		// `giving` releases its references when `fn` returns: the part's tools outlive them, as a call the model emitted
		// before the holding let the thing go does. Astra's reproduction, review round 1.
		const part = await giving([tools], async (given) => given);
		await assert.rejects(run(part, "write", { path: "a.txt", content: "x" }), /write is no longer given here/);
		await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
	});
});
