// The environments plugin on a session's worker (target §6, §7; tutorial chapter 9), its facet built as a worker builds
// it, its part given real references held as the session's worker (on a server with the things plugin, `kindServer`):
// it registers This device and its `MachineEnvs` entry, and gives one interface-wide part for `environments.machine`.
// The part's `env` answers a Node environment in the location's folder on This device held with Work (a command runs
// there), the entry of another machine kind's for its things, and none for a machine whose published grant lacks
// Work, a machine not held (This device's old id after it was made again among them), or a kind with no entry on this
// worker; its prompt names the machine the calling conversation works on, not the first held, and says when no
// machine is available; nothing held gives nothing. `MachineEnvs` keeps the first entry of a kind by plugin name and
// reports the second.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	MachineV1,
	type P4Principal,
	type PluginFacet,
	ThisDevice,
	until,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { type TestedPlugin, testPlugin } from "@earendil-works/p4/v1/testing";
import {
	type ConversationId,
	type ExecutionEnv,
	type HarnessPart,
	type HarnessSession,
	type InterfaceHeld,
	MachineEnvs,
	type PromptSection,
} from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { BY, type KindServer, kindServer } from "../../things/test/kind-server.ts";
import { InterfaceHarnessParts, ThingHarnessParts } from "../../things/thing-harness.ts";
import thingsWorker from "../../things/worker.ts";
import environmentsServer from "../server.ts";
import { BOX_ENVS, BOXES, type BoxEnv, TestBox } from "./test-machine.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The things plugin's worker facet: it serves the harness parts' registries, which the worker facet contributes to. */
const THINGS: PluginFacet<P4Principal> = { name: "@earendil-works/p4-things", facet: thingsWorker };

/** The session's worker. */
const WORKER: P4Principal = { kind: "worker", session: "s1" };

/** A held machine as a test names it: its thing, its kind, and the grant as published (the reference's by default). */
type Holding = {
	readonly thing: string;
	readonly Kind: typeof ThisDevice | typeof TestBox;
	readonly granted?: string[];
};

let n: KindServer<typeof ThisDevice>;
let s1: string;
let device: string;
const workers: TestedPlugin<P4Principal>[] = [];

beforeEach(async () => {
	n = await kindServer(
		{ name: "@earendil-works/p4-environments", root: ROOT, server: environmentsServer },
		ThisDevice,
		context,
		[BOXES],
	);
	s1 = await n.workspace("s1");
	device = await oneThing();
});

afterEach(async () => {
	await Promise.all(workers.splice(0).map((worker) => worker.close(context)));
	await n.close();
});

/** This device's thing now, other than `except`. */
async function oneThing(except = ""): Promise<string> {
	const one = await n.host.get(OneThing, { kind: ThisDevice.name }, context);
	const found = await until(one.thing, (thing) => thing !== "" && thing !== except, within("This device", context));
	one.release();
	return found;
}

/** The environments plugin's worker facet on s1's worker, with `stubs` beside the things plugin's. */
async function worker(stubs: readonly PluginFacet<P4Principal>[] = []): Promise<TestedPlugin<P4Principal>> {
	const built = await testPlugin(ROOT, { kind: "worker", session: "s1", stubs: [THINGS, ...stubs] }, context);
	workers.push(built);
	return built;
}

/** The interface-wide part for `environments.machine` the worker contributes. */
async function machinePartOf(built: TestedPlugin<P4Principal>) {
	const parts = await until(
		await built.host.registry(InterfaceHarnessParts, context),
		(table) => table.has(MachineV1.name),
		within("the machine part", context),
	);
	const entries = parts.get(MachineV1.name)!;
	assert.equal(entries.length, 1);
	return entries[0]!.value.part;
}

/**
 * Runs `fn` with s1's agent holding `holdings` in s1 (real references, as the session's worker): the machine part
 * given for them, with conversations working where `locations` says.
 */
