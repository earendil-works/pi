import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InMemoryModelsStore } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { ModelRuntime } from "../src/core/model-runtime.ts";

const context = {
	state: { text: "Looks good" },
	questions: {
		approved: {
			type: "bool" as const,
			instructions: "Does this express approval?",
			criteria: { true: "Approval", false: "No approval" },
		},
	},
};

const image = { type: "image" as const, data: "cG5n", mimeType: "image/png" };

describe("ModelRuntime classifiers", () => {
	const tempDirs: string[] = [];
	afterEach(() => {
		for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	async function createRuntime(modelsJson?: object): Promise<ModelRuntime> {
		let modelsPath: string | null = null;
		if (modelsJson) {
			const dir = mkdtempSync(join(tmpdir(), "pi-classifiers-"));
			tempDirs.push(dir);
			modelsPath = join(dir, "models.json");
			writeFileSync(modelsPath, JSON.stringify(modelsJson));
		}
		return ModelRuntime.create({
			credentials: AuthStorage.inMemory(),
			modelsStore: new InMemoryModelsStore(),
			modelsPath,
			allowModelNetwork: false,
		});
	}

	/** Classifies one image and returns the request body and headers the service received. */
	async function captureImageRequest(runtime: ModelRuntime, provider: string, id: string) {
		await runtime.setRuntimeApiKey(provider, "secret");
		const model = runtime.getModelOfType("classifier", provider, id)!;
		const requests: Array<{ url: string; body: Record<string, unknown>; headers: Headers }> = [];
		const result = await runtime.classify(
			model,
			{ ...context, images: [image] },
			{
				fetch: async (input, init) => {
					requests.push({
						url: String(input),
						body: JSON.parse(String(init?.body)) as Record<string, unknown>,
						headers: new Headers(init?.headers),
					});
					return Response.json({ answers: { approved: { type: "noul", noul: 0.8 } } });
				},
			},
		);
		expect(result.stopReason).toBe("stop");
		expect(requests).toHaveLength(1);
		return requests[0]!;
	}

	it("lists Jev separately and classifies with runtime-resolved auth", async () => {
		const runtime = await createRuntime();
		const jev = runtime.getModelOfType("classifier", "typesafe", "jev-latest")!;
		expect(jev.type).toBe("classifier");
		expect(runtime.getModel("typesafe", "jev-latest")).toBeUndefined();

		const unconfigured = await runtime.classify(jev, context);
		expect(unconfigured.stopReason).toBe("error");
		expect(unconfigured.errorMessage).toContain("No credentials or API key found for provider: typesafe");

		await runtime.setRuntimeApiKey("typesafe", "sk-typesafe");
		expect(await runtime.getAvailableOfType("classifier", "typesafe")).toEqual([jev]);
		const fetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
			expect(new Headers(init?.headers).get("authorization")).toBe("Bearer sk-typesafe");
			return Response.json({ answers: { approved: { type: "noul", noul: 0.8 } } });
		});
		const result = await runtime.classify(jev, context, { fetch });
		expect(result.answers.approved).toEqual({ type: "bool", probability: 0.8 });
	});

	it("keeps OpenRouter's image form when models.json routes OpenRouter through a proxy", async () => {
		const runtime = await createRuntime({ providers: { openrouter: { baseUrl: "https://proxy.example.com/v1" } } });

		const request = await captureImageRequest(runtime, "openrouter", "typesafe/jev-1.14");

		// OpenRouter answers TypeSafe `assets` with 200 but drops the images.
		expect(request.url).toBe("https://proxy.example.com/v1/systemone");
		expect(request.body.state).toEqual([
			{ type: "image_url", image_url: { url: "data:image/png;base64,cG5n" } },
			context.state,
		]);
		expect(request.body).not.toHaveProperty("assets");
		expect(request.headers.has("typesafe-danger-zone-images")).toBe(false);
	});

	it("applies provider compat from models.json to classifier models", async () => {
		const runtime = await createRuntime({
			providers: {
				typesafe: {
					baseUrl: "https://proxy.example.com/v1",
					compat: { imageInput: "state-image-urls", sendImageOptInHeader: false },
				},
			},
		});

		const request = await captureImageRequest(runtime, "typesafe", "jev-latest");

		expect(request.url).toBe("https://proxy.example.com/v1/systemone");
		expect(request.body.state).toEqual([
			{ type: "image_url", image_url: { url: "data:image/png;base64,cG5n" } },
			context.state,
		]);
		expect(request.headers.has("typesafe-danger-zone-images")).toBe(false);
	});

	// #12140
	it("declares a classifier on a custom provider next to a chat model with the same id", async () => {
		const runtime = await createRuntime({
			providers: {
				home: {
					baseUrl: "http://grace:4000/v1",
					api: "openai-completions",
					apiKey: "home-key",
					models: [
						{ id: "gemma4" },
						{ type: "classifier", id: "gemma4", api: "typesafe-system-one", contextWindow: 32768 },
					],
				},
			},
		});
		expect(runtime.getError()).toBeUndefined();
		expect(runtime.getModel("home", "gemma4")?.api).toBe("openai-completions");
		const classifier = runtime.getModelOfType("classifier", "home", "gemma4")!;
		expect(classifier).toMatchObject({ type: "classifier", api: "typesafe-system-one", contextWindow: 32768 });

		// pi-ai's built-in typesafe-system-one implementation serves a provider that has none.
		const requests: Array<{ url: string; authorization: string | null }> = [];
		const result = await runtime.classify(classifier, context, {
			fetch: async (input, init) => {
				requests.push({ url: String(input), authorization: new Headers(init?.headers).get("authorization") });
				return Response.json({ answers: { approved: { type: "noul", noul: 0.8 } } });
			},
		});
		expect(result.errorMessage).toBeUndefined();
		expect(result.answers.approved).toEqual({ type: "bool", probability: 0.8 });
		expect(requests).toEqual([{ url: "http://grace:4000/v1/systemone", authorization: "Bearer home-key" }]);
	});

	// #12140
	it("rejects an entry without type on a classifier API", async () => {
		const runtime = await createRuntime({
			providers: {
				home: {
					baseUrl: "http://grace:4000/v1",
					apiKey: "home-key",
					models: [{ id: "my-jev", api: "typesafe-system-one" }],
				},
			},
		});
		expect(runtime.getError()).toContain('"typesafe-system-one" is a classifier API. Set "type": "classifier".');
	});

	it("replaces a built-in classifier with an entry of the same type and id", async () => {
		const builtIn = (await createRuntime()).getModelOfType("classifier", "typesafe", "jev-latest")!;
		const runtime = await createRuntime({
			providers: {
				typesafe: { models: [{ type: "classifier", id: "jev-latest", name: "Jev (local)", contextWindow: 1000 }] },
			},
		});
		const classifiers = runtime.getModelsOfType("classifier", "typesafe");
		expect(classifiers.filter((model) => model.id === "jev-latest")).toHaveLength(1);
		// api and baseUrl come from the built-in model it replaces.
		expect(classifiers.find((model) => model.id === "jev-latest")).toMatchObject({
			name: "Jev (local)",
			api: builtIn.api,
			baseUrl: builtIn.baseUrl,
			contextWindow: 1000,
		});
	});

	// #11223
	it("applies classifierModelOverrides, including headers", async () => {
		const runtime = await createRuntime({
			providers: {
				typesafe: {
					classifierModelOverrides: {
						"jev-latest": {
							name: "Jev (renamed)",
							contextWindow: 2000,
							inputLimits: { images: { maxPerRequest: 2 } },
							headers: { "X-Classifier": "yes" },
						},
					},
				},
			},
		});
		const jev = runtime.getModelOfType("classifier", "typesafe", "jev-latest")!;
		expect(jev).toMatchObject({ name: "Jev (renamed)", contextWindow: 2000 });
		expect(jev.inputLimits?.images?.maxPerRequest).toBe(2);

		const request = await captureImageRequest(runtime, "typesafe", "jev-latest");
		expect(request.headers.get("x-classifier")).toBe("yes");
	});

	it("applies modelOverrides to chat models only", async () => {
		const runtime = await createRuntime({
			providers: {
				typesafe: { modelOverrides: { "jev-latest": { name: "Chat name", headers: { "X-Chat": "yes" } } } },
			},
		});
		expect(runtime.getModelOfType("classifier", "typesafe", "jev-latest")?.name).not.toBe("Chat name");

		const request = await captureImageRequest(runtime, "typesafe", "jev-latest");
		expect(request.headers.has("x-chat")).toBe(false);
	});

	it("requires api on a new classifier entry and keeps it on a replacing one", async () => {
		const runtime = await createRuntime({
			providers: { typesafe: { models: [{ type: "classifier", id: "jev-next", contextWindow: 1000 }] } },
		});
		expect(runtime.getError()).toContain('no "api" specified. Set it on the classifier model.');
	});

	it("rejects a built-in API of another model type", async () => {
		const runtime = await createRuntime({
			providers: {
				home: {
					baseUrl: "http://grace:4000/v1",
					apiKey: "home-key",
					models: [{ type: "classifier", id: "chatty", api: "openai-completions", contextWindow: 1000 }],
				},
			},
		});
		expect(runtime.getError()).toContain('"openai-completions" is a chat API. Remove "type" or set it to "chat".');
	});

	it("leaves built-in classifier compat alone for provider compat without System One fields", async () => {
		const before = (await createRuntime()).getModelOfType("classifier", "openai", "gpt-6-luna")!;
		const runtime = await createRuntime({ providers: { openai: { compat: { supportsStore: false } } } });
		expect(runtime.getModelOfType("classifier", "openai", "gpt-6-luna")?.compat).toEqual(before.compat);
	});

	it("rejects an extension chat model on a classifier API without its own streamSimple", async () => {
		const runtime = await createRuntime();
		expect(() =>
			runtime.registerProvider("ext-chat", {
				baseUrl: "https://ext.test/v1",
				apiKey: "ext-key",
				api: "typesafe-system-one",
				models: [
					{
						id: "jev",
						name: "Jev",
						reasoning: false,
						input: ["text"],
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
						contextWindow: 1000,
						maxTokens: 100,
					},
				],
			}),
		).toThrow('"typesafe-system-one" is a classifier API. Set "type": "classifier".');
	});

	it("gives classifier models only the System One fields of the provider compat", async () => {
		const runtime = await createRuntime({
			providers: {
				home: {
					baseUrl: "http://grace:4000/v1",
					apiKey: "home-key",
					compat: { supportsStore: false, imageInput: "state-image-urls" },
					models: [{ type: "classifier", id: "jev", api: "typesafe-system-one", contextWindow: 1000 }],
				},
			},
		});
		expect(runtime.getModelOfType("classifier", "home", "jev")?.compat).toEqual({ imageInput: "state-image-urls" });
	});

	it("uses the base provider's classifier implementation only for the APIs it lists", async () => {
		// Cloudflare's own implementation fills in the account ID; pi-ai's generic one would not.
		const runtime = await createRuntime({
			providers: {
				"cloudflare-workers-ai": {
					models: [
						{
							type: "classifier",
							id: "@cf/acme/clef-tuned",
							api: "cloudflare-workers-ai-system-one",
							baseUrl: "https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai",
							contextWindow: 1000,
						},
						{
							type: "classifier",
							id: "jev-direct",
							api: "typesafe-system-one",
							baseUrl: "https://jev.test/v1",
							contextWindow: 1000,
						},
					],
				},
			},
		});
		await runtime.setRuntimeApiKey("cloudflare-workers-ai", "cf-key");
		const urls: string[] = [];
		const fetch = async (input: string | URL | Request) => {
			urls.push(String(input));
			return Response.json({
				answers: { approved: { type: "noul", noul: 0.8 } },
				result: { answers: { approved: { type: "noul", noul: 0.8 } } },
				success: true,
			});
		};
		for (const id of ["@cf/acme/clef-tuned", "jev-direct"]) {
			const model = runtime.getModelOfType("classifier", "cloudflare-workers-ai", id)!;
			const result = await runtime.classify(model, context, { fetch, env: { CLOUDFLARE_ACCOUNT_ID: "acct" } });
			expect(result.errorMessage).toBeUndefined();
		}
		expect(urls).toEqual([
			"https://api.cloudflare.com/client/v4/accounts/acct/ai/run",
			"https://jev.test/v1/systemone",
		]);
	});

	it("reports an unknown classifier API instead of sending it to the base provider", async () => {
		const runtime = await createRuntime({
			providers: {
				typesafe: {
					models: [
						{
							type: "classifier",
							id: "typo",
							api: "openai-decision",
							baseUrl: "https://x.test",
							contextWindow: 1000,
						},
					],
				},
			},
		});
		await runtime.setRuntimeApiKey("typesafe", "secret");
		const fetch = vi.fn(async () => Response.json({}));
		const result = await runtime.classify(runtime.getModelOfType("classifier", "typesafe", "typo")!, context, {
			fetch,
		});
		expect(fetch).not.toHaveBeenCalled();
		expect(result.errorMessage).toContain('has no classifier implementation for "openai-decision"');
	});

	it("lets override headers win over extension model headers", async () => {
		const runtime = await createRuntime({
			providers: { "ext-jev": { classifierModelOverrides: { jev: { headers: { "X-Route": "replacement" } } } } },
		});
		// The extension brings no classifiers map: pi-ai's built-in typesafe-system-one serves the model.
		runtime.registerProvider("ext-jev", {
			baseUrl: "https://ext.test/v1",
			apiKey: "ext-key",
			models: [
				{
					type: "classifier",
					id: "jev",
					name: "Jev",
					api: "typesafe-system-one",
					input: ["text", "image"],
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
					contextWindow: 1000,
					headers: { "X-Route": "original" },
				},
			],
		});

		const request = await captureImageRequest(runtime, "ext-jev", "jev");
		expect(request.url).toBe("https://ext.test/v1/systemone");
		expect(request.headers.get("x-route")).toBe("replacement");
	});
});
