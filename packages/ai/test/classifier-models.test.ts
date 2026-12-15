import { describe, expect, it, vi } from "vitest";
import { InMemoryCredentialStore } from "../src/auth/credential-store.ts";
import { getClassifierApiProvider, getImagesApiProvider } from "../src/compat.ts";
import { createModels, createProvider, getModelType } from "../src/models.ts";
import {
	builtinModels,
	getAllBuiltinModels,
	getBuiltinClassifierModel,
	getBuiltinClassifierModels,
} from "../src/providers/all.ts";
import type {
	Api,
	AssistantImages,
	ClassifierApi,
	ClassifierContext,
	ClassifierModel,
	ClassifierResult,
	Model,
} from "../src/types.ts";
import { AssistantMessageEventStream } from "../src/utils/event-stream.ts";

function classifierModel(provider: string, id: string): ClassifierModel<ClassifierApi> {
	return {
		type: "classifier",
		id,
		name: id,
		api: "test-classifier",
		provider,
		baseUrl: "https://example.test/v1",
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 1000,
	};
}

function chatModel(provider: string, id: string): Model<Api> {
	return {
		id,
		name: id,
		api: "test-chat",
		provider,
		baseUrl: "https://example.test/v1",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 1000,
		maxTokens: 100,
	};
}

const context: ClassifierContext = {
	state: { text: "yes" },
	questions: {
		approved: {
			type: "bool",
			instructions: "Does this express approval?",
			criteria: { true: "Approval", false: "No approval" },
		},
	},
};

