import { once } from "node:events";
import { createServer, type RequestListener, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
	type AuthContext,
	type AuthPrompt,
	type Model,
	type ModelsPublication,
	type ModelsStoreEntry,
	normalizeContext,
} from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEventBus } from "../src/core/event-bus.ts";
import { createExtensionRuntime, loadExtensionFromFactory } from "../src/core/extensions/loader.ts";
import { LlamaClient, type LlamaProgress, normalizeLlamaServerUrl } from "../src/extensions/llama/client.ts";
import { findHuggingFaceToken, HuggingFaceClient } from "../src/extensions/llama/huggingface.ts";
import llamaExtension from "../src/extensions/llama/index.ts";
import { createLlamaProvider, LLAMA_PROVIDER_ID } from "../src/extensions/llama/provider.ts";
import { routerCatalog } from "./fixtures/llama-router-catalog.ts";

const servers: Server[] = [];

async function listen(handler: RequestListener): Promise<{ server: Server; url: string }> {
	const server = createServer(handler);
	servers.push(server);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address() as AddressInfo;
	return { server, url: `http://127.0.0.1:${address.port}` };
}

function json(response: ServerResponse, value: unknown): void {
	response.writeHead(200, { "Content-Type": "application/json" });
	response.end(JSON.stringify(value));
}

afterEach(async () => {
	vi.unstubAllEnvs();
	await Promise.all(
		servers.splice(0).map(
			(server) =>
				new Promise<void>((resolve) => {
					server.close(() => resolve());
					server.closeAllConnections();
				}),
		),
	);
});

