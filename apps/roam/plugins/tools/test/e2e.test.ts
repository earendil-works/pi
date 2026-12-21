// The coding tools in the real harness (`harnessWorld`: a worker's host with the things and harness plugins' worker
// facets, a fixture holding, a faux model), on This device in a temporary folder: the model is offered read, write,
// edit and bash directly, writes a file, edits it, reads it and runs a command on it, and the files change on disk; a
// script calls `tools.read` and gets its value; `read` of a 3000x2000 PNG answers it fitted (the worker's image
// processor); Bash switched off (the thing's `disabled`), the next request offers no `bash` and the others stay, and on
// again it comes back; no coding tools held, none is offered (code mode stays: Pi's code mode thing is held throughout); a nearer coding tools thing (a session's own, only Read
// on) replaces Pi's whole, and Pi's come back without it. The held things are the fixture's, as the sessions
// plugin's holding publishes them, their references stand-ins with a live state, Use granted and a `disabled` the test
// sets.

import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type JsonObject,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import { MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { CodemodeKind, DEFAULT_MAX_OUTPUT_TOKENS } from "@earendil-works/pi-roam/v1/harness";
import { builtInPlugin, ids, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type HeldThing, interfaceSlot } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	SENDER,
	SETTINGS,
} from "../../../test/harness-world.ts";
import { eventually } from "../../../test/until.ts";
import {
	type CodingTool,
	type CodingToolsId,
	CodingToolsKind,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
} from "../contract.ts";
import toolsWorker from "../worker.ts";

/** This device's thing in the fixture. */
const DEVICE = ids.thing("this-device-1", ThisDevice);

/** This device as the holding gives it, held with Work. */
const DEVICE_HELD = {
	thing: DEVICE,
	workspace: ids.workspace("w1"),
	depth: 1,
	kind: ThisDevice.name,
	implements: MachineV1.name,
	ref: { name: { value: "This device" }, state: { value: { kind: "live" } }, granted: new Set(["work"]) },
	granted: new Set(["work"]),
} as unknown as HeldThing;

/** The machine part's slot: the holding's machines for the environments plugin's part, named as a Pi names it. */
const MACHINES_SLOT = interfaceSlot(MachineV1.name, "environments");

/** What the agents' Use grants on a coding tools thing: Use, the Read it gives, and the switches. */
const USE = new Set(["use", "read", "disabled", "maxLines", "maxBytes"]);

/**
 * Coding tools thing `thing` as the holding gives it, Use granted, its switches `disabled`: its stand-in reference is
 * live with the same grant and those switches (what the part and its call-time check read).
 */
const toolsHeld = (thing: CodingToolsId, disabled: Writable<readonly CodingTool[]>) =>
	({
		thing,
		workspace: ids.workspace("w1"),
		depth: 1,
		kind: CodingToolsKind.name,
		implements: "",
		ref: {
			name: { value: thing },
			state: { value: { kind: "live" } },
			granted: USE,
			disabled,
			maxLines: { value: DEFAULT_MAX_LINES },
			maxBytes: { value: DEFAULT_MAX_BYTES },
		},
		granted: USE,
	}) as unknown as HeldThing;

/** Pi's code mode as the holding gives it, on with Durable's budget, Use granted: scripts can call the tools. */
const CODEMODE_HELD = {
	thing: ids.thing("codemode-pi", CodemodeKind),
	workspace: ids.workspace("w1"),
	depth: 1,
	kind: CodemodeKind.name,
	implements: "",
	ref: {
		name: { value: "Code mode" },
		state: { value: { kind: "live" } },
		granted: new Set(["use", "read", "enabled", "maxOutputTokens"]),
		enabled: { value: true },
		maxOutputTokens: { value: DEFAULT_MAX_OUTPUT_TOKENS },
		disabled: { value: [], watch: async () => ({ value: [], start: () => {}, stop: async () => ({}) }) },
	},
	granted: new Set(["use", "read", "enabled", "maxOutputTokens"]),
} as unknown as HeldThing;

