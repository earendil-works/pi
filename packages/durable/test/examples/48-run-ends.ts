// An `onRunEnd` hook sees every run's end, however it ended: an answer, a model error, an abort, and a follow-up's run
// that started in the commit that ended the one before. A host keeps per-run state in memory with it, here a status
// line per conversation, and needs no watch of `pi.live`.
// Run from packages/durable:
//   node --conditions=source --experimental-strip-types test/examples/48-run-ends.ts

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import {
	createRegistry,
	defineExtension,
	GenerationTask,
	Harness,
	hook,
	MemoryStorage,
	type RunEnd,
} from "../../src/index.ts";

const context = BACKGROUND_CONTEXT;

// ─── Product code: a status line that follows each conversation's runs ───────

const status = new Map<number, string>();

function describe(end: RunEnd): string {
	if (end.kind === "answered") return end.cut === undefined ? `answered (${end.reason})` : `answered, then ${end.cut}`;
	return end.detail === undefined ? `stopped: ${end.reason}` : `stopped: ${end.reason}, ${end.detail}`;
}

const StatusLine = defineExtension({
	name: "status-line",
	hooks: [
		hook(GenerationTask, {
			// A request starts work: the status says so until the run's end replaces it.
			beforeRequest: (_request, api) => {
				status.set(api.conversationId, "working");
				return undefined;
			},
			// Called once per run end, after its commit, never awaited: nothing here can change the run. The run's history
			// is `api.entries({ minEntryId: end.first, maxEntryId: end.last })`.
			onRunEnd: (end, api) => {
				status.set(api.conversationId, describe(end));
				console.log(`  [run end] ${describe(end)}, entries ${end.first}..${end.last}`);
			},
		}),
	],
});

// ─── Demo ────────────────────────────────────────────────────────────────────

const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);
let release!: () => void;
const held = new Promise<void>((resolve) => {
	release = resolve;
});
faux.setResponses([
	fauxAssistantMessage("Hello."),
	fauxAssistantMessage([], { stopReason: "error", errorMessage: "Invalid request" }),
	// Never answers: the run is aborted below.
	(_context, options) =>
		new Promise((_, reject) => options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason))),
	// Answers once released, while a follow-up waits behind it.
	async () => {
		await held;
		return fauxAssistantMessage("First.");
	},
	fauxAssistantMessage("Second."),
]);

const registry = createRegistry();
registry.install(StatusLine);
const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
const root = await harness.root(context, { agent: { model: { provider: "faux", modelId: "faux-1" } } });

console.log("an answer:");
await (await root.submit({ type: "input", content: "Hi" }, context)).wait(context);
console.log("a model error:");
await (await root.submit({ type: "input", content: "Again" }, context)).wait(context);

console.log("an abort:");
const stuck = await root.submit({ type: "input", content: "Take your time" }, context);
while (status.get(root.id) !== "working") await new Promise((resolve) => setTimeout(resolve, 1));
await root.abort(context);
await stuck.wait(context);

console.log("a follow-up's run, started in the commit that ends the first:");
await root.submit({ type: "input", content: "First" }, context);
const second = await root.submit({ type: "input", content: "Second", whenBusy: "followUp" }, context);
release();
await second.wait(context);
console.log("status:", status.get(root.id));
await harness.close(context);
