// A held model provider's provider (`held-provider.ts`): a request runs on the request code with the model as the
// provider holds it, pi-ai's provider id restored and the request's address kept (the per-credential endpoint pi-ai
// laid over it from the thing's `authorize`: Copilot's proxy); a model the provider no longer holds is refused, never
// sent.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Api, Model } from "@earendil-works/p4/v1";
import { createModels, fauxAssistantMessage, fauxProvider } from "@earendil-works/p4/v1/worker";
import type { InterfaceHeld } from "@earendil-works/p4/v1/worker/harness";
import type { ModelProviderV1 } from "../contract.ts";
import { heldProvider } from "../held-provider.ts";

const faux = fauxProvider({ provider: "recording", models: [{ id: "m" }] });

/** A held model provider whose `authorize` answers `auth`. */
const held = (auth: object) =>
	({
		thing: "P",
		kind: "test.recording",
		ref: { info: { value: { providerName: "Recording" } }, authorize: async () => ({ auth }) },
	}) as unknown as InterfaceHeld<typeof ModelProviderV1>;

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
		const provider = heldProvider(held({ apiKey: "test" }), { models: () => held_, code: async () => code });
		const models = createModels();
		models.setProvider(provider);
		const model = models.getModel("P", "m")!;
		held_ = [];
		const answer = await models.completeSimple(model, { messages: [{ role: "user", content: "hi", timestamp: 0 }] });
		assert.equal(answer.stopReason, "error");
		assert.equal(sent, 0);
	});
});