/** Switches the test sets: writables of a host-lifetime object of the world's worker, made at its load. */
const switches: Writable<readonly CodingTool[]>[] = [];

/** The test's facet: makes two switch lists, every tool on. */
const switchesFacet = defineFacet((h) =>
	contribute(h, "test.switches", (object) => {
		switches.length = 0;
		switches.push(object.writable<readonly CodingTool[]>([]), object.writable<readonly CodingTool[]>([]));
	}),
);

/** Publishes a holding with the model provider, This device and coding tools `tools`, nearest last. */
function holdTools(world: HarnessWorld, tools: readonly HeldThing[]): void {
	world.hold(
		holdingOf({
			[ModelProviderKind.name]: [PROVIDER],
			[ThisDevice.name]: [DEVICE_HELD],
			[MACHINES_SLOT]: [DEVICE_HELD],
			[CodingToolsKind.name]: tools,
			[CodemodeKind.name]: [CODEMODE_HELD],
		}),
	);
}

/** Pi's coding tools thing, from above. */
const PI_TOOLS = ids.thing("coding-tools-pi", CodingToolsKind);

let world: HarnessWorld | undefined;
let folder: string | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
	folder = undefined;
});

/** A world holding Pi's coding tools (`switches[0]`, every tool on), working in a fresh folder on This device. */
async function codingWorld(): Promise<{ world: HarnessWorld; harness: OpenHarness; folder: string }> {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-tools-e2e-")));
	world = await harnessWorld(context, {
		settings: { ...SETTINGS, location: { machine: DEVICE, folder: ids.folder(folder) } },
		facets: [
			await pluginFacet(builtInPlugin("environments"), "worker", context),
			{ name: "pi.tools", facet: toolsWorker },
			{ name: "test.switches", facet: switchesFacet },
		],
	});
	holdTools(world, [toolsHeld(PI_TOOLS, switches[0]!)]);
	return { world, harness: await world.harness(context), folder };
}

/** Submits one turn whose model makes `calls` (one per step), then answers; the tool results, in order. */
async function turn(harness: OpenHarness, calls: readonly [string, JsonObject][], requestId: string) {
	FAUX.setResponses([
		...calls.map(([name, args]) => fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: "toolUse" })),
		fauxAssistantMessage([fauxText("done")]),
	]);
	const id = await harness.submit(undefined, { text: "go", requestId, author: SENDER }, context);
	assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
	const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
	const results = (await root.context(context)).messages.filter((message) => message.role === "toolResult");
	return results.slice(-calls.length).map((result) => ({
		isError: result.role === "toolResult" && result.isError,
		text: result.role === "toolResult" ? result.content.map((p) => (p.type === "text" ? p.text : "")).join("") : "",
		images: result.role === "toolResult" ? result.content.flatMap((p) => (p.type === "image" ? [p] : [])) : [],
	}));
}

/** The tools offered to the model in the main conversation now. */
async function offered(harness: OpenHarness): Promise<string[]> {
	const agent = await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.agent(context);
	return agent.tools.map(({ name }) => name).sort();
}

