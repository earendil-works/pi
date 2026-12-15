// A held model provider's provider (`held-provider.ts`): a request runs on the request code with the model as the
// provider holds it, pi-ai's provider id restored and the request's address kept (the per-credential endpoint pi-ai
// laid over it from the thing's `authorize`: Copilot's proxy); a model the provider no longer holds is refused, never
// sent; a request asks for the thing's prompt cache retention unless it asked for its own, and is told to `sent`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Api, Model } from "@earendil-works/p4/v1";
import {
	createModels,
	fauxAssistantMessage,
	fauxProvider,
	type SimpleStreamOptions,
} from "@earendil-works/p4/v1/worker";
import type { InterfaceHeld } from "@earendil-works/p4/v1/worker/harness";
import type { SentRequest } from "../cache-warming.ts";
import type { ModelProviderV4, PromptCache } from "../contract.ts";
import { heldProvider } from "../held-provider.ts";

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
	}) as unknown as InterfaceHeld<typeof ModelProviderV4>;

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
			models: () => [catalog],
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
			models: () => held_,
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
			models: () => [catalog],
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
			models: () => [catalog],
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
