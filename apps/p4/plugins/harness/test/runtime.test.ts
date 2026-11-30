// The harness on a session's worker (`runtime.ts`, `worker.ts`; target §6, §19): Durable opened on the worker's store,
// paused, with the root conversation; work resumes once what the agent holds is applied and ready (no holding given:
// at once); a submit reaches the model the session chose; the always-installed extensions are in every conversation;
// the worker counts busy while a sleep's deadline isn't acknowledged; tool results' images are fitted before they are
// stored.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import { BACKGROUND_CONTEXT as context, defineFacet, defineThing, obj, until } from "@earendil-works/p4/v1";
import {
	defineExtension,
	defineTask,
	defineTool,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	HarnessPlugins,
	ROOT_CONVERSATION_ID,
	WorkerBusy,
} from "@earendil-works/p4/v1/worker";
import { FAUX, type HarnessWorld, harnessWorld, holdingOf, LOGIN, LoginKind, partFacet, SETTINGS } from "./world.ts";

let world: HarnessWorld | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
});

/** Whether Durable's scheduling runs (work resumed). */
const scheduling = async (w: HarnessWorld) => (await (await w.harness(context)).durable.inspect(context)).scheduling;

describe("opening and resuming", () => {
	it("opens Durable with the root conversation and resumes at once when nothing gives a holding", async () => {
		world = await harnessWorld(context, { session: false });
		const harness = await world.harness(context);
		assert.ok(await harness.durable.conversation(ROOT_CONVERSATION_ID, context));
		await waitFor(async () => (await scheduling(world!)) === "running");
	});

	it("resumes only once the holding published and the session's settings are known", async () => {
		world = await harnessWorld(context);
		await world.harness(context);
		await settledFor(30);
		assert.equal(await scheduling(world), "paused");
		world.hold(holdingOf({ [LoginKind.name]: [LOGIN] }));
		await settledFor(30);
		assert.equal(await scheduling(world), "paused");
		world.settle(SETTINGS);
		await waitFor(async () => (await scheduling(world!)) === "running");
	});
});

describe("a submit", () => {
	it("reaches the model the session chose, through the login the agent holds", async () => {
		world = await harnessWorld(context, { holding: holdingOf({ [LoginKind.name]: [LOGIN] }), settings: SETTINGS });
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r1" }, context);
		const settled = await (await harness.durable.submission(id, context))!.wait(context);
		assert.equal(settled.status, "done");
	});
});

describe("the always-installed extensions", () => {
	it("are installed in every conversation before work resumes", async () => {
		const plugin = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [defineExtension({ name: "test.dispatcher" })]),
		);
		world = await harnessWorld(context, { facets: [{ name: "test.plugin", facet: plugin }] });
		const harness = await world.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const names = (await root.agent(context)).extensions.map(({ name }) => name);
		assert.ok(names.includes("test.dispatcher"));
		assert.ok(names.indexOf("fit-images") < names.indexOf("test.dispatcher"));
		assert.equal(await scheduling(world), "paused");
	});
});

/** A task that sleeps until an hour from now, then ends. */
const Sleeper = defineTask<null, { phase: "sleep" } | { phase: "end" }, null>({
	name: "test.sleeper",
	version: 1,
	initial: () => ({ phase: "sleep" }),
	phases: {
		sleep: (_task, runtime, ctx) => runtime.sleepUntil(runtime.now() + 3_600_000, { phase: "end" }, ctx),
		end: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

describe("busy", () => {
	it("counts busy while a sleep's deadline isn't acknowledged, idle once it is", async () => {
		const plugin = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [defineExtension({ name: "test.sleeps", tasks: [Sleeper] })]),
		);
		world = await harnessWorld(context, {
			session: false,
			facets: [{ name: "test.plugin", facet: plugin }],
		});
		const harness = await world.harness(context);
		const busy = await world.tested.host.registry(WorkerBusy, context);
		await harness.durable.commit(
			(tx) =>
				tx.createTask(Sleeper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		const at = await until(harness.deadline, (value) => value !== undefined, context);
		await waitFor(async () => busy.value === 1);
		harness.acknowledged(at);
		await waitFor(async () => busy.value === 0);
		harness.acknowledged(undefined);
		await waitFor(async () => busy.value === 1);
	});
});

/** A tool that returns a 3000x2000 PNG (and a damaged one). */
const Screens = defineThing("test.screens", { version: 1, ticks: {}, input: obj({}) });
const shot = defineTool({
	name: "screens_shot",
	description: "Takes a screenshot.",
	parameters: obj({}),
	execute: async () => ({
		output: [
			{ type: "image", data: png(3000, 2000).toString("base64"), mimeType: "image/png" },
			{ type: "image", data: Buffer.from("not a png").toString("base64"), mimeType: "image/png" },
		],
	}),
});

describe("images", () => {
	it("fits a tool result's images before they are stored, leaving a damaged one out with a note", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [LoginKind.name]: [LOGIN], [Screens.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.screens", Screens, () => ({ tools: [shot] }))],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("screens_shot", {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const id = await harness.submit(undefined, { text: "shoot", requestId: "r2" }, context);
		assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const { messages } = await root.context(context);
		const result = messages.find((message) => message.role === "toolResult");
		assert.ok(result !== undefined && result.role === "toolResult");
		const images = result.content.filter((part) => part.type === "image");
		assert.equal(images.length, 1);
		const [width, height] = pngSize(Buffer.from(images[0]!.data, "base64"));
		assert.ok(width <= 2000 && height <= 2000, `${width}x${height}`);
	});
});

/** Polls `done` until it holds (each 10 ms, at most 5 s). */
async function waitFor(done: () => Promise<boolean>): Promise<void> {
	const deadline = Date.now() + 5000;
	while (!(await done())) {
		if (Date.now() > deadline) throw new Error("waitFor: never held");
		await settledFor(10);
	}
}

/** Lets `ms` pass (a test's settling time, never a gate on work). */
const settledFor = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A solid grey PNG of `width` x `height`. */
function png(width: number, height: number): Buffer {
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
	header.set([8, 0, 0, 0, 0], 8); // 8-bit grey
	const row = Buffer.alloc(width + 1, 0x80);
	row[0] = 0;
	const raw = Buffer.concat(Array.from({ length: height }, () => row));
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/** A PNG's or JPEG's size from its header. */
function pngSize(bytes: Buffer): [number, number] {
	if (bytes[0] === 0x89) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
	// JPEG: the first start-of-frame marker holds height, then width.
	for (let i = 2; i < bytes.length; ) {
		const marker = bytes[i + 1]!;
		const length = bytes.readUInt16BE(i + 2);
		if (marker >= 0xc0 && marker <= 0xc3) return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
		i += 2 + length;
	}
	throw new Error("no image size");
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