describe("llama.cpp extension", () => {
	it("registers a native provider and /llama command", async () => {
		const runtime = createExtensionRuntime();
		const extension = await loadExtensionFromFactory(
			llamaExtension,
			process.cwd(),
			createEventBus(),
			runtime,
			"builtin:llama.cpp",
		);

		expect(extension.commands.get("llama")?.description).toBe("Manage llama.cpp router models");
		expect(runtime.pendingNativeProviderRegistrations.map((entry) => entry.provider.id)).toEqual([LLAMA_PROVIDER_ID]);
	});

	it("normalizes management and inference URLs", () => {
		expect(normalizeLlamaServerUrl("http://127.0.0.1:9931/v1/")).toBe("http://127.0.0.1:9931");
		expect(normalizeLlamaServerUrl("https://example.com/prefix/v1")).toBe("https://example.com/prefix");
		expect(() => normalizeLlamaServerUrl("file:///tmp/llama")).toThrow("http or https");
	});

	// #11745: a refused connection showed only "fetch failed"
	it("names the server and the cause when it cannot be reached", async () => {
		const server = createServer();
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		const port = (server.address() as AddressInfo).port;
		await new Promise<void>((resolve) => server.close(() => resolve()));

		await expect(new LlamaClient(`http://127.0.0.1:${port}`).list()).rejects.toThrow(
			`Could not reach llama.cpp server at http://127.0.0.1:${port}: connect ECONNREFUSED 127.0.0.1:${port}`,
		);
	});

	it("exposes loaded and sleeping models with router metadata", () => {
		const controller = createLlamaProvider();
		controller.setCatalog(
			[
				{
					id: "loaded",
					status: { value: "loaded", args: ["llama-server", "--n-gpu-layers", "999"] },
					architecture: { input_modalities: ["text", "image"] },
					meta: { n_ctx: 65536, n_ctx_train: 131072 },
				},
				{ id: "sleeping", status: { value: "sleeping" } },
				{ id: "unloaded", status: { value: "unloaded" } },
				{ id: "loading", status: { value: "loading" } },
			],
			"http://localhost:9931",
		);

		expect(controller.provider.getModels()).toEqual([
			expect.objectContaining({
				id: "loaded",
				baseUrl: "http://localhost:9931/v1",
				contextWindow: 65536,
				maxTokens: 65536,
				input: ["text", "image"],
			}),
			expect.objectContaining({
				id: "sleeping",
				baseUrl: "http://localhost:9931/v1",
			}),
		]);
	});

	it("lists loaded models first, then by rank and ID, with each model's rank and label", () => {
		const controller = createLlamaProvider();
		controller.setCatalog(routerCatalog, "http://localhost:9931", { routerAutoload: true });

		const listed = controller.provider.getModels().map((model) => [model.id, model.rank, model.label]);
		expect(listed).toEqual([
			["gemma-3-12b", 0, "preset"],
			["bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M", 1, "hf cache"],
			["my-finetune", 0, "models-dir"],
			["qwen3.8-27b", 0, "preset"],
			["ggml-org/gemma-3-12b-it-GGUF:Q4_K_M", 2, "hf cache · same repo as gemma-3-12b"],
			["ggml-org/gemma-3-12b-it-GGUF:Q8_0", 2, "hf cache · same repo as gemma-3-12b"],
			["unsloth/Qwen3.8-27B-GGUF:Q4_K_M", 2, "hf cache · same repo as qwen3.8-27b"],
			["z-lab/Qwen3.8-27B-DFlash2-GGUF:Q4_K_M", 3, "hf cache · draft for qwen3.8-27b"],
		]);
		const classifiers = controller.provider.getAllModels?.().filter((model) => model.type === "classifier");
		expect(classifiers?.map((model) => [model.id, model.rank, model.label])).toEqual(listed);
	});

	it("keeps labelling the repos of a preset that is not selectable", () => {
		const controller = createLlamaProvider();
		// Without router autoload, the unloaded preset is not listed, but its loaded draft is still its draft.
		controller.setCatalog(
			routerCatalog.map((model) =>
				model.id === "z-lab/Qwen3.8-27B-DFlash2-GGUF:Q4_K_M" ? { ...model, status: { value: "loaded" } } : model,
			),
			"http://localhost:9931",
		);

		expect(controller.provider.getModels().map((model) => [model.id, model.label])).toEqual([
			["gemma-3-12b", "preset"],
			["bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M", "hf cache"],
			["z-lab/Qwen3.8-27B-DFlash2-GGUF:Q4_K_M", "hf cache · draft for qwen3.8-27b"],
		]);
	});

	it("uses the trained context length the router reports for unloaded models", () => {
		const controller = createLlamaProvider();
		// Matches llama.cpp's GET /models: unloaded models carry `context_length`, not `meta`.
		controller.setCatalog(
			[
				{ id: "trained", status: { value: "unloaded" }, source: "preset", context_length: 32768 },
				{
					id: "configured",
					status: { value: "unloaded", args: ["llama-server", "--ctx-size", "16384"] },
					source: "preset",
					context_length: 32768,
				},
				{ id: "unknown", status: { value: "unloaded" }, source: "preset" },
			],
			"http://localhost:9931",
			{ routerAutoload: true },
		);

		expect(controller.provider.getModels().map((model) => [model.id, model.contextWindow])).toEqual([
			["configured", 16384],
			["trained", 32768],
			["unknown", 128000],
		]);
	});

	// Regression test for #9528.
	it("discovers chat-template thinking support for loaded models", async () => {
		let propsRequests = 0;
		const { url } = await listen((request, response) => {
			if (request.url === "/models") {
				json(response, {
					data: [{ id: "qwen", status: { value: "loaded" }, meta: { n_ctx: 32768 } }],
				});
				return;
			}
			const requestUrl = new URL(request.url ?? "", "http://localhost");
			if (requestUrl.pathname === "/props") {
				propsRequests++;
				expect(requestUrl.searchParams.get("model")).toBe("qwen");
				expect(requestUrl.searchParams.get("autoload")).toBe("false");
				json(response, { chat_template: "{% if enable_thinking %}think{% endif %}" });
				return;
			}
			response.writeHead(404).end();
		});

		const controller = createLlamaProvider();
		await controller.provider.refreshModels?.({
			credential: { type: "api_key", key: "local", env: { LLAMA_BASE_URL: url } },
			stored: undefined,
			publish: async (publication) => {
				publication.update?.();
				return true;
			},
			allowNetwork: true,
			signal: new AbortController().signal,
		});

		expect(propsRequests).toBe(1);
		expect(controller.provider.getModels()).toEqual([
			expect.objectContaining({
				id: "qwen",
				reasoning: true,
				thinkingLevelMap: {
					off: "off",
					minimal: null,
					low: null,
					medium: "medium",
					high: null,
					xhigh: null,
				},
				compat: expect.objectContaining({ thinkingFormat: "qwen-chat-template" }),
			}),
		]);
	});

	describe("thinking support", () => {
		const credentialFor = (url: string) => ({ type: "api_key" as const, key: "local", env: { LLAMA_BASE_URL: url } });

		async function refresh(
			controller: ReturnType<typeof createLlamaProvider>,
			url: string,
			stored?: ModelsStoreEntry,
		): Promise<ModelsStoreEntry | undefined> {
			let persisted: ModelsStoreEntry | undefined;
			await controller.provider.refreshModels?.({
				credential: credentialFor(url),
				stored,
				publish: async (publication) => {
					if (publication.persist) persisted = structuredClone(publication.persist);
					publication.update?.();
					return true;
				},
				allowNetwork: true,
				signal: new AbortController().signal,
			});
			return persisted;
		}

		// Qwen3.8 reports these levels (ggml-org/llama.cpp#31271).
		const qwenProps = {
			chat_template: "{% if enable_thinking %}{{ reasoning_effort }}{% endif %}",
			chat_template_caps: { supports_reasoning_effort: true, reasoning_effort_levels: ["low", "medium", "xhigh"] },
		};
		const gradedThinking = {
			reasoning: true,
			thinkingLevelMap: { minimal: null, low: "low", medium: "medium", high: null, xhigh: "xhigh", max: null },
			compat: expect.objectContaining({
				thinkingFormat: "chat-template",
				chatTemplateKwargs: {
					enable_thinking: { $var: "thinking.enabled" },
					reasoning_effort: { $var: "thinking.effort" },
				},
			}),
		};

		/** Refreshes against a server whose model `qwen` reports `props`, and returns the request bodies for each level. */
		async function requestsFor(
			props: object,
			levels: ReadonlyArray<"low" | "medium" | undefined>,
		): Promise<{ model: Model<"openai-completions">; bodies: Array<Record<string, unknown>> }> {
			const bodies: Array<Record<string, unknown>> = [];
			const { url } = await listen((request, response) => {
				let body = "";
				request.on("data", (chunk) => {
					body += chunk;
				});
				request.on("end", () => {
					if (request.url === "/models") {
						json(response, { data: [{ id: "qwen", status: { value: "loaded" }, meta: { n_ctx: 32768 } }] });
						return;
					}
					if (request.url === "/props?model=qwen&autoload=false") {
						json(response, props);
						return;
					}
					if (request.url === "/v1/chat/completions") {
						bodies.push(JSON.parse(body) as Record<string, unknown>);
						response.writeHead(200, { "Content-Type": "text/event-stream" });
						response.end(
							'data: {"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
						);
						return;
					}
					response.writeHead(404).end();
				});
			});

			const controller = createLlamaProvider();
			await refresh(controller, url);
			const [model] = controller.provider.getModels();
			if (!model) throw new Error("missing model");

			const context = normalizeContext({ messages: [{ role: "user", content: "hi", timestamp: 0 }] });
			for (const reasoning of levels) {
				const result = await controller.provider
					.streamSimple(model, context, { apiKey: "local", reasoning })
					.result();
				expect(result.errorMessage).toBeUndefined();
			}
			return { model, bodies };
		}

		// #10702: graded templates were limited to off and medium, and medium never reached the template
		it("offers the effort levels the chat template reports and sends them with enable_thinking", async () => {
			const { model, bodies } = await requestsFor(qwenProps, ["medium", undefined]);

			expect(model).toEqual(expect.objectContaining({ id: "qwen", ...gradedThinking }));
			// enable_thinking is explicit, like llama-ui sends it: a top-level reasoning_effort cannot turn
			// thinking on where the server or preset sets `reasoning = off`.
			expect(bodies.map((body) => [body.reasoning_effort, body.chat_template_kwargs])).toEqual([
				[undefined, { enable_thinking: true, reasoning_effort: "medium" }],
				[undefined, { enable_thinking: false }],
			]);
		});

		it("sends reasoning_effort none for off only when the template renders none as a level", async () => {
			const { model, bodies } = await requestsFor(
				{
					chat_template: "{{ reasoning_effort }}",
					chat_template_caps: {
						supports_reasoning_effort: true,
						reasoning_effort_levels: ["none", "low", "high"],
					},
				},
				["low", undefined],
			);

			expect(model).toEqual(
				expect.objectContaining({
					thinkingLevelMap: {
						off: "none",
						minimal: null,
						low: "low",
						medium: null,
						high: "high",
						xhigh: null,
						max: null,
					},
				}),
			);
			expect(bodies.map((body) => body.chat_template_kwargs)).toEqual([
				{ enable_thinking: true, reasoning_effort: "low" },
				{ enable_thinking: false, reasoning_effort: "none" },
			]);
		});

		it("keeps on and off for enable_thinking templates that report no effort level", async () => {
			const { url } = await listen((request, response) => {
				if (request.url === "/models") {
					json(response, { data: [{ id: "hybrid", status: { value: "loaded" }, meta: { n_ctx: 32768 } }] });
					return;
				}
				if (request.url === "/props?model=hybrid&autoload=false") {
					// "none" alone is no level Pi can offer.
					json(response, {
						chat_template: "{% if enable_thinking %}think{% endif %}",
						chat_template_caps: { supports_reasoning_effort: true, reasoning_effort_levels: ["none"] },
					});
					return;
				}
				response.writeHead(404).end();
			});

			const controller = createLlamaProvider();
			await refresh(controller, url);
			expect(controller.provider.getModels()).toEqual([
				expect.objectContaining({
					id: "hybrid",
					reasoning: true,
					thinkingLevelMap: { off: "off", minimal: null, low: null, medium: "medium", high: null, xhigh: null },
					compat: expect.objectContaining({
						supportsReasoningEffort: false,
						thinkingFormat: "qwen-chat-template",
					}),
				}),
			]);
		});

		// #10702: sleeping models lost thinking support
		it("reads the chat template of sleeping models", async () => {
			const propsModels: string[] = [];
			const { url } = await listen((request, response) => {
				const requestUrl = new URL(request.url ?? "", "http://localhost");
				if (requestUrl.pathname === "/models") {
					json(response, { data: [{ id: "qwen", status: { value: "sleeping" } }] });
					return;
				}
				if (requestUrl.pathname === "/props") {
					propsModels.push(requestUrl.searchParams.get("model") ?? "");
					json(response, { ...qwenProps, is_sleeping: true });
					return;
				}
				response.writeHead(404).end();
			});

			const controller = createLlamaProvider();
			await refresh(controller, url);
			expect(propsModels).toEqual(["qwen"]);
			expect(controller.provider.getModels()).toEqual([expect.objectContaining({ id: "qwen", ...gradedThinking })]);
		});

		// #10702: unloading a model dropped its thinking support from the catalog
		it("keeps the thinking support of models that were unloaded since a refresh saw them run", async () => {
			let loaded = true;
			const { url } = await listen((request, response) => {
				if (request.url === "/models") {
					json(response, {
						data: [
							{ id: "qwen", status: { value: loaded ? "loaded" : "unloaded" }, source: "preset" },
							{ id: "never-loaded", status: { value: "unloaded" }, source: "preset" },
						],
					});
					return;
				}
				if (request.url === "/props") {
					json(response, { role: "router", models_autoload: true });
					return;
				}
				if (loaded && request.url === "/props?model=qwen&autoload=false") {
					json(response, qwenProps);
					return;
				}
				response.writeHead(404).end();
			});

			const stored = await refresh(createLlamaProvider(), url);
			loaded = false;
			const controller = createLlamaProvider();
			const persisted = await refresh(controller, url, stored);

			const chatModels = (entry: ModelsStoreEntry | undefined) =>
				entry?.models.filter((model) => model.api === "openai-completions");
			for (const models of [controller.provider.getModels(), chatModels(persisted)]) {
				expect(models).toEqual([
					expect.objectContaining({ id: "never-loaded", reasoning: false }),
					expect.objectContaining({ id: "qwen", ...gradedThinking }),
				]);
			}
		});
	});

	it("persists and restores selectable models for cache-only startup refreshes", async () => {
		let cachedEntry: ModelsStoreEntry | undefined;
		const { url } = await listen((request, response) => {
			if (request.url === "/models") {
				json(response, {
					data: [
						{ id: "loaded", status: { value: "loaded" }, meta: { n_ctx: 32768 } },
						{ id: "sleeping", status: { value: "sleeping" }, meta: { n_ctx: 32768 } },
						{ id: "unloaded", status: { value: "unloaded" } },
					],
				});
				return;
			}
			if (
				request.url === "/props?model=loaded&autoload=false" ||
				request.url === "/props?model=sleeping&autoload=false"
			) {
				json(response, {});
				return;
			}
			response.writeHead(404).end();
		});

		const publish = async (publication: ModelsPublication): Promise<boolean> => {
			if (publication.persist === null) cachedEntry = undefined;
			else if (publication.persist !== undefined) cachedEntry = structuredClone(publication.persist);
			publication.update?.();
			return true;
		};
		const first = createLlamaProvider();
		await first.provider.refreshModels?.({
			credential: { type: "api_key", key: "local", env: { LLAMA_BASE_URL: url } },
			stored: cachedEntry,
			publish,
			allowNetwork: true,
			signal: new AbortController().signal,
		});
		expect(first.provider.getModels().map((model) => model.id)).toEqual(["loaded", "sleeping"]);
		expect(cachedEntry?.models.map((model) => [model.id, model.api])).toEqual([
			["loaded", "openai-completions"],
			["sleeping", "openai-completions"],
			["loaded", "llama-cpp-classify"],
			["sleeping", "llama-cpp-classify"],
		]);

		const second = createLlamaProvider();
		await second.provider.refreshModels?.({
			credential: { type: "api_key", key: "local", env: { LLAMA_BASE_URL: url } },
			stored: cachedEntry,
			publish,
			allowNetwork: false,
			signal: new AbortController().signal,
		});
		expect(second.provider.getModels()).toEqual([
			expect.objectContaining({ id: "loaded", baseUrl: `${url}/v1`, contextWindow: 32768 }),
			expect.objectContaining({ id: "sleeping", baseUrl: `${url}/v1`, contextWindow: 32768 }),
		]);
		expect(second.provider.getAllModels?.().filter((model) => model.type === "classifier")).toEqual([
			expect.objectContaining({ id: "loaded", api: "llama-cpp-classify", baseUrl: url, contextWindow: 32768 }),
			expect.objectContaining({ id: "sleeping", api: "llama-cpp-classify", baseUrl: url, contextWindow: 32768 }),
		]);
	});

	it("preserves cached llama.cpp context for unloaded autoload presets", async () => {
		let cachedEntry: ModelsStoreEntry | undefined;
		let loaded = true;
		let unloadedArgs: string[] | undefined;
		const { url } = await listen((request, response) => {
			if (request.url === "/models") {
				json(response, {
					data: [
						loaded
							? {
									id: "qwen",
									status: { value: "loaded" },
									source: "preset",
									meta: { n_ctx: 65536, n_ctx_train: 128000 },
								}
							: {
									id: "qwen",
									status: { value: "unloaded", ...(unloadedArgs && { args: unloadedArgs }) },
									source: "preset",
									context_length: 128000,
								},
					],
				});
				return;
			}
			if (request.url === "/props?model=qwen&autoload=false") {
				json(response, {});
				return;
			}
			if (request.url === "/props") {
				json(response, { role: "router", models_autoload: true });
				return;
			}
			response.writeHead(404).end();
		});

		const publish = async (publication: ModelsPublication): Promise<boolean> => {
			if (publication.persist === null) cachedEntry = undefined;
			else if (publication.persist !== undefined) cachedEntry = structuredClone(publication.persist);
			publication.update?.();
			return true;
		};
		const storedContextWindows = () =>
			cachedEntry?.models.map((model) => ("contextWindow" in model ? model.contextWindow : undefined));
		const credential = { type: "api_key" as const, key: "local", env: { LLAMA_BASE_URL: url } };

		const first = createLlamaProvider();
		await first.provider.refreshModels?.({
			credential,
			stored: cachedEntry,
			publish,
			allowNetwork: true,
			signal: new AbortController().signal,
		});
		expect(storedContextWindows()).toEqual([65536, 65536]);

		loaded = false;
		const second = createLlamaProvider();
		await second.provider.refreshModels?.({
			credential,
			stored: cachedEntry,
			publish,
			allowNetwork: true,
			signal: new AbortController().signal,
		});
		expect(second.provider.getModels()).toEqual([expect.objectContaining({ id: "qwen", contextWindow: 65536 })]);
		expect(storedContextWindows()).toEqual([65536, 65536]);

		unloadedArgs = ["llama-server", "--ctx-size", "32768"];
		await second.provider.refreshModels?.({
			credential,
			stored: cachedEntry,
			publish,
			allowNetwork: true,
			signal: new AbortController().signal,
		});
		expect(storedContextWindows()).toEqual([32768, 32768]);
	});

	it("exposes unloaded models when router autoload is enabled", async () => {
		let propsRequests = 0;
		const { url } = await listen((request, response) => {
			expect(request.headers.authorization).toBe("Bearer local");
			if (request.url === "/models") {
				json(response, {
					data: [
						{ id: "preset", status: { value: "unloaded" }, source: "preset", meta: { n_ctx: 65536 } },
						{ id: "failed-preset", status: { value: "unloaded", failed: true }, source: "preset" },
						{ id: "cache", status: { value: "unloaded" }, source: "cache" },
						{ id: "models-dir", status: { value: "unloaded" }, source: "models_dir" },
					],
				});
				return;
			}
			if (request.url === "/props") {
				propsRequests++;
				json(response, { role: "router", models_autoload: true });
				return;
			}
			response.writeHead(404).end();
		});

		let cachedEntry: ModelsStoreEntry | undefined;
		const controller = createLlamaProvider();
		await controller.provider.refreshModels?.({
			credential: { type: "api_key", key: "local", env: { LLAMA_BASE_URL: url } },
			stored: undefined,
			publish: async (publication) => {
				if (publication.persist !== undefined && publication.persist !== null) {
					cachedEntry = structuredClone(publication.persist);
				}
				publication.update?.();
				return true;
			},
			allowNetwork: true,
			signal: new AbortController().signal,
		});

		expect(propsRequests).toBe(1);
		expect(controller.provider.getModels().map((model) => model.id)).toEqual(["models-dir", "preset", "cache"]);
		expect(cachedEntry?.models.map((model) => [model.id, model.api])).toEqual([
			["models-dir", "openai-completions"],
			["preset", "openai-completions"],
			["cache", "openai-completions"],
			["models-dir", "llama-cpp-classify"],
			["preset", "llama-cpp-classify"],
			["cache", "llama-cpp-classify"],
		]);
	});

	it("classifies with selectable models through llama-server", async () => {
		const paths: string[] = [];
		const { url } = await listen((request, response) => {
			let body = "";
			request.on("data", (chunk) => {
				body += chunk;
			});
			request.on("end", () => {
				paths.push(request.url ?? "");
				const payload = JSON.parse(body) as { model: string; content?: string };
				expect(payload.model).toBe("qwen");
				if (request.url === "/tokenize") {
					json(response, { tokens: [...(payload.content ?? "")].map((char) => char.codePointAt(0)) });
				} else if (request.url === "/apply-template") {
					json(response, { prompt: "<|im_start|>assistant\n" });
				} else if (request.url === "/completion") {
					json(response, {
						completion_probabilities: [
							{
								top_logprobs: [
									{ id: 66, token: "B", logprob: -0.1 },
									{ id: 65, token: "A", logprob: -2.4 },
								],
							},
						],
					});
				} else {
					response.writeHead(404).end();
				}
			});
		});

		const controller = createLlamaProvider();
		controller.setCatalog([{ id: "qwen", status: { value: "loaded" } }], url);
		const classifier = controller.provider.getAllModels?.().find((model) => model.type === "classifier");
		if (classifier?.type !== "classifier") throw new Error("missing classifier model");

		// Provider auth resolves the OpenAI-compatible /v1 URL, which replaces the model's base URL.
		const result = await controller.provider.classify!(
			{ ...classifier, baseUrl: `${url}/v1` },
			{
				state: { message: "The build is red again." },
				questions: {
					kind: { type: "choice", instructions: "What is this about?", criteria: { billing: "", ci: "" } },
				},
			},
			{ apiKey: "local" },
		);

		expect(result.errorMessage).toBeUndefined();
		expect(result.answers.kind).toMatchObject({ type: "choice", choice: "ci" });
		expect(paths).toContain("/completion");
	});

	it("exposes decision models reported by the catalog as native System One classifiers", async () => {
		const propsModels: string[] = [];
		const systemOneRequests: unknown[] = [];
		const { url } = await listen((request, response) => {
			let body = "";
			request.on("data", (chunk) => {
				body += chunk;
			});
			request.on("end", () => {
				const requestUrl = new URL(request.url ?? "", "http://localhost");
				if (requestUrl.pathname === "/models") {
					json(response, {
						data: [
							{
								id: "qwen",
								status: { value: "loaded" },
								architecture: { input_modalities: ["text"], output_modalities: ["text"] },
								meta: { n_ctx: 32768 },
							},
							{
								id: "kev",
								status: { value: "loaded" },
								architecture: { input_modalities: ["text"], output_modalities: ["decisions"] },
								meta: { n_ctx: 8192 },
							},
							{
								id: "laya",
								status: { value: "sleeping" },
								architecture: { input_modalities: ["text"], output_modalities: ["decisions"] },
							},
							// Servers before llama.cpp 0.6.0 may omit architecture.
							{ id: "legacy", status: { value: "loaded" } },
						],
					});
					return;
				}
				if (requestUrl.pathname === "/props") {
					propsModels.push(requestUrl.searchParams.get("model") ?? "");
					json(response, {});
					return;
				}
				if (requestUrl.pathname === "/v1/systemone") {
					const payload = JSON.parse(body) as { model: string; questions: Record<string, unknown> };
					systemOneRequests.push(payload);
					json(response, {
						model: payload.model,
						answers: Object.fromEntries(
							Object.keys(payload.questions).map((id) => [id, { type: "noul", noul: 0.82 }]),
						),
						usage: { input_tokens: 42, output_tokens: 0 },
					});
					return;
				}
				response.writeHead(404).end();
			});
		});

		let cachedEntry: ModelsStoreEntry | undefined;
		const publish = async (publication: ModelsPublication): Promise<boolean> => {
			if (publication.persist !== undefined && publication.persist !== null) {
				cachedEntry = structuredClone(publication.persist);
			}
			publication.update?.();
			return true;
		};
		const credential = { type: "api_key" as const, key: "local", env: { LLAMA_BASE_URL: url } };
		const controller = createLlamaProvider();
		await controller.provider.refreshModels?.({
			credential,
			stored: undefined,
			publish,
			allowNetwork: true,
			signal: new AbortController().signal,
		});

		// The catalog identifies decision models, so a refresh neither probes them nor reads their chat template.
		expect(systemOneRequests).toEqual([]);
		expect(propsModels.sort()).toEqual(["legacy", "qwen"]);
		expect(controller.provider.getModels().map((model) => model.id)).toEqual(["legacy", "qwen"]);
		expect(cachedEntry?.models.map((model) => [model.id, model.api, model.baseUrl])).toEqual([
			["legacy", "openai-completions", `${url}/v1`],
			["qwen", "openai-completions", `${url}/v1`],
			["kev", "typesafe-system-one", `${url}/v1`],
			["laya", "typesafe-system-one", `${url}/v1`],
			["legacy", "llama-cpp-classify", url],
			["qwen", "llama-cpp-classify", url],
		]);

		const kev = controller.provider.getAllModels?.().find((model) => model.id === "kev");
		if (kev?.type !== "classifier") throw new Error("missing decision classifier model");
		expect(kev.contextWindow).toBe(8192);
		const result = await controller.provider.classify!(
			kev,
			{
				state: { message: "I was charged twice." },
				questions: {
					angry: {
						type: "bool",
						instructions: "Is the customer angry?",
						criteria: { true: "angry", false: "calm" },
					},
				},
			},
			{ apiKey: "local" },
		);
		expect(result.errorMessage).toBeUndefined();
		expect(result.answers.angry).toEqual({ type: "bool", probability: 0.82 });
		expect(result.usage).toMatchObject({ input: 42, output: 0 });
		expect(systemOneRequests).toEqual([
			{
				model: "kev",
				state: { message: "I was charged twice." },
				questions: {
					angry: {
						type: "noul",
						instructions: "Is the customer angry?",
						criteria: { true: "angry", false: "calm" },
					},
				},
			},
		]);

		// A cache-only startup restores decision models with their native API.
		const restored = createLlamaProvider();
		await restored.provider.refreshModels?.({
			credential,
			stored: cachedEntry,
			publish,
			allowNetwork: false,
			signal: new AbortController().signal,
		});
		expect(restored.provider.getModels().map((model) => model.id)).toEqual(["legacy", "qwen"]);
		expect(
			restored.provider
				.getAllModels?.()
				.filter((model) => model.type === "classifier")
				.map((model) => [model.id, model.api]),
		).toEqual([
			["kev", "typesafe-system-one"],
			["laya", "typesafe-system-one"],
			["legacy", "llama-cpp-classify"],
			["qwen", "llama-cpp-classify"],
		]);
	});

	// #12282: decision models that advertise image input were registered as text-only
	it("sends images to decision models that advertise image input as data URLs", async () => {
		const requests: Array<{ headers: Record<string, unknown>; body: unknown }> = [];
		const { url } = await listen((request, response) => {
			let body = "";
			request.on("data", (chunk) => {
				body += chunk;
			});
			request.on("end", () => {
				requests.push({ headers: request.headers, body: JSON.parse(body) });
				json(response, { answers: { screenshot: { type: "noul", noul: 0.9 } } });
			});
		});

		const controller = createLlamaProvider();
		controller.setCatalog(
			[
				{
					id: "clef",
					status: { value: "loaded" },
					architecture: { input_modalities: ["text", "image"], output_modalities: ["decisions"] },
				},
				// The next-token fallback cannot take images, whatever the model reads.
				{
					id: "vision-chat",
					status: { value: "loaded" },
					architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
				},
			],
			url,
		);
		const classifiers = controller.provider.getAllModels?.().filter((model) => model.type === "classifier");
		expect(classifiers?.map((model) => [model.id, model.input])).toEqual([
			["clef", ["text", "image"]],
			["vision-chat", ["text"]],
		]);

		const clef = classifiers?.[0];
		if (clef?.type !== "classifier") throw new Error("missing decision classifier model");
		const result = await controller.provider.classify!(
			clef,
			{
				state: { task: "Check the screenshot." },
				images: [{ type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" }],
				questions: {
					screenshot: { type: "bool", instructions: "Is this a screenshot?", criteria: { true: "", false: "" } },
				},
			},
			{ apiKey: "local" },
		);

		expect(result.errorMessage).toBeUndefined();
		expect(result.answers.screenshot).toEqual({ type: "bool", probability: 0.9 });
		expect(requests).toHaveLength(1);
		expect(requests[0]?.headers["typesafe-danger-zone-images"]).toBeUndefined();
		expect(requests[0]?.body).toMatchObject({
			model: "clef",
			state: { task: "Check the screenshot." },
			images: ["data:image/png;base64,iVBORw0KGgo="],
		});
		expect(requests[0]?.body).not.toHaveProperty("assets");
	});

	it("lists decision models that also output text for chat", () => {
		const controller = createLlamaProvider();
		controller.setCatalog(
			[
				{ id: "decide", status: { value: "sleeping" }, architecture: { output_modalities: ["decisions"] } },
				{
					id: "hybrid",
					status: { value: "loaded" },
					architecture: { output_modalities: ["text", "decisions"] },
				},
			],
			"http://localhost:9931",
		);
		expect(controller.provider.getModels().map((model) => model.id)).toEqual(["hybrid"]);
		expect(
			controller.provider
				.getAllModels?.()
				.filter((model) => model.type === "classifier")
				.map((model) => [model.id, model.api]),
		).toEqual([
			["decide", "typesafe-system-one"],
			["hybrid", "typesafe-system-one"],
		]);
	});

	it("hides unloaded presets when router autoload is disabled", async () => {
		const { url } = await listen((request, response) => {
			if (request.url === "/models") {
				json(response, { data: [{ id: "preset", status: { value: "unloaded" }, source: "preset" }] });
				return;
			}
			if (request.url === "/props") {
				json(response, { role: "router", models_autoload: false });
				return;
			}
			response.writeHead(404).end();
		});

		const controller = createLlamaProvider();
		await controller.provider.refreshModels?.({
			credential: { type: "api_key", key: "local", env: { LLAMA_BASE_URL: url } },
			stored: undefined,
			publish: async (publication) => {
				publication.update?.();
				return true;
			},
			allowNetwork: true,
			signal: new AbortController().signal,
		});

		expect(controller.provider.getModels()).toEqual([]);
	});

	// #12096: with only LLAMA_BASE_URL set, the catalog stayed empty until /llama ran
	it("refreshes the catalog from LLAMA_BASE_URL and LLAMA_API_KEY without a stored credential", async () => {
		const { url } = await listen((request, response) => {
			expect(request.headers.authorization).toBe("Bearer env-secret");
			if (request.url === "/models") {
				json(response, { data: [{ id: "loaded", status: { value: "loaded" }, meta: { n_ctx: 32768 } }] });
				return;
			}
			if (request.url === "/props?model=loaded&autoload=false") {
				json(response, {});
				return;
			}
			response.writeHead(404).end();
		});
		vi.stubEnv("LLAMA_BASE_URL", `${url}/v1`);
		vi.stubEnv("LLAMA_API_KEY", "env-secret");

		let persisted: ModelsStoreEntry | null | undefined;
		const controller = createLlamaProvider();
		await controller.provider.refreshModels?.({
			credential: undefined,
			stored: undefined,
			publish: async (publication) => {
				persisted = publication.persist;
				publication.update?.();
				return true;
			},
			allowNetwork: true,
			signal: new AbortController().signal,
		});

		expect(controller.provider.getModels()).toEqual([
			expect.objectContaining({ id: "loaded", baseUrl: `${url}/v1`, contextWindow: 32768 }),
		]);
		expect(persisted?.models.map((model) => model.id)).toEqual(["loaded", "loaded"]);
	});

	it("stays dormant until configured and stores URL plus optional key", async () => {
		const { provider } = createLlamaProvider();
		const auth = provider.auth.apiKey!;
		const emptyContext: AuthContext = {
			env: async () => undefined,
			fileExists: async () => false,
		};
		const signal = new AbortController().signal;
		expect(await auth.check?.({ ctx: emptyContext, signal })).toBeUndefined();
		expect(await auth.resolve({ ctx: emptyContext, signal })).toBeUndefined();

		const { url } = await listen((request, response) => {
			expect(request.headers.authorization).toBe("Bearer secret");
			json(response, { data: [] });
		});
		const answers = [url, "secret"];
		const credential = await auth.login!({
			signal,
			prompt: async (_prompt: AuthPrompt) => answers.shift()!,
			notify: () => {},
		});
		expect(credential).toEqual({
			type: "api_key",
			key: "secret",
			env: { LLAMA_BASE_URL: url },
		});
		expect(await auth.resolve({ ctx: emptyContext, credential, signal })).toEqual({
			auth: { apiKey: "secret", baseUrl: `${url}/v1` },
			env: { LLAMA_BASE_URL: url },
			source: "stored credential",
		});
	});

	it("searches Hugging Face and reads quantizations plus access requirements", async () => {
		const { url } = await listen((request, response) => {
			expect(request.headers.authorization).toBe("Bearer hf-secret");
			if (request.url?.startsWith("/api/models?")) {
				const requestUrl = new URL(request.url, "http://localhost");
				expect(requestUrl.searchParams.get("search")).toBe("qwen coder");
				expect(requestUrl.searchParams.get("filter")).toBe("gguf");
				expect(requestUrl.searchParams.get("sort")).toBe("downloads");
				json(response, [{ id: "owner/model-GGUF", downloads: 1200 }]);
				return;
			}
			if (request.url === "/api/models/owner/model-GGUF?blobs=true") {
				json(response, {
					id: "owner/model-GGUF",
					gated: "manual",
					siblings: [
						{ rfilename: "model-Q5_K_M.gguf", size: 6000 },
						{ rfilename: "model-Q4_K_M-00001-of-00002.gguf", size: 2000 },
						{ rfilename: "model-Q4_K_M-00002-of-00002.gguf", size: 3000 },
						{ rfilename: "mmproj-F16.gguf", size: 1000 },
					],
				});
				return;
			}
			response.writeHead(404).end();
		});
		const client = new HuggingFaceClient("hf-secret", url);

		expect(await client.search("qwen coder")).toEqual([{ id: "owner/model-GGUF", downloads: 1200 }]);
		expect(await client.details("owner/model-GGUF")).toEqual({
			id: "owner/model-GGUF",
			gated: "manual",
			quantizations: [
				{ name: "Q4_K_M", size: 5000 },
				{ name: "Q5_K_M", size: 6000 },
			],
		});
		expect(await findHuggingFaceToken({ HF_TOKEN: " hf-secret " })).toBe("hf-secret");
	});

	it("loads with SSE progress and waits for the loaded catalog state", async () => {
		let status: "unloaded" | "loading" | "loaded" = "unloaded";
		const streams = new Set<ServerResponse>();
		const send = (event: unknown) => {
			for (const response of streams) response.write(`data: ${JSON.stringify(event)}\n\n`);
		};
		const { url } = await listen((request, response) => {
			if (request.url === "/models/sse") {
				response.writeHead(200, { "Content-Type": "text/event-stream" });
				streams.add(response);
				request.on("close", () => streams.delete(response));
				return;
			}
			if (request.url === "/models/load" && request.method === "POST") {
				status = "loading";
				json(response, { success: true });
				setTimeout(() => {
					send({
						model: "test-model",
						event: "status_change",
						data: {
							status: "loading",
							progress: { stages: ["text_model", "mmproj_model"], current: "text_model", value: 0.5 },
						},
					});
					status = "loaded";
					send({ model: "test-model", event: "status_change", data: { status: "loaded" } });
				}, 20);
				return;
			}
			if (request.url === "/models") {
				json(response, { data: [{ id: "test-model", status: { value: status } }] });
				return;
			}
			response.writeHead(404).end();
		});

		const progress: string[] = [];
		const model = await new LlamaClient(url).loadAndWait("test-model", (entry) => progress.push(entry.message));
		expect(model.status.value).toBe("loaded");
		expect(progress).toContain("Loading text model");
	});

	it("downloads with byte progress and returns the refreshed catalog", async () => {
		let status: "missing" | "downloading" | "unloaded" = "missing";
		const streams = new Set<ServerResponse>();
		const send = (event: unknown) => {
			for (const response of streams) response.write(`data: ${JSON.stringify(event)}\n\n`);
		};
		const { url } = await listen((request, response) => {
			if (request.url === "/models/sse") {
				response.writeHead(200, { "Content-Type": "text/event-stream" });
				streams.add(response);
				request.on("close", () => streams.delete(response));
				return;
			}
			if (request.url === "/models" && request.method === "POST") {
				status = "downloading";
				json(response, { success: true });
				setTimeout(() => {
					send({
						model: "owner/repo:Q4_K_M",
						event: "download_progress",
						data: { progress: { "https://example/model.gguf": { done: 512, total: 1024 } } },
					});
					status = "unloaded";
					send({ model: "owner/repo:Q4_K_M", event: "download_finished", data: {} });
				}, 20);
				return;
			}
			if (request.url?.startsWith("/models")) {
				json(response, {
					data: status === "missing" ? [] : [{ id: "owner/repo:Q4_K_M", status: { value: status } }],
				});
				return;
			}
			response.writeHead(404).end();
		});

		const progress: LlamaProgress[] = [];
		const models = await new LlamaClient(url).downloadAndWait("owner/repo:Q4_K_M", (entry) => progress.push(entry));
		expect(models).toEqual([{ id: "owner/repo:Q4_K_M", status: { value: "unloaded" } }]);
		expect(progress).toContainEqual({
			message: "Downloading model",
			ratio: 0.5,
			detail: "512 B / 1.00 KiB",
		});
	});
});
