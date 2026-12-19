import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type AssistantMessage,
	createAssistantMessageEventStream,
	createProvider,
	InMemoryModelsStore,
	type Model,
	type Provider,
	type ProviderStreams,
} from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { ModelConfig } from "../src/core/model-config.ts";
import { ModelRuntime } from "../src/core/model-runtime.ts";
import { composeModelProvider } from "../src/core/provider-composer.ts";

/** A chat implementation that records the models it streams and answers at once. */
function recordingStreams(calls: string[]): ProviderStreams {
	const answer = (model: Model<string>) => {
		calls.push(model.id);
		const stream = createAssistantMessageEventStream();
		const message: AssistantMessage = {
			role: "assistant",
			content: [{ type: "text", text: "from base" }],
			api: model.api,
			provider: model.provider,
			model: model.id,
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: "stop",
			timestamp: 0,
		};
		stream.push({ type: "done", reason: "stop", message });
		stream.end(message);
		return stream;
	};
	return { stream: answer, streamSimple: answer };
}

const auth: Provider["auth"] = { apiKey: { name: "Key", resolve: async () => ({ auth: {}, source: "test" }) } };

describe("provider composer chat routing", () => {
	const tempDirs: string[] = [];
	afterEach(() => {
		for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	/** A runtime whose models.json adds the chat model `local` on openai-completions to provider `native`. */
	async function createRuntime(): Promise<ModelRuntime> {
		const dir = mkdtempSync(join(tmpdir(), "pi-routing-"));
		tempDirs.push(dir);
		const modelsPath = join(dir, "models.json");
		writeFileSync(
			modelsPath,
			JSON.stringify({
				providers: {
					native: { baseUrl: "http://127.0.0.1:9/v1", models: [{ id: "local", api: "openai-completions" }] },
				},
			}),
		);
		return ModelRuntime.create({
			credentials: AuthStorage.inMemory(),
			modelsStore: new InMemoryModelsStore(),
			modelsPath,
			allowModelNetwork: false,
		});
	}

	it("keeps the base recommendation when the extension getter throws", async () => {
		const base = createProvider({
			id: "native",
			auth,
			models: [],
			api: { "openai-completions": recordingStreams([]) },
			getDefaultModelId: () => "account",
		});
		const provider = composeModelProvider(base.id, base, await ModelConfig.load(undefined), {
			getDefaultModelId() {
				throw new Error("extension failed");
			},
		});
		expect(provider.getDefaultModelId?.()).toBe("account");
	});

	it("uses the base provider for a chat api it lists, also before it has a model on it", async () => {
		// llama.cpp starts with no models; its own client must still serve a models.json model on its api.
		const runtime = await createRuntime();
		const calls: string[] = [];
		runtime.registerNativeProvider(
			createProvider({
				id: "native",
				auth,
				models: [],
				api: { "openai-completions": recordingStreams(calls) },
			}),
		);

		const result = await runtime.completeSimple(runtime.getModel("native", "local")!, { messages: [] });

		expect(result.errorMessage).toBeUndefined();
		expect(calls).toEqual(["local"]);
	});

	it("routes as before for a base provider that lists no chat apis", async () => {
		// Without a list or a model on the api, the model goes to pi-ai's openai-completions implementation.
		const runtime = await createRuntime();
		const calls: string[] = [];
		const streams = recordingStreams(calls);
		runtime.registerNativeProvider({ id: "native", name: "native", auth, getModels: () => [], ...streams });

		const result = await runtime.completeSimple(runtime.getModel("native", "local")!, { messages: [] });

		expect(calls).toEqual([]);
		expect(result.stopReason).toBe("error");
	});
});
