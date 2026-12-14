import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InMemoryModelsStore } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgentSessionServices } from "../../../src/core/agent-session-services.ts";
import { AuthStorage } from "../../../src/core/auth-storage.ts";
import { ModelConfig } from "../../../src/core/model-config.ts";
import { ModelRuntime } from "../../../src/core/model-runtime.ts";

// Regression for https://github.com/earendil-works/pi/issues/12807

function provider(id: string) {
	return {
		baseUrl: "http://127.0.0.1:9",
		apiKey: "repro",
		api: "openai-completions" as const,
		models: [
			{
				id,
				name: id,
				reasoning: false,
				input: ["text" as const],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: 8192,
				maxTokens: 4096,
			},
		],
	};
}

async function createRuntime(): Promise<ModelRuntime> {
	return ModelRuntime.create({
		credentials: AuthStorage.inMemory(),
		modelsStore: new InMemoryModelsStore(),
		modelsPath: null,
		allowModelNetwork: false,
	});
}

/** Each full pass starts by reloading models.json, so counting loads counts passes. */
function countFullPasses(): { readonly count: () => number } {
	const original = ModelConfig.load.bind(ModelConfig);
	let count = 0;
	vi.spyOn(ModelConfig, "load").mockImplementation(async (path) => {
		count++;
		return original(path);
	});
	return { count: () => count };
}

describe("issue #12807 registration refresh coalescing", () => {
	let tempDir: string | undefined;

	afterEach(() => {
		vi.restoreAllMocks();
		if (tempDir) rmSync(tempDir, { recursive: true, force: true });
		tempDir = undefined;
	});

	it("runs one full pass for a synchronous burst of registrations", async () => {
		const runtime = await createRuntime();
		const passes = countFullPasses();

		for (let i = 0; i < 20; i++) runtime.registerProvider(`repro-${i}`, provider(`repro-${i}`));

		// Registrations update the maps synchronously; only the pass is deferred.
		expect(runtime.getModel("repro-19", "repro-19")).toBeDefined();
		await vi.waitFor(() => expect(passes.count()).toBe(1));
		await Promise.resolve();
		expect(passes.count()).toBe(1);
		expect(runtime.getModel("repro-19", "repro-19")).toBeDefined();
	});

	it("coalesces a burst across providers, natives, unregisters and virtual models", async () => {
		const runtime = await createRuntime();
		const passes = countFullPasses();

		runtime.registerProvider("burst", provider("burst"));
		runtime.registerNativeProvider({
			id: "burst-native",
			name: "Burst Native",
			auth: { apiKey: { name: "key", resolve: async () => ({ auth: { apiKey: "k" }, source: "test" }) } },
			getModels: () => [
				{
					...provider("burst-native").models[0],
					provider: "burst-native",
					api: "openai-completions",
					baseUrl: "http://127.0.0.1:9",
				},
			],
			stream: () => {
				throw new Error("unused");
			},
			streamSimple: () => {
				throw new Error("unused");
			},
		});
		runtime.unregisterProvider("burst");
		// A virtual model on the native provider, so unregistering it does not clear the physical one.
		runtime.registerVirtualModel({
			provider: "burst-native",
			id: "virtual",
			name: "Virtual",
			route: () => ({ model: runtime.getModel("burst-native", "burst-native")!, thinkingLevel: "off" }),
		});
		runtime.unregisterVirtualModel("burst-native", "virtual");

		await vi.waitFor(() => expect(passes.count()).toBe(1));
		await Promise.resolve();
		expect(passes.count()).toBe(1);
	});

	it("flushes a provider burst and the awaited startup refresh in one full pass", async () => {
		tempDir = mkdtempSync(join(tmpdir(), "pi-registration-burst-"));
		const runtime = await createRuntime();
		const passes = countFullPasses();

		// createAgentSessionServices flushes extension registrations one at a time, then awaits its own
		// refresh. Before the fix this ran 10 passes plus that one.
		await createAgentSessionServices({
			cwd: tempDir,
			agentDir: tempDir,
			modelRuntime: runtime,
			resourceLoaderOptions: {
				noSkills: true,
				noPromptTemplates: true,
				noThemes: true,
				extensionFactories: [
					(pi) => {
						for (let i = 0; i < 10; i++) pi.registerProvider(`burst-${i}`, provider(`burst-${i}`));
					},
				],
			},
		});

		expect(passes.count()).toBe(1);
		expect(runtime.getModel("burst-9", "burst-9")).toBeDefined();
	});

	it("runs a registration made during a pass in one more pass", async () => {
		const runtime = await createRuntime();
		const passes = countFullPasses();

		runtime.registerProvider("first", provider("first"));
		await vi.waitFor(() => expect(passes.count()).toBe(1));

		runtime.registerProvider("second", provider("second"));
		await vi.waitFor(() => expect(passes.count()).toBe(2));
		expect(runtime.getModel("second", "second")).toBeDefined();
	});

	it("re-runs a registration left queued by an explicit full refresh that was aborted", async () => {
		const runtime = await createRuntime();
		const passes = countFullPasses();
		const controller = new AbortController();

		runtime.registerProvider("queued", provider("queued"));
		controller.abort();
		await runtime.refresh({ allowNetwork: false, signal: controller.signal });

		await vi.waitFor(() => expect(passes.count()).toBeGreaterThanOrEqual(2));
		expect(runtime.getModel("queued", "queued")).toBeDefined();
	});

	it("re-runs a registration made while the pass is running even when that pass rejects", async () => {
		const runtime = await createRuntime();
		// This registration has to be observable on its own, not as a side effect of the pass.
		runtime.registerProvider("stable", provider("stable"));
		await vi.waitFor(() => expect(runtime.getModel("stable", "stable")).toBeDefined());

		const original = ModelConfig.load.bind(ModelConfig);
		let calls = 0;
		vi.spyOn(ModelConfig, "load").mockImplementation(async (path) => {
			calls++;
			if (calls === 1) {
				// A registration arriving during the in-flight pass must survive its failure.
				runtime.registerProvider("during-failure", provider("during-failure"));
				throw new Error("transient models.json failure");
			}
			return original(path);
		});

		runtime.registerProvider("after-failure", provider("after-failure"));
		await vi.waitFor(() => expect(calls).toBeGreaterThanOrEqual(2));
		expect(runtime.getModel("during-failure", "during-failure")).toBeDefined();
	});

	// #7301: a pass that never settles must not starve the queued re-run.
	it("frees the loop from a pass that stalls and ignores its abort signal", async () => {
		const nativeSetTimeout = globalThis.setTimeout;
		vi.stubGlobal("setTimeout", ((fn: () => void, ms?: number) =>
			nativeSetTimeout(fn, ms === 10_000 ? 20 : ms)) as typeof setTimeout);
		try {
			const runtime = await createRuntime();
			const original = ModelConfig.load.bind(ModelConfig);
			let calls = 0;
			vi.spyOn(ModelConfig, "load").mockImplementation(async (path) => {
				calls++;
				// Never settles and never looks at its signal, like a stuck credentials.list().
				if (calls === 1) await new Promise<void>(() => {});
				return original(path);
			});

			runtime.registerProvider("stalled", provider("stalled"));
			await new Promise((resolve) => nativeSetTimeout(resolve, 80));
			runtime.registerProvider("after-stall", provider("after-stall"));

			await vi.waitFor(() => expect(calls).toBeGreaterThanOrEqual(2), { timeout: 3000 });
			expect(runtime.getModel("after-stall", "after-stall")).toBeDefined();
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