async function giving<T>(
	built: TestedPlugin<P4Principal>,
	holdings: readonly Holding[],
	locations: ReadonlyMap<number, { machine: string; folder: string }>,
	fn: (part: HarnessPart, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	const part = await machinePartOf(built);
	return n.host.root(
		async (ctx) => {
			const held: InterfaceHeld<typeof MachineV1>[] = [];
			for (const { thing, Kind, granted } of holdings) {
				const ref = await ctx.get(Kind.contract, { workspace: s1, thing }, { readyTimeout: 500 });
				held.push({
					thing,
					workspace: s1,
					depth: 1,
					kind: Kind.name,
					implements: MachineV1.name,
					// The kind's real object, as the holding hands it to an interface part (typed as the interface).
					ref: ref as unknown as InterfaceHeld<typeof MachineV1>["ref"],
					granted: granted === undefined ? ref.granted : new Set(granted),
				});
			}
			const session: HarnessSession = {
				session: "s1",
				workspace: s1,
				things: () => [],
				hold: () => {
					throw new Error("the machine part holds no session-scoped object");
				},
				location: async (conversation) => locations.get(conversation),
			};
			// The registry keeps any interface's part; this one is the machine interface's.
			return fn(part(held as unknown as Parameters<typeof part>[0], session), ctx);
		},
		context,
		{ principal: WORKER },
	);
}

/** The prompt section of `part`, rendered for `conversation` with `env`. */
function rendered(part: HarnessPart, conversation: number, env: ExecutionEnv | undefined) {
	const section = part.prompt as PromptSection;
	assert.equal(section.key, "machine");
	// The section reads only the conversation and the environment of Durable's prompt input.
	return section.render({ conversationId: conversation as ConversationId, env } as never, context);
}

/** At `folder` on `machine`. */
const at = (machine: string, folder: string) => ({ machine, folder });

const NOWHERE = new Map<number, { machine: string; folder: string }>();

describe("the worker facet", () => {
	it("registers This device, its environment, and one part for the machine interface", async () => {
		const built = await worker();
		const kinds = (await built.host.registry(ThingHarnessParts, context)).value;
		assert.equal(kinds.get(ThisDevice.name)?.value.part, undefined);
		const envs = (await built.host.registry(MachineEnvs, context)).value;
		assert.deepEqual([...envs.keys()], [ThisDevice.name]);
		assert.equal(typeof (await machinePartOf(built)), "function");
	});

	it("keeps the first environment of a kind by plugin name and reports the second", async () => {
		const duplicate: PluginFacet<P4Principal> = {
			name: "zz-duplicate",
			facet: defineFacet((_host, self) => {
				self.contribute(MachineEnvs, [{ kind: ThisDevice.name, env: async () => ({}) as ExecutionEnv }]);
			}),
		};
		const built = await worker([duplicate]);
		await giving(built, [{ thing: device, Kind: ThisDevice }], NOWHERE, async (part, ctx) => {
			const env = await part.env!(at(device, "/tmp"), ctx);
			assert.equal(env?.cwd, "/tmp");
		});
		assert.ok(JSON.stringify(built.errors).includes("zz-duplicate"), JSON.stringify(built.errors));
	});
});

describe("the environment", () => {
	it("is a Node environment in the folder on This device held with Work: a command runs there", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], NOWHERE, async (part, ctx) => {
			const env = await part.env!(at(device, "/tmp"), ctx);
			assert.equal(env?.cwd, "/tmp");
			const output: string[] = [];
			const ran = await env!.exec("pwd", { onOutput: (text) => output.push(text) }, ctx);
			assert.ok(ran.ok && ran.value.exitCode === 0);
			assert.equal(output.join("").trim(), "/tmp");
		});
	});

	it("is another kind's entry for its things, none for a kind with no entry on this worker", async () => {
		const buildBox = await n.things.make(
			{ kind: TestBox.name, name: "build-box", workspace: n.pi, input: {}, by: BY },
			context,
		);
		const holdings = [
			{ thing: device, Kind: ThisDevice },
			{ thing: buildBox, Kind: TestBox },
		];
		await giving(await worker([BOX_ENVS]), holdings, NOWHERE, async (part, ctx) => {
			const env = (await part.env!(at(buildBox, "/w"), ctx)) as unknown as BoxEnv;
			assert.deepEqual(env, { box: buildBox, cwd: "/w" });
		});
		await giving(await worker(), holdings, NOWHERE, async (part, ctx) => {
			assert.equal(await part.env!(at(buildBox, "/w"), ctx), undefined);
		});
	});

	it("is none on a machine whose published grant lacks Work, or one not held", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice, granted: [] }], NOWHERE, async (part, ctx) => {
			assert.equal(await part.env!(at(device, "/tmp"), ctx), undefined);
			assert.equal(await part.env!(at("elsewhere", "/tmp"), ctx), undefined);
		});
	});

	it("is none on This device's old id after it was made again: the location does not follow", async () => {
		const gone = device;
		await n.things.unlink({ workspace: n.pi, thing: gone }, context);
		const made = await oneThing(gone);
		await giving(await worker(), [{ thing: made, Kind: ThisDevice }], NOWHERE, async (part, ctx) => {
			assert.equal(await part.env!(at(gone, "/tmp"), ctx), undefined);
			assert.equal((await part.env!(at(made, "/tmp"), ctx))?.cwd, "/tmp");
		});
	});

	it("is not given at all while nothing is held", async () => {
		await giving(await worker(), [], NOWHERE, async (part) => {
			assert.deepEqual(part, {});
		});
	});
});

describe("where tools run", () => {
	it("names the machine the calling conversation works on, not the first held", async () => {
		const buildBox = await n.things.make(
			{ kind: TestBox.name, name: "build-box", workspace: n.pi, input: {}, by: BY },
			context,
		);
		const locations = new Map([
			[1, at(device, "/home/leo")],
			[2, at(buildBox, "/srv")],
		]);
		const holdings = [
			{ thing: device, Kind: ThisDevice },
			{ thing: buildBox, Kind: TestBox },
		];
		await giving(await worker([BOX_ENVS]), holdings, locations, async (part) => {
			const env = (cwd: string) => ({ cwd }) as ExecutionEnv;
			assert.equal(await rendered(part, 1, env("/home/leo")), "Tools run on This device, in /home/leo.");
			assert.equal(await rendered(part, 2, env("/srv")), "Tools run on build-box, in /srv.");
		});
	});

	it("says no machine is available without an environment, and nothing for a machine it does not give", async () => {
		const locations = new Map([[1, at("elsewhere", "/x")]]);
		await giving(await worker(), [{ thing: device, Kind: ThisDevice }], locations, async (part) => {
			assert.equal(await rendered(part, 1, undefined), "No machine is available here: commands cannot run.");
			assert.equal(await rendered(part, 1, { cwd: "/x" } as ExecutionEnv), undefined);
		});
	});
});
