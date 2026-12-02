import type { Model, Provider } from "@earendil-works/pi-ai";
import { describe, expect, it, vi } from "vitest";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { ModelRegistry } from "../src/core/model-registry.ts";
import { ModelRuntime } from "../src/core/model-runtime.ts";

const providerModel: Model<"openai-completions"> = {
	id: "local",
	name: "Local",
	api: "openai-completions",
	provider: "server",
	baseUrl: "http://127.0.0.1:1/v1",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 1000,
	maxTokens: 100,
};

// A provider whose login asks for a server URL, like llama.cpp's.
const server: Provider<"openai-completions"> = {
	id: "server",
	name: "Server",
	auth: {
		apiKey: {
			name: "Server",
			login: async (interaction) => {
				const url = await interaction.prompt({ type: "text", message: "Server URL" });
				return { type: "api_key", key: "k", env: { SERVER_URL: url } };
			},
			check: async ({ credential }) => (credential ? { type: "api_key", source: "stored" } : undefined),
			resolve: async ({ credential }) =>
				credential ? { auth: { apiKey: credential.key }, source: "stored" } : undefined,
		},
	},
	getModels: () => [providerModel],
	stream: () => {
		throw new Error("unused");
	},
	streamSimple: () => {
		throw new Error("unused");
	},
};

describe("ModelRegistry login and logout", () => {
	it("stores what the provider's login returns, and removes it again", async () => {
		const credentials = AuthStorage.inMemory();
		const runtime = await ModelRuntime.create({ credentials, modelsPath: null, allowModelNetwork: false });
		runtime.registerNativeProvider(server);
		await runtime.refresh({ allowNetwork: false, providers: ["server"] });
		const registry = new ModelRegistry(runtime);

		const prompts: string[] = [];
		await registry.login("server", "api_key", {
			prompt: async (prompt) => {
				prompts.push(prompt.message);
				return "http://127.0.0.1:9931";
			},
			notify: () => {},
		});
		expect(prompts).toEqual(["Server URL"]);
		expect(await credentials.read("server")).toEqual({
			type: "api_key",
			key: "k",
			env: { SERVER_URL: "http://127.0.0.1:9931" },
		});
		expect(registry.getAvailable().map((model) => model.provider)).toContain("server");

		await registry.logout("server");
		expect(await credentials.read("server")).toBeUndefined();
		expect(registry.getAvailable().map((model) => model.provider)).not.toContain("server");
	});

	it("passes Pi's login context, not the extension's", async () => {
		const runtime = await ModelRuntime.create({
			credentials: AuthStorage.inMemory(),
			modelsPath: null,
			allowModelNetwork: false,
		});
		runtime.registerNativeProvider(server);
		const login = vi.spyOn(runtime, "login");
		const getDeviceId = () => "device";
		const interaction = { prompt: async () => "http://127.0.0.1:9931", notify: () => {} };
		await new ModelRegistry(runtime, { getDeviceId }).login("server", "api_key", interaction);
		expect(login).toHaveBeenCalledWith("server", "api_key", interaction, { getDeviceId });
	});
});