describe("Models with classifier models", () => {
	it("lists the classifier and image APIs a created provider implements", () => {
		const result = async (model: ClassifierModel<ClassifierApi>): Promise<ClassifierResult> => ({
			api: model.api,
			provider: model.provider,
			model: model.id,
			answers: {},
			stopReason: "stop",
			timestamp: 0,
		});
		const provider = createProvider({
			id: "lister",
			auth: {},
			models: [],
			classifiers: { "test-classifier": { classify: result }, "unset-classifier": undefined },
		});
		expect(provider.classifierApis).toEqual(["test-classifier"]);
		expect(provider.imageApis).toBeUndefined();

		const painter = createProvider({
			id: "painter",
			auth: {},
			models: [],
			images: {
				"test-images": { generateImages: async () => ({}) as AssistantImages },
				"unset-images": undefined,
			},
		});
		expect(painter.imageApis).toEqual(["test-images"]);
		expect(painter.classifierApis).toBeUndefined();
		expect(painter.chatApis).toBeUndefined();
	});

	it("lists the chat APIs of a created provider: map keys, or a single implementation's creation-time models", async () => {
		const streams = {
			stream: () => new AssistantMessageEventStream(),
			streamSimple: () => new AssistantMessageEventStream(),
		};
		const mapped = createProvider({ id: "mapped", auth: {}, models: [], api: { "test-chat": streams } });
		expect(mapped.chatApis).toEqual(["test-chat"]);

		const single = createProvider({
			id: "single",
			auth: {},
			models: [chatModel("single", "a"), chatModel("single", "b"), classifierModel("single", "c")],
			api: streams,
			fetchModels: async () => [{ ...chatModel("single", "d"), api: "other-chat" }],
		});
		expect(single.chatApis).toEqual(["test-chat"]);
		// A catalog refresh adds models but not apis: the list says what the code was built for.
		await single.refreshModels?.({
			allowNetwork: true,
			signal: new AbortController().signal,
			publish: async (publication) => {
				publication.update?.();
				return true;
			},
		});
		expect(single.getModels().map((model) => model.id)).toContain("d");
		expect(single.chatApis).toEqual(["test-chat"]);
	});

	it("registers every built-in classifier and image API in the compat registries", () => {
		for (const api of [
			"typesafe-system-one",
			"cloudflare-workers-ai-system-one",
			"llama-cpp-classify",
			"openai-decisions",
			"pi-decision",
		]) {
			expect(getClassifierApiProvider(api)?.api, api).toBe(api);
		}
		for (const api of ["openrouter-chat-images", "openrouter-images", "pi-image"]) {
			expect(getImagesApiProvider(api)?.api, api).toBe(api);
		}
	});

	it("keeps chat and classifier entries with the same provider and id separate", async () => {
		const chat = chatModel("test", "shared");
		const classifier = classifierModel("test", "shared");
		const provider = createProvider({
			id: "test",
			auth: { apiKey: { name: "Test", resolve: async () => ({ auth: {} }) } },
			models: [chat, classifier],
			api: {
				"test-chat": {
					stream: () => new AssistantMessageEventStream(),
					streamSimple: () => new AssistantMessageEventStream(),
				},
			},
			classifiers: {
				"test-classifier": {
					classify: async (model): Promise<ClassifierResult> => ({
						api: model.api,
						provider: model.provider,
						model: model.id,
						answers: { approved: { type: "bool", probability: 0.9 } },
						stopReason: "stop",
						timestamp: Date.now(),
					}),
				},
			},
		});
		const models = createModels();
		models.setProvider(provider);

		const listedChat = models.getModel("test", "shared");
		expect(listedChat && getModelType(listedChat)).toBe("chat");
		expect(models.getModelOfType("classifier", "test", "shared")?.type).toBe("classifier");
		expect(models.getModelsOfType("classifier")).toEqual([classifier]);
		expect(models.getAllModels()).toHaveLength(2);
		expect(await models.getAvailableOfType("classifier")).toEqual([classifier]);
		expect((await models.classify(classifier, context)).answers.approved).toEqual({
			type: "bool",
			probability: 0.9,
		});
	});

	it("rejects chat models at the classifier entry point at runtime", async () => {
		const chat = chatModel("test", "chat");
		const models = createModels();
		models.setProvider(
			createProvider({
				id: "test",
				auth: { apiKey: { name: "Test", resolve: async () => ({ auth: {} }) } },
				models: [chat],
				api: {
					stream: () => new AssistantMessageEventStream(),
					streamSimple: () => new AssistantMessageEventStream(),
				},
			}),
		);

		const result = await models.classify(chat as unknown as ClassifierModel<ClassifierApi>, context);
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("is not a classifier model");
	});

	it("exposes Jev only through classifier catalog accessors", () => {
		const jev = getBuiltinClassifierModel("typesafe", "jev-latest");
		expect(jev).toMatchObject({
			type: "classifier",
			api: "typesafe-system-one",
			provider: "typesafe",
			contextWindow: 64000,
		});
		expect(getBuiltinClassifierModels("typesafe")).toEqual([jev]);
		expect(getAllBuiltinModels("typesafe")).toEqual([jev]);

		const models = builtinModels();
		expect(models.getModel("typesafe", "jev-latest")).toBeUndefined();
		expect(models.getModelOfType("classifier", "typesafe", "jev-latest")).toEqual(jev);
	});

	it.each([
		["vercel-ai-gateway", "typesafe-ai/jev", "https://ai-gateway.vercel.sh/typesafe/v1/systemone"],
		["opencode", "jev-1.13", "https://opencode.ai/inference/systemone/v1/systemone"],
		["opencode-go", "jev-1.14", "https://opencode.ai/inference/go/systemone/v1/systemone"],
		// #12712
		["baseten", "decision-models/baseten-elephant-9b-latest", "https://inference.baseten.co/v1/systemone"],
	])("routes %s %s to its TypeSafe-compatible endpoint", async (provider, id, url) => {
		const models = builtinModels();
		const jev = models.getModelOfType("classifier", provider, id);
		if (!jev) throw new Error(`missing ${provider} classifier ${id}`);
		expect(jev.api).toBe("typesafe-system-one");
		expect(models.getModel(provider, id)).toBeUndefined();

		const requests: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
		const result = await models.classify(jev, context, {
			apiKey: "secret",
			fetch: async (input, init) => {
				requests.push({
					url: String(input),
					body: JSON.parse(String(init?.body)) as Record<string, unknown>,
					authorization: new Headers(init?.headers).get("authorization"),
				});
				return Response.json({ model: id, answers: { approved: { type: "noul", noul: 0.8 } } });
			},
		});

		expect(requests).toEqual([
			{
				url,
				body: expect.objectContaining({ model: id, state: context.state }),
				authorization: "Bearer secret",
			},
		]);
		expect(result.stopReason).toBe("stop");
		expect(result.answers.approved).toEqual({ type: "bool", probability: 0.8 });
	});

	it("rejects images for classifier models without image input before calling the provider", async () => {
		const classifier = classifierModel("test", "text-only");
		const classify = vi.fn(
			async (): Promise<ClassifierResult> => ({
				api: classifier.api,
				provider: classifier.provider,
				model: classifier.id,
				answers: {},
				stopReason: "stop",
				timestamp: Date.now(),
			}),
		);
		const models = createModels();
		models.setProvider(
			createProvider({
				id: "test",
				auth: { apiKey: { name: "Test", resolve: async () => ({ auth: {} }) } },
				models: [classifier],
				classifiers: { "test-classifier": { classify } },
			}),
		);

		const result = await models.classify(classifier, {
			...context,
			images: [{ type: "image", data: "aW1hZ2U=", mimeType: "image/png" }],
		});
		const withoutImages = await models.classify(classifier, { ...context, images: [] });

		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toBe("Model test/text-only does not accept image input");
		expect(withoutImages.stopReason).toBe("stop");
		expect(classify).toHaveBeenCalledOnce();
	});

	it("routes OpenAI GPT-6 Luna through the Decisions API with images", async () => {
		const models = builtinModels();
		const luna = models.getModelOfType("classifier", "openai", "gpt-6-luna");
		if (!luna) throw new Error("missing OpenAI Decisions model");
		expect(luna).toMatchObject({ api: "openai-decisions", input: ["text", "image"], contextWindow: 922000 });
		// The chat entry with the same id stays separate.
		expect(models.getModel("openai", "gpt-6-luna")?.api).toBe("openai-responses");

		const urls: string[] = [];
		const result = await models.classify(
			luna,
			{ ...context, images: [{ type: "image", data: "aW1hZ2U=", mimeType: "image/png" }] },
			{
				apiKey: "secret",
				fetch: async (input) => {
					urls.push(String(input));
					return Response.json({ answers: [{ type: "predicate", name: "approved", probability: 0.8 }] });
				},
			},
		);

		expect(urls).toEqual(["https://api.openai.com/v1/decisions"]);
		expect(result.stopReason).toBe("stop");
		expect(result.answers.approved).toEqual({ type: "bool", probability: 0.8 });
	});

	it("lists OpenAI Decisions models only for API key credentials", async () => {
		const apiKeyStore = new InMemoryCredentialStore();
		await apiKeyStore.modify("openai", async () => ({ type: "api_key", key: "secret" }));
		const oauthStore = new InMemoryCredentialStore();
		await oauthStore.modify("openai", async () => ({
			type: "oauth",
			access: "access",
			refresh: "refresh",
			expires: Date.now() + 3_600_000,
		}));

		const withApiKey = builtinModels({ credentials: apiKeyStore });
		const withOAuth = builtinModels({ credentials: oauthStore });

		expect((await withApiKey.getAvailableOfType("classifier", "openai")).map((model) => model.id)).toEqual([
			"gpt-6-luna",
		]);
		expect(await withOAuth.getAvailableOfType("classifier", "openai")).toEqual([]);
		// Chat models stay available with ChatGPT OAuth.
		expect((await withOAuth.getAvailable("openai")).some((model) => model.id === "gpt-6-luna")).toBe(true);
	});

	it("routes GitHub Copilot Microsoft-Decision-1 to the account's /v1/systemone endpoint", async () => {
		const credentials = new InMemoryCredentialStore();
		await credentials.modify("github-copilot", async () => ({
			type: "oauth",
			access: "tid=test;exp=9999999999;proxy-ep=proxy.enterprise.githubcopilot.com;",
			refresh: "refresh",
			expires: Date.now() + 3_600_000,
			availableModelIds: ["gpt-6-luna"],
			availableClassifierModelIds: ["microsoft-decision-1"],
		}));
		const models = builtinModels({ credentials });
		const decision = models.getModelOfType("classifier", "github-copilot", "microsoft-decision-1");
		if (!decision) throw new Error("missing GitHub Copilot decision model");
		expect(decision).toMatchObject({
			api: "typesafe-system-one",
			baseUrl: "https://api.individual.githubcopilot.com",
			input: ["text"],
			contextWindow: 32768,
		});
		expect(models.getModel("github-copilot", "microsoft-decision-1")).toBeUndefined();
		expect(await models.getAvailableOfType("classifier", "github-copilot")).toEqual([decision]);

		const requests: Array<{ url: string; headers: Headers }> = [];
		const result = await models.classify(decision, context, {
			fetch: async (input, init) => {
				requests.push({ url: String(input), headers: new Headers(init?.headers) });
				return Response.json({ answers: { approved: { type: "noul", noul: 0.8 } } });
			},
		});

		expect(requests.map((request) => request.url)).toEqual(["https://api.enterprise.githubcopilot.com/v1/systemone"]);
		expect(requests[0].headers.get("authorization")).toBe(
			"Bearer tid=test;exp=9999999999;proxy-ep=proxy.enterprise.githubcopilot.com;",
		);
		// Copilot rejects requests without an editor version.
		expect(requests[0].headers.get("editor-version")).toBeTruthy();
		expect(requests[0].headers.get("copilot-integration-id")).toBe("vscode-chat");
		expect(result.stopReason).toBe("stop");
		expect(result.answers.approved).toEqual({ type: "bool", probability: 0.8 });
	});

	// #12395
	it("routes GitHub Copilot GPT-6 Luna Decisions to the account's /v1/decisions endpoint with images", async () => {
		const credentials = new InMemoryCredentialStore();
		await credentials.modify("github-copilot", async () => ({
			type: "oauth",
			access: "tid=test;exp=9999999999;proxy-ep=proxy.business.githubcopilot.com;",
			refresh: "refresh",
			expires: Date.now() + 3_600_000,
			availableModelIds: ["gpt-6-luna"],
			availableClassifierModelIds: ["gpt-6-luna-decisions"],
		}));
		const models = builtinModels({ credentials });
		const luna = models.getModelOfType("classifier", "github-copilot", "gpt-6-luna-decisions");
		if (!luna) throw new Error("missing GitHub Copilot GPT-6 Luna Decisions model");
		expect(luna).toMatchObject({ api: "openai-decisions", input: ["text", "image"], contextWindow: 872000 });
		// Microsoft-Decision-1 is not in this account's catalog.
		expect(await models.getAvailableOfType("classifier", "github-copilot")).toEqual([luna]);
		expect((await models.getAvailable("github-copilot")).map((model) => model.id)).toEqual(["gpt-6-luna"]);

		const requests: Array<{ url: string; headers: Headers }> = [];
		const result = await models.classify(
			luna,
			{ ...context, images: [{ type: "image", data: "aW1hZ2U=", mimeType: "image/png" }] },
			{
				fetch: async (input, init) => {
					requests.push({ url: String(input), headers: new Headers(init?.headers) });
					return Response.json({ answers: [{ type: "predicate", name: "approved", probability: 0.8 }] });
				},
			},
		);

		expect(requests.map((request) => request.url)).toEqual(["https://api.business.githubcopilot.com/v1/decisions"]);
		expect(requests[0].headers.get("authorization")).toBe(
			"Bearer tid=test;exp=9999999999;proxy-ep=proxy.business.githubcopilot.com;",
		);
		expect(requests[0].headers.get("copilot-integration-id")).toBe("vscode-chat");
		expect(result.stopReason).toBe("stop");
		expect(result.answers.approved).toEqual({ type: "bool", probability: 0.8 });
	});

	it("lists every GitHub Copilot classifier for credentials without a recorded classifier catalog", async () => {
		const credentials = new InMemoryCredentialStore();
		await credentials.modify("github-copilot", async () => ({
			type: "oauth",
			access: "tid=test;exp=9999999999;proxy-ep=proxy.individual.githubcopilot.com;",
			refresh: "refresh",
			expires: Date.now() + 3_600_000,
			availableModelIds: ["gpt-6-luna"],
		}));
		const models = builtinModels({ credentials });
		expect((await models.getAvailableOfType("classifier", "github-copilot")).map((model) => model.id).sort()).toEqual(
			["gpt-6-luna-decisions", "microsoft-decision-1"],
		);
		expect((await models.getAvailable("github-copilot")).map((model) => model.id)).toEqual(["gpt-6-luna"]);
	});

	it("adds the System One version prefix to the GitHub Copilot catalog base URL", async () => {
		const models = builtinModels();
		const decision = models.getModelOfType("classifier", "github-copilot", "microsoft-decision-1");
		if (!decision) throw new Error("missing GitHub Copilot decision model");
		const urls: string[] = [];
		await models.classify(decision, context, {
			apiKey: "secret",
			fetch: async (input) => {
				urls.push(String(input));
				return Response.json({ answers: { approved: { type: "noul", noul: 0.8 } } });
			},
		});
		expect(urls).toEqual(["https://api.individual.githubcopilot.com/v1/systemone"]);
	});

	it("routes OpenRouter classifier models through the System One API", () => {
		const models = builtinModels();
		for (const model of getBuiltinClassifierModels("openrouter")) {
			expect(model).toMatchObject({
				api: "typesafe-system-one",
				baseUrl: "https://openrouter.ai/api/v1",
				// Explicit, so images keep OpenRouter's form when the baseUrl is overridden.
				compat: { imageInput: "state-image-urls", sendImageOptInHeader: false },
			});
			expect(models.getModel("openrouter", model.id)).toBeUndefined();
			expect(models.getModelOfType("classifier", "openrouter", model.id)).toEqual(model);
		}
	});
});
