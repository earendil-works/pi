// The harness bench on a session's worker (see `contract.ts`): what the sessions plugin gives the harness, stood in
// for (a holding with one model provider, the bench's tools kind and the session's real objects held as the worker,
// the session's settings choosing its model), a model-provider kind whose part gives a provider pointed at the stub
// (`PI_ROAM_HBENCH_STUB`), a tools kind whose part gives `read` and `bash` stand-ins answering text, and the bench's
// object, which submits through `SessionHarness`, prepares an image through the worker's image processor and reads
// what V8 holds. The provider's request code is pi-ai's Anthropic provider with its SDK, kept out of the plugin's
// script (a plugin script inlines its imports and has no dynamic import) in a file of the plugin that Node loads on
// the first request (`lazyStream`), as the providers plugin's request code will load from the base's own chunk
// (`loadProvider`, ERNDL-1260); with `PI_ROAM_HBENCH_PROVIDER=eager` it loads with the plugin (the bench's row of a
// provider loaded at start).

import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { getHeapStatistics } from "node:v8";
import { deflateSync } from "node:zlib";
import { pluginFile } from "@earendil-works/chord/plugins";
import type { Model } from "@earendil-works/pi-ai";
import {
	type Context,
	constant,
	contribute,
	defineFacet,
	idOf,
	obj,
	type PersonId,
	type Provider,
	str,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { lazyStream, ROOT_CONVERSATION_ID, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	defineTool,
	type HeldThing,
	HeldThings,
	type Holding,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { HBench } from "./contract.ts";
import { hbenchPlugin } from "./plugin.ts";

/** The bench's model-provider kind: its part gives the provider of the held one. */
const ModelProvider = hbenchPlugin.thing("model-provider", { version: 1, ticks: {}, input: obj({}) });

/** The bench's tools kind. */
const Tools = hbenchPlugin.thing("tools", { version: 1, ticks: {}, input: obj({}) });

/** About `bytes` of text. */
function text(bytes: number): string {
	return "the quick brown fox jumps over a lazy dog while the compiler checks every branch. ".repeat(bytes / 80);
}

/** The bench's one model-provider thing: its provider is registered under its id (a model choice names it). */
// A bench plugin mints its fixture ids (it can't use `ids`): this one names the bench's model-provider thing.
const PROVIDER = "provider-1" as ProviderId;
/** The same thing as any thing: the bench's kind implements no model provider interface, so its held things compare so. */
const PROVIDER_THING: ThingId = PROVIDER;

/** The request code's file (`bench/harness.ts` bundles pi-ai's Anthropic provider into it). */
const REQUEST_CODE = "request-code.cjs";

/** pi-ai's Anthropic provider, its file loaded by Node now (the SDK's own code runs at its first request). */
function anthropic(): Promise<Provider> {
	const path = pluginFile(REQUEST_CODE);
	// The file is CommonJS: pi-ai's `anthropicProvider` bundled with its SDK (`bench/harness.ts`).
	const { anthropicProvider } = createRequire(path)(path) as { anthropicProvider: () => Provider };
	return Promise.resolve(anthropicProvider());
}

/** Who the bench's turns are from: a person (a fixture's id). */
const BENCHER = { kind: "person", person: "bench" as PersonId, name: "Bench" } as const;

export default defineFacet((host, facet) => {
	const stub = process.env.PI_ROAM_HBENCH_STUB ?? "https://127.0.0.1:1";
	let loaded = process.env.PI_ROAM_HBENCH_PROVIDER === "eager" ? anthropic() : undefined;
	/** The request code: loaded once, on the first request unless loaded at start. */
	const code = () => {
		loaded ??= anthropic();
		return loaded;
	};
	/** The one model the provider offers (the stub answers any). */
	const model: Model<"anthropic-messages"> = {
		id: "claude-sonnet-4-5",
		name: "Claude Sonnet 4.5",
		api: "anthropic-messages",
		provider: PROVIDER,
		baseUrl: stub,
		reasoning: true,
		input: ["text", "image"],
		cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
		contextWindow: 200_000,
		maxTokens: 64_000,
	};
	// pi-ai's request code checks the model's own provider id: a request goes out as Anthropic's.
	const anthropicModel = (requested: Model<"anthropic-messages">) => ({ ...requested, provider: "anthropic" });
	const provider: Provider<"anthropic-messages"> = {
		id: PROVIDER,
		name: "Anthropic",
		auth: {
			apiKey: {
				name: "stub",
				resolve: async () => ({ auth: { apiKey: "stub-key", baseUrl: stub }, source: "stub" }),
			},
		},
		getModels: () => [model],
		stream: (requested, context, options) =>
			lazyStream(
				requested,
				async () => (await code()).stream(anthropicModel(requested), context, options),
				undefined,
				options?.signal,
			),
		streamSimple: (requested, context, options) =>
			lazyStream(
				requested,
				async () => (await code()).streamSimple(anthropicModel(requested), context, options),
				undefined,
				options?.signal,
			),
	};
	thingHarness(facet, ModelProvider, (things) => ({
		providers: things.some(({ thing }) => thing === PROVIDER_THING) ? [provider] : [],
	}));
	const tools = [
		defineTool({
			name: "read",
			direct: true,
			description: "Reads a file.",
			parameters: obj({ path: str() }),
			execute: async () => ({ output: [{ type: "text", text: text(20_000) }] }),
		}),
		defineTool({
			name: "bash",
			direct: true,
			description: "Runs a command.",
			parameters: obj({ command: str() }),
			execute: async () => ({ output: [{ type: "text", text: text(3000) }] }),
		}),
	];
	thingHarness(facet, Tools, () => ({ tools }));
	contribute(host, "hbench.session", (self) => {
		// The parts read only a held thing's id.
		const held = { thing: PROVIDER } as unknown as HeldThing;
		const runtime = self.registry(WorkerRuntime);
		const holding = self.writable<Holding | undefined>(undefined);
		// Published once the session's objects are live, as the sessions plugin's holding publishes.
		self.open(
			async (context) => {
				const pair = await sessionPair(runtime.value, context);
				holding.set({
					...pair,
					things: new Map([
						[ModelProvider.name, [held]],
						[Tools.name, []],
					]),
				});
				return pair;
			},
			({ here, agent }) => {
				here.release();
				agent.release();
			},
		);
		self.contribute(HeldThings, holding);
		self.contribute(SessionSettings, {
			known: true,
			ended: false,
			main: conversationKey(ROOT_CONVERSATION_ID),
			model: { provider: PROVIDER, model: model.id as ModelId, thinking: "off" },
			location: null,
			conversations: new Map(),
		});
	});
	host.serve(HBench, (_params, _principal, self) => {
		const harness = self.registry(SessionHarness);
		const runtime = self.registry(WorkerRuntime);
		// Each size's PNG made once, before the image rows: making one holds its raw rows whole (12 MB for 4000x3000),
		// and the second buffer that size, after glibc raised its mmap threshold to the first, stays in glibc's arena once
		// freed (measured: +11.4 MiB settled after the repeated images), memory of the bench, not of the processor.
		const pngs = new Map<string, Uint8Array>();
		return {
			pid: constant(process.pid),
			resumed: async (_args, ctx) => {
				const open = await until(harness, (value) => value !== undefined, ctx);
				// Durable has no watchable of its scheduling: polled, each 5 ms.
				while ((await open!.durable.inspect(ctx)).scheduling !== "running") await sleep(5);
				return null;
			},
			turn: async (input, ctx) => {
				const open = await until(harness, (value) => value !== undefined, ctx);
				const id = await open!.submit(undefined, { text: input, requestId: uuidv7(), author: BENCHER }, ctx);
				const submission = await open!.durable.submission(id, ctx);
				return (await submission!.wait(ctx)).status;
			},
			makeImages: async (sizes) => {
				for (const { width, height } of sizes) pngs.set(`${width}x${height}`, png(width, height));
				return null;
			},
			image: async ({ width, height }) => {
				const limits = { maxWidth: 2000, maxHeight: 2000, maxBytes: 4.5 * 1024 * 1024 };
				const prepared = await runtime.value.images.prepare(pngs.get(`${width}x${height}`)!, "image/png", limits);
				const fitted = prepared?.resized?.to ?? { width: 0, height: 0 };
				return { ...fitted, length: prepared?.data.length ?? 0 };
			},
			heap: async () => {
				const { used_heap_size, total_physical_size, malloced_memory, external_memory } = getHeapStatistics();
				return {
					used: used_heap_size,
					physical: total_physical_size,
					malloced: malloced_memory,
					external: external_memory,
				};
			},
		};
	});
});

/** A grey PNG of `width` x `height` (8-bit greyscale, one IDAT). */
function png(width: number, height: number): Uint8Array {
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

/**
 * The session's objects, held as its worker for `context`'s life once both are live (the harness gives parts nothing
 * without them): its `Workspace` and its agent thing, the agent kind's thing living in the session (the row the
 * sessions plugin's holding takes from `AgentThings` at depth 0, which no `/v1` entry serves a plugin). The same as
 * `cmbench`'s: each bench plugin is copied alone into a server's user root (`support/fleet.ts`), so it can't import a
 * file beside it.
 */
async function sessionPair(runtime: WorkerRuntime, context: Context): Promise<Pick<Holding, "here" | "agent">> {
	const { host, session } = runtime;
	const here = host.hold(Workspace, { workspace: session }, context);
	const list = await host.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "here" }, context);
	const watch = await list.list.watch(context);
	const row = watch.value.rows.find((each) => each.kind === AgentKind.name);
	await watch.stop();
	list.release();
	if (row === undefined) throw new Error(`bench: session ${session} has no agent thing`);
	const agent = host.hold(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row)! }, context);
	await until(here.state, (state) => state.kind === "live", context);
	await until(agent.state, (state) => state.kind === "live", context);
	return { here, agent };
}
