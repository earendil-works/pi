// A held model provider's provider (`held-provider.ts`): a request runs on the request code with the model as the
// provider holds it, pi-ai's provider id restored and the request's address kept (the per-credential endpoint pi-ai
// laid over it from the thing's `authorize`: Copilot's proxy); a model the provider no longer holds is refused, never
// sent; a request asks for the thing's prompt cache retention unless it asked for its own, and is told to `sent`. A
// request of the providers plugin's own kinds is bound to its model's definition: authorized at dispatch with the model
// and the revision it holds, sent with that definition (no headers on the transport's model), the auth's address over
// the definition's, and the headers merged once, names in any case (the definition's catalog headers, the auth's, the
// request's own: NVIDIA's `NVCF-POLL-SECONDS`); refused `stale`, it takes the newer definition (waited for when the
// one held is still the old) and asks once more; its availability is the plain status.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Api, type Model, PluginError } from "@earendil-works/p4/v1";
import {
	createModels,
	fauxAssistantMessage,
	fauxProvider,
	type SimpleStreamOptions,
} from "@earendil-works/p4/v1/worker";
import type { InterfaceHeld } from "@earendil-works/p4/v1/worker/harness";
import type { SentRequest } from "../cache-warming.ts";
import { CompatibleStreams, compatibleProvider } from "../compatible-requests.ts";
import { COMPATIBLE_APIS, type ModelProviderV5, type PromptCache } from "../contract.ts";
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
	}) as unknown as InterfaceHeld<typeof ModelProviderV5>;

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
			typeof ModelProviderV5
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
	/** A source holding `definitions()` for model `m`, each changed one waking `redefined`. */
	const source = (definitions: () => Defined) => ({
		models: () => [definitions().model],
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
		const defined: Defined = { kind: "bound", model: base, revision: "r1", headers: { "NVCF-POLL-SECONDS": "3600" } };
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
		let now: Defined = { kind: "bound", model: base, revision: "r1", headers: undefined };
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
				} as InterfaceHeld<typeof ModelProviderV5>;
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