describe("the coding tools in the harness", () => {
	it("offers read, write, edit and bash directly, and they change files on This device", async () => {
		const { harness, folder, world } = await codingWorld();
		const results = await turn(
			harness,
			[
				["write", { path: "notes.txt", content: "hello\n" }],
				["edit", { path: "notes.txt", edits: [{ oldText: "hello", newText: "hello world" }] }],
				["read", { path: "notes.txt" }],
				["bash", { command: "wc -c notes.txt" }],
			],
			"r-files",
		);
		assert.deepEqual(
			results.map(({ isError }) => isError),
			[false, false, false, false],
			JSON.stringify(results),
		);
		assert.equal(await readFile(join(folder, "notes.txt"), "utf8"), "hello world\n");
		assert.ok(results[2]!.text.includes("hello world"), results[2]!.text);
		assert.ok(results[3]!.text.includes("12"), results[3]!.text);
		assert.deepEqual(await offered(harness), ["bash", "codemode", "edit", "read", "write"]);
		assert.deepEqual(world.errors, []);
	});

	it("lets a script call `tools.read` and get its value", async () => {
		const { harness, world } = await codingWorld();
		await turn(harness, [["write", { path: "a.txt", content: "from a script\n" }]], "r-write");
		const [script] = await turn(
			harness,
			[["codemode", { code: 'const read = await tools.read({ path: "a.txt" }); return read;' }]],
			"r-script",
		);
		assert.equal(script!.isError, false, script!.text);
		assert.ok(script!.text.includes("from a script"), script!.text);
		assert.deepEqual(world.errors, []);
	});

	it("offers no bash once Bash is switched off, the others staying, bash again once on, and none once nothing is held", async () => {
		const { harness, world } = await codingWorld();
		await turn(harness, [["bash", { command: "true" }]], "r-before");
		// The switch flips on the thing: the part's `again` gives the part again, the held list unchanged.
		switches[0]!.set(["bash"]);
		await eventually(
			() => offered(harness),
			(names) => !names.includes("bash"),
		);
		await turn(harness, [["read", { path: "x" }]], "r-off");
		assert.deepEqual(await offered(harness), ["codemode", "edit", "read", "write"]);
		switches[0]!.set([]);
		await eventually(
			() => offered(harness),
			(names) => names.includes("bash"),
		);
		await turn(harness, [["bash", { command: "true" }]], "r-on");
		holdTools(world, []);
		await turn(harness, [["read", { path: "x" }]], "r-none");
		assert.deepEqual(await offered(harness), ["codemode"]);
		assert.deepEqual(world.errors, []);
	});

	it("gives the nearest coding tools' tools alone: a session's own with only read on, then Pi's four again", async () => {
		const { harness, folder, world } = await codingWorld();
		switches[1]!.set(["write", "edit", "bash"]);
		holdTools(world, [
			toolsHeld(PI_TOOLS, switches[0]!),
			toolsHeld(ids.thing("coding-tools-session", CodingToolsKind), switches[1]!),
		]);
		await turn(harness, [["write", { path: "a.txt", content: "x" }]], "r-own");
		assert.deepEqual(await offered(harness), ["codemode", "read"], "the nearest thing's tools alone");
		await assert.rejects(readFile(join(folder, "a.txt")), { code: "ENOENT" });
		holdTools(world, [toolsHeld(PI_TOOLS, switches[0]!)]);
		await turn(harness, [["write", { path: "a.txt", content: "x" }]], "r-coding");
		assert.deepEqual(await offered(harness), ["bash", "codemode", "edit", "read", "write"]);
		assert.equal(await readFile(join(folder, "a.txt"), "utf8"), "x");
		assert.deepEqual(world.errors, []);
	});

	it("reads a 3000x2000 PNG on This device fitted by the worker's image processor", async () => {
		const { harness, folder, world } = await codingWorld();
		await writeFile(join(folder, "shot.png"), greyPng(3000, 2000));
		const [read] = await turn(harness, [["read", { path: "shot.png" }]], "r-image");
		assert.equal(read!.isError, false, read!.text);
		const [image] = read!.images;
		assert.equal(image?.mimeType, "image/png");
		const size = pngSize(Buffer.from(image!.data, "base64"));
		assert.ok(size.width <= 2000 && size.height <= 2000, JSON.stringify(size));
		assert.deepEqual(world.errors, []);
	});
});

/** A grey PNG of `width` x `height` (8-bit greyscale, one IDAT), as the harness bench makes them. */
function greyPng(width: number, height: number): Uint8Array {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc(body), body.length + 4);
		return out;
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 0, 0, 0, 0], 8);
	const row = Buffer.alloc(width + 1, 0x80);
	row[0] = 0;
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/** PNG's CRC-32. */
function crc(bytes: Buffer): number {
	let c = ~0;
	for (const byte of bytes) {
		c ^= byte;
		for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
	}
	return ~c >>> 0;
}

/** A PNG's size, from its header. */
function pngSize(png: Buffer): { width: number; height: number } {
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}
