// A held model provider's provider (`held-provider.ts`): a request runs on the request code with the model as the
// provider holds it, pi-ai's provider id restored and the request's address kept (the per-credential endpoint pi-ai
// laid over it from the thing's `authorize`: Copilot's proxy); a model the provider no longer holds is refused, never
// sent; a request asks for the thing's prompt cache retention unless it asked for its own, and is told to `sent`. A
// request of the providers plugin's own kinds is bound to its model's definition: authorized at dispatch with the model
// and the revision it holds, sent with that definition (no headers on the transport's model), the auth's address over
// the definition's, and the headers merged once, names in any case (the definition's catalog headers, the auth's, the
// request's own: NVIDIA's `NVCF-POLL-SECONDS`); refused `stale`, it takes the newer definition (waited for when the
// one held is still the old) and asks once more; its availability is the plain status. An image or classifier call
// goes the same way for a model fetched for it (listed beside the chat models, never among them), refused for one not
// fetched or of another type, bound for the providers plugin's kinds, its key kept out of its error.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Api, type Model, PluginError } from "@earendil-works/pi-roam/v1";
import {
	createModels,
	fauxAssistantMessage,
	fauxProvider,
	type SimpleStreamOptions,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import type { SentRequest } from "../cache-warming.ts";
import { CompatibleStreams, compatibleProvider } from "../compatible-requests.ts";
import { COMPATIBLE_APIS, type ModelProvider, type PromptCache } from "../contract.ts";
import { type Defined, heldProvider } from "../held-provider.ts";
import { modelsSource } from "./provider-source.ts";

const faux = fauxProvider({ provider: "recording", models: [{ id: "m" }] });

/** A held model provider whose `authorize` answers `auth`, with prompt cache settings `promptCache`. */
const held = (auth: object, promptCache: PromptCache = { retention: "short", warm: true }) =>
	({
		thing: "P",
		kind: "test.recording",
		ref: {
			info: { value: { providerName: "Recording" } },
			promptCache: { value: promptCache },
			authorize: async () => ({ auth }),
		},
	}) as unknown as InterfaceHeld<typeof ModelProvider>;

/** Nothing told of the requests sent. */
const unheard = () => {};

/** One user message. */
const HI = [{ role: "user" as const, content: "hi", timestamp: 0 }];

describe("a held model provider's request", () => {
	it("keeps the account's endpoint pi-ai resolved from the thing's auth (Astra)", async () => {
		let seen: { baseUrl: string; provider: string } | undefined;
		const code = {
			...faux.provider,
			streamSimple: (model: Model<Api>, context: never, options: never) => {
				seen = { baseUrl: model.baseUrl, provider: model.provider };
				faux.setResponses([fauxAssistantMessage("ok")]);
				return faux.provider.streamSimple(model, context, options);
			},
		};
		const catalog = { ...faux.provider.getModels()[0]!, provider: "P", baseUrl: "https://catalog.example.invalid" };
		const provider = heldProvider(held({ apiKey: "test", baseUrl: "https://account.example.invalid" }), {
			...modelsSource(() => [catalog]),
			code: async () => code,
			sent: unheard,
			dispatchable: () => true,
		});
		const models = createModels();
		models.setProvider(provider);
		const answer = await models.completeSimple(models.getModel("P", "m")!, {
			messages: [{ role: "user", content: "hi", timestamp: 0 }],
		});
		assert.equal(answer.stopReason, "stop");
		assert.deepEqual(seen, { baseUrl: "https://account.example.invalid", provider: "recording" });
	});

	it("refuses a model the provider no longer holds, never sending it", async () => {
		let sent = 0;
		const code = {
			...faux.provider,
			streamSimple: (...args: Parameters<typeof faux.provider.streamSimple>) => {
				sent++;
				return faux.provider.streamSimple(...args);
			},
		};
		const catalog = { ...faux.provider.getModels()[0]!, provider: "P" };
		let held_ = [catalog];
		const provider = heldProvider(held({ apiKey: "test" }), {
			...modelsSource(() => held_),
			code: async () => code,
			sent: unheard,
			dispatchable: () => true,
		});
		const models = createModels();
		models.setProvider(provider);
		const model = models.getModel("P", "m")!;
		held_ = [];
		const answer = await models.completeSimple(model, { messages: [{ role: "user", content: "hi", timestamp: 0 }] });
		assert.equal(answer.stopReason, "error");
		assert.equal(sent, 0);
	});

	it("asks for the thing's prompt cache retention unless it asked for its own (a compaction's none)", async () => {
		const asked: (string | undefined)[] = [];
		const code = {
			...faux.provider,
			streamSimple: (model: Model<Api>, context: never, options: SimpleStreamOptions | undefined) => {
				asked.push(options?.cacheRetention);
				faux.setResponses([fauxAssistantMessage("ok")]);
				return faux.provider.streamSimple(model, context, options);
			},
		};
		const catalog = { ...faux.provider.getModels()[0]!, provider: "P" };
		const provider = heldProvider(held({ apiKey: "test" }, { retention: "long", warm: false }), {
			...modelsSource(() => [catalog]),
			code: async () => code,
			sent: unheard,
			dispatchable: () => true,
		});
		const models = createModels();
		models.setProvider(provider);
		const model = models.getModel("P", "m")!;
		await models.completeSimple(model, { messages: HI });
		await models.completeSimple(model, { messages: HI }, { cacheRetention: "none" });
		assert.deepEqual(asked, ["long", "none"], "the thing's retention, a compaction's none kept");
	});

	it("tells each request it sends, with its stream, under the thing's id", async () => {
		const told: { request: SentRequest; text: string }[] = [];
		const catalog = { ...faux.provider.getModels()[0]!, provider: "P" };
		const provider = heldProvider(held({ apiKey: "test" }), {
			...modelsSource(() => [catalog]),
			code: async () => faux.provider,
			dispatchable: () => true,
			sent: (stream, request) =>
				void stream.result().then((message) => {
					const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
					told.push({ request, text });
				}),
		});
		const models = createModels();
		models.setProvider(provider);
		faux.setResponses([fauxAssistantMessage("ok")]);
		await models.completeSimple(models.getModel("P", "m")!, { messages: HI }, { sessionId: "s" });
		assert.equal(told.length, 1);
		const [{ request, text }] = told as [(typeof told)[number]];
		assert.equal(text, "ok");
		assert.equal(request.provider, "P");
		assert.equal(request.model.provider, "P");
		assert.deepEqual(request.messages, HI);
		assert.equal(request.options?.sessionId, "s");
		assert.equal(request.options?.cacheRetention, "short");
	});
});

describe("a bound request (the providers plugin's own kinds)", () => {
	/** A held Anthropic provider whose `authorize` answers `answer` for each call, its calls recorded. */
	const bound = (answer: (args: { model?: string; revision?: string }) => Promise<object>, status = "signedIn") => {
		const asked: { model?: string; revision?: string }[] = [];
		const ref = {
			info: { value: { providerName: "Anthropic", status } },
			promptCache: { value: { retention: "short", warm: true } },
			authorize: async (args: { model?: string; revision?: string }) => {
				asked.push(args);
				return answer(args);
			},
		};
		const held = { thing: "P", kind: "pi.providers.anthropic", ref } as unknown as InterfaceHeld<
			typeof ModelProvider
		>;
		return { held, asked };
	};
	/** Request code recording each request's model and options. */
	const recording = () => {
		const seen: { model: Model<Api>; options: SimpleStreamOptions | undefined }[] = [];
		const code = {
			...faux.provider,
			chatApis: [faux.provider.getModels()[0]!.api],
			streamSimple: (model: Model<Api>, context: never, options?: SimpleStreamOptions) => {
				seen.push({ model, options });
				faux.setResponses([fauxAssistantMessage("ok")]);
				return faux.provider.streamSimple(model, context, options);
			},
		};
		return { seen, code };
	};
	const base = { ...faux.provider.getModels()[0]!, provider: "P", baseUrl: "https://catalog.example.invalid" };
	/** A chat model's definition. */
	type ChatDefined = Defined & { readonly model: Model<Api> };
	/** A source holding `definitions()` for model `m`, each changed one waking `redefined`. */
	const source = (definitions: () => ChatDefined) => ({
		models: () => [definitions().model],
		allModels: () => [definitions().model],
		definition: () => definitions(),
		redefined: async () => {},
		streams: () => {
			throw new Error("no other API here");
		},
		sent: unheard,
		dispatchable: () => true,
	});

	it("goes with the definition held, its headers merged once (catalog, auth, request) and the auth's address", async () => {
		const { held, asked } = bound(async () => ({
			auth: { apiKey: "k", headers: { "nvcf-poll-seconds": "30" }, baseUrl: "https://proxy.example.invalid" },
		}));
		const { seen, code } = recording();
		const defined: ChatDefined = {
			kind: "bound",
			model: base,
			revision: "r1",
			headers: { "NVCF-POLL-SECONDS": "3600" },
		};
		const provider = heldProvider(held, { ...source(() => defined), code: async () => code });
		const models = createModels();
		models.setProvider(provider);
		await models.completeSimple(models.getModel("P", "m")!, { messages: HI });
		await models.completeSimple(
			models.getModel("P", "m")!,
			{ messages: HI },
			{ headers: { "Nvcf-Poll-Seconds": "10" } },
		);
		assert.deepEqual(asked, [
			{ model: "m", revision: "r1" },
			{ model: "m", revision: "r1" },
		]);
		assert.deepEqual(seen[0]?.options?.headers, { "nvcf-poll-seconds": "30" });
		assert.deepEqual(seen[1]?.options?.headers, { "Nvcf-Poll-Seconds": "10" });
		assert.equal(seen[0]?.options?.apiKey, "k");
		assert.equal(seen[0]?.model.baseUrl, "https://proxy.example.invalid");
		assert.equal(seen[0]?.model.headers, undefined, "the transport's model carries no headers");
	});

	it("takes the newer definition once refused stale, and asks once more with its revision", async () => {
		let now: ChatDefined = { kind: "bound", model: base, revision: "r1", headers: undefined };
		const { held, asked } = bound(async ({ revision }) => {
			if (revision === "r1") {
				now = { kind: "bound", model: { ...base, name: "newer" }, revision: "r2", headers: { "X-Catalog": "c" } };
				throw new PluginError("pi.providers.stale", "stale");
			}
			return { auth: { apiKey: "k" } };
		});
		const { seen, code } = recording();
		const provider = heldProvider(held, { ...source(() => now), code: async () => code });
		const models = createModels();
		models.setProvider(provider);
		await models.completeSimple(models.getModel("P", "m")!, { messages: HI });
		assert.deepEqual(
			asked.map(({ revision }) => revision),
			["r1", "r2"],
		);
		assert.equal(seen[0]?.model.name, "newer");
		assert.deepEqual(
			seen[0]?.options?.headers,
			{ "X-Catalog": "c" },
			"the new definition's catalog headers, never the old",
		);
	});

	it("is available by its plain status, with no call", async () => {
		const signedIn = heldProvider(bound(async () => ({ auth: {} })).held, {
			...source(() => ({ kind: "bound", model: base, revision: "r1", headers: undefined })),
			code: async () => faux.provider,
		});
		const out = heldProvider(bound(async () => ({ auth: {} }), "signInAgain").held, {
			...source(() => ({ kind: "bound", model: base, revision: "r1", headers: undefined })),
			code: async () => faux.provider,
		});
		const check = (provider: typeof signedIn) =>
			provider.auth.apiKey!.check!({ ctx: undefined as never, signal: new AbortController().signal });
		assert.deepEqual(await check(signedIn), { type: "api_key" });
		assert.equal(await check(out), undefined);
	});
});

// #13464: what the picker shows is what goes out. pi-ai's request code doesn't clamp every level itself.
describe("a request's thinking level, as its payload says it", () => {
	const common = {
		provider: "P",
		baseUrl: "http://127.0.0.1:1/v1",
		reasoning: true,
		input: ["text" as const],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 200_000,
		maxTokens: 64_000,
	};
	/** Claude Opus 4.6: max, no xhigh. */
	const OPUS: Model<Api> = {
		...common,
		id: "claude-opus-4-6",
		name: "Claude Opus 4.6",
		api: "anthropic-messages",
		thinkingLevelMap: { max: "max" },
		compat: { forceAdaptiveThinking: true },
	};
	/** DeepSeek V4.1 Flash on OpenCode Go: low, high and max. */
	const DEEPSEEK: Model<Api> = {
		...common,
		id: "deepseek-v4.1-flash",
		name: "DeepSeek V4.1 Flash",
		api: "openai-completions",
		thinkingLevelMap: { off: null, minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" },
		compat: { thinkingFormat: "deepseek" },
	};
	const PLAIN: Model<Api> = { ...DEEPSEEK, id: "plain", reasoning: false, thinkingLevelMap: undefined };

	/** The effort in the payload of a request of `model` asked at `reasoning`, of a kind bound to its definition or a plain one. */
	const effortOf = async (model: Model<Api>, reasoning: SimpleStreamOptions["reasoning"], kind: "bound" | "plain") => {
		const payloads: { reasoning_effort?: string; output_config?: { effort?: string } }[] = [];
		const h = {
			...held({ apiKey: "k" }),
			kind: kind === "bound" ? "pi.providers.compatible" : "test.recording",
		} as InterfaceHeld<typeof ModelProvider>;
		const provider = heldProvider(h, {
			...modelsSource(() => [model]),
			...(kind === "bound"
				? { definition: () => ({ kind: "bound" as const, model, revision: "r1", headers: undefined }) }
				: {}),
			code: async () => compatibleProvider(new CompatibleStreams()),
			sent: unheard,
			dispatchable: () => true,
		});
		const models = createModels();
		models.setProvider(provider);
		const options: SimpleStreamOptions = {
			...(reasoning === undefined ? {} : { reasoning }),
			maxRetries: 0,
			onPayload: (payload) => {
				payloads.push(payload as (typeof payloads)[number]);
				return undefined;
			},
			fetch: async () => Response.json({ error: { message: "not sent" } }, { status: 400 }),
		};
		await models.completeSimple(model, { messages: HI }, options);
		assert.equal(payloads.length, 1, "one payload");
		assert.equal(options.reasoning, reasoning, "the caller's options as given");
		return payloads[0]!.reasoning_effort ?? payloads[0]!.output_config?.effort;
	};

	for (const [name, model, asked, sent] of [
		["Opus 4.6 at xhigh sends max", OPUS, "xhigh", "max"],
		["Opus 4.6 at high, which it has, sends high", OPUS, "high", "high"],
		["Opus 4.6 at off, which it has, sends none", OPUS, undefined, undefined],
		["DeepSeek at off, which it lacks, sends low", DEEPSEEK, undefined, "low"],
		["DeepSeek at medium sends high", DEEPSEEK, "medium", "high"],
		["DeepSeek at max, which it has, sends max", DEEPSEEK, "max", "max"],
		["a model that doesn't reason sends none", PLAIN, "high", undefined],
	] as const)
		it(name, async () => {
			assert.equal(await effortOf(model, asked, "bound"), sent, "the level a bound request sent");
			assert.equal(await effortOf(model, asked, "plain"), sent, "the level another plugin's kind's sent");
		});
});

describe("a bound request's errors", () => {
	// A reviewer's reproduction: a transport validating headers, and a server echoing one, quote its value.
	for (const api of COMPATIBLE_APIS) {
		for (const reason of ["a line break", "an echo"] as const) {
			it(`keeps a key or header value out of the error message: ${api}, ${reason}`, async () => {
				const streams = new CompatibleStreams();
				const value = reason === "a line break" ? "TEST-SENTINEL\nwrong" : "TEST-SENTINEL";
				const h = {
					...held({ apiKey: "dummy-test-key", headers: { "X-Service": value } }),
					kind: "pi.providers.compatible",
				} as InterfaceHeld<typeof ModelProvider>;
				const model = { ...faux.provider.getModels()[0]!, provider: "P", api, baseUrl: "http://127.0.0.1:1/v1" };
				const provider = heldProvider(h, {
					...modelsSource(() => [model]),
					definition: () => ({ kind: "bound" as const, model, revision: "r1", headers: undefined }),
					code: async () => compatibleProvider(streams),
					sent: unheard,
					dispatchable: () => true,
				});
				const models = createModels();
				models.setProvider(provider);
				const answer = await models.completeSimple(
					model,
					{ messages: HI },
					{
						maxRetries: 0,
						fetch: async () =>
							Response.json({ error: { message: "unrecognized X-Service TEST-SENTINEL" } }, { status: 400 }),
					},
				);
				assert.equal(answer.stopReason, "error");
				assert.ok(answer.errorMessage?.includes("TEST-SENTINEL") === false, "no value in the error message");
				if (reason === "a line break") {
					assert.ok(answer.errorMessage?.includes("nothing was sent") === true, "refused before the request code");
				}
			});
		}
	}
});

describe("an image or classifier call", () => {
	/** An image model `draw` and a classifier model `judge` of the held provider `P`. */
	const typed = {
		draw: {
			type: "image" as const,
			id: "draw",
			name: "Draw",
			api: "test-images",
			provider: "P",
			baseUrl: "https://catalog.example.invalid",
			input: ["text" as const],
			output: ["image" as const],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		},
		judge: {
			type: "classifier" as const,
			id: "judge",
			name: "Judge",
			api: "test-classify",
			provider: "P",
			baseUrl: "https://catalog.example.invalid",
			input: ["text" as const],
			contextWindow: 1000,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		},
	};
	/** Request code recording each image and classifier call's model and options, answering `error` when given. */
	const recording = (error?: string) => {
		const seen: { model: { provider: string; baseUrl: string }; apiKey: string | undefined }[] = [];
		const code = {
			...faux.provider,
			generateImages: async (model: typeof typed.draw, _context: never, options?: { apiKey?: string }) => {
				seen.push({ model, apiKey: options?.apiKey });
				return {
					api: model.api,
					provider: model.provider,
					model: model.id,
					output: [{ type: "image" as const, data: "AA==", mimeType: "image/png" }],
					stopReason: error === undefined ? ("stop" as const) : ("error" as const),
					...(error === undefined ? {} : { errorMessage: error }),
					timestamp: 0,
				};
			},
			classify: async (model: typeof typed.judge, _context: never, options?: { apiKey?: string }) => {
				seen.push({ model, apiKey: options?.apiKey });
				return {
					api: model.api,
					provider: model.provider,
					model: model.id,
					answers: { ok: { type: "bool" as const, probability: 1 } },
					stopReason: "stop" as const,
					timestamp: 0,
				};
			},
		};
		return { seen, code };
	};
	/** A source holding the typed models (`fetched`: which of them were fetched for a call), bound at `revision`. */
	const source = (fetched: readonly (keyof typeof typed)[], revision: string | undefined) => ({
		...modelsSource(() => []),
		allModels: () => fetched.map((id) => typed[id]),
		definition: (_provider: string, model: string): Defined | undefined => {
			if (!fetched.includes(model as keyof typeof typed)) return undefined;
			const found = typed[model as keyof typeof typed];
			return revision === undefined
				? { kind: "plain", model: found }
				: { kind: "bound", model: found, revision, headers: undefined };
		},
		sent: unheard,
		dispatchable: () => true,
	});
	const IMAGES = { input: [{ type: "text" as const, text: "a dot" }] };
	const QUESTIONS = {
		state: {},
		questions: { ok: { type: "bool" as const, instructions: "Fine?", criteria: { true: "yes", false: "no" } } },
	};

	it("goes through another plugin's kind's request code under pi-ai's provider id, with its auth", async () => {
		const { seen, code } = recording();
		const provider = heldProvider(held({ apiKey: "k" }), {
			...source(["draw", "judge"], undefined),
			code: async () => code,
		});
		const models = createModels();
		models.setProvider(provider);
		assert.deepEqual(
			models.getAllModels("P").map(({ id }) => id),
			["draw", "judge"],
			"listed beside the chat models",
		);
		assert.deepEqual(models.getModels("P"), [], "never among the chat models");
		const images = await models.generateImages(typed.draw, IMAGES);
		const classified = await models.classify(typed.judge, QUESTIONS);
		assert.deepEqual([images.stopReason, classified.stopReason], ["stop", "stop"]);
		assert.deepEqual(
			seen.map(({ model, apiKey }) => [model.provider, apiKey]),
			[
				["recording", "k"],
				["recording", "k"],
			],
		);
	});

	it("refuses a model not fetched for a call, and one of another type, never calling it", async () => {
		const { seen, code } = recording();
		const provider = heldProvider(held({ apiKey: "k" }), { ...source(["judge"], undefined), code: async () => code });
		const models = createModels();
		models.setProvider(provider);
		const unfetched = await models.generateImages(typed.draw, IMAGES);
		assert.equal(unfetched.stopReason, "error");
		assert.match(unfetched.errorMessage ?? "", /offers no model draw/);
		const otherType = await models.generateImages({ ...typed.judge, type: "image", output: ["image"] }, IMAGES);
		assert.match(otherType.errorMessage ?? "", /no image model/);
		assert.deepEqual(seen, []);
	});

	it("binds a call of the providers plugin's own kinds to its definition, its key kept out of an error", async () => {
		const asked: unknown[] = [];
		const ref = {
			info: { value: { providerName: "OpenRouter", status: "signedIn" } },
			promptCache: { value: { retention: "short", warm: true } },
			authorize: async (args: object) => {
				asked.push(args);
				return { auth: { apiKey: "secret-key", baseUrl: "https://account.example.invalid" } };
			},
		};
		const h = { thing: "P", kind: "pi.providers.openrouter", ref } as unknown as InterfaceHeld<typeof ModelProvider>;
		const { seen, code } = recording("denied for secret-key");
		const provider = heldProvider(h, { ...source(["draw"], "r1"), code: async () => code });
		const models = createModels();
		models.setProvider(provider);
		const images = await models.generateImages(typed.draw, IMAGES);
		assert.deepEqual(asked, [{ model: "draw", revision: "r1" }]);
		assert.deepEqual(seen, [
			{
				model: { ...typed.draw, provider: "recording", baseUrl: "https://account.example.invalid" },
				apiKey: "secret-key",
			},
		]);
		assert.equal(images.errorMessage, "denied for [redacted]");
	});
});

describe("a bound request's errors, as HTTP sent its values", () => {
	// A reviewer's reproduction: HTTP trims a header's value, and the trimmed form came back in the error; a short value
	// can't be cut out of a text safely, so the text isn't forwarded.
	for (const value of [" abc-test ", "ZZZ"]) {
		it(`keeps the value out as sent (${JSON.stringify(value)})`, async () => {
			const streams = new CompatibleStreams();
			const h = {
				...held({ apiKey: "demo-key", headers: { "X-Service": value } }),
				kind: "pi.providers.compatible",
			} as InterfaceHeld<typeof ModelProvider>;
			const model = {
				...faux.provider.getModels()[0]!,
				provider: "P",
				api: "openai-completions" as const,
				baseUrl: "http://127.0.0.1:1/v1",
			};
			const provider = heldProvider(h, {
				...modelsSource(() => [model]),
				definition: () => ({ kind: "bound" as const, model, revision: "r1", headers: undefined }),
				code: async () => compatibleProvider(streams),
				sent: unheard,
				dispatchable: () => true,
			});
			const models = createModels();
			models.setProvider(provider);
			let sent: string | null = null;
			const answer = await models.completeSimple(
				model,
				{ messages: HI },
				{
					maxRetries: 0,
					fetch: async (input, init) => {
						sent = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get(
							"X-Service",
						);
						return Response.json({ error: { message: `Unexpected service [${sent}]` } }, { status: 400 });
					},
				},
			);
			assert.equal(sent, value.trim(), "HTTP sends it trimmed");
			assert.equal(answer.stopReason, "error");
			assert.ok(answer.errorMessage?.includes(value.trim()) === false, "no value in the error message, as sent");
		});
	}
});
