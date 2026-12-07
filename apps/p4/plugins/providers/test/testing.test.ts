// `/v1/testing`'s `testModelProvider` with the test kind's plugin (`TEST_MODEL_PROVIDER`): made by a person
// without a sign-in, it reaches a session's agent like any model provider (`SessionModels` lists it with its two faux
// models, `definition` defines them through its kind's `ModelDefinitions` entry), and a request on its request code
// answers the script in turn, its auth from the thing's `authorize`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Api, BACKGROUND_CONTEXT as context, type Model, until, withCancel } from "@earendil-works/p4/v1";
import { ids, testModelProvider } from "@earendil-works/p4/v1/testing";
import { createModels, type HarnessSession, type InterfaceHeld } from "@earendil-works/p4/v1/worker";
import { FauxModelProvider } from "../../../src/api/v1/faux-model-provider/contract.ts";
import fauxServer from "../../../src/api/v1/faux-model-provider/server.ts";
import { scripted } from "../../../src/api/v1/faux-model-provider/worker.ts";
import { within } from "../../../test/until.ts";
import type { ModelProviderV1 } from "../contract.ts";
import { SessionModels } from "../contract.ts";
import { ModelsInUse } from "../models-in-use.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer([], [{ name: "p4.test-model-provider", facet: fauxServer }]);
});

afterEach(() => s.close());

describe("testModelProvider", () => {
	it("gives a session's agent two faux models answering the script, without a sign-in", async () => {
		const ann = await s.person("Ann");
		const session = await s.workspace("s1");
		const thing = await testModelProvider(s, { workspace: session, by: ann, script: ["one", "two"] }, context);
		await s.host.root(
			async (ctx) => {
				const list = await ctx.get(SessionModels, { session });
				await until(list.complete, (complete) => complete, within("the list", context));
				assert.deepEqual(list.providers.value, [thing]);
				const [rows] = await list.list!({}, ctx);
				assert.deepEqual(
					rows?.models.map(({ model }) => model),
					["faux-1", "faux-thinking"],
				);
				const ref = await ctx.get(FauxModelProvider.contract, { workspace: session, thing });
				const held = {
					thing,
					workspace: session,
					depth: 0,
					kind: FauxModelProvider.name,
					implements: "p4.providers.model-provider",
					ref,
					granted: ref.granted,
				} as unknown as InterfaceHeld<typeof ModelProviderV1>;
				const harness: HarnessSession = {
					session,
					workspace: session,
					things: () => [],
					hold: (Type, params, holdContext) => s.host.hold(Type, params, holdContext),
					location: async () => undefined,
					env: async () => undefined,
				};
				const inUse = new ModelsInUse(
					() => ({
						model: { provider: thing, model: ids.model("faux-1"), thinking: "off" },
						location: null,
						conversations: new Map(),
						ended: false,
					}),
					() => ({ kind: FauxModelProvider.name, load: async () => scripted() }),
				);
				const { context: give, cancel } = withCancel(context);
				inUse.attach(harness, give);
				await inUse.ready([held], within("the models", context));
				const models = createModels();
				models.setProvider(inUse.provider(held));
				const model = models.getModel(thing, "faux-1") as Model<Api>;
				const first = await models.completeSimple(model, {
					messages: [{ role: "user", content: "hi", timestamp: 0 }],
				});
				assert.deepEqual(first.content, [{ type: "text", text: "one" }]);
				cancel();
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});
});
