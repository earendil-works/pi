// The session's models in use on its worker (`models-in-use.ts`, `held-provider.ts`; D377, D387): the models the
// settings name are fetched from `SessionModels.definition` once and added to their provider (under the model
// provider's id), the part asked to be given again; `ready` resolves once `SessionModels` is complete and those are
// in, and fails naming the providers still loading when cancelled; a model not offered is reported and not waited for;
// a request takes its auth from the thing's `authorize` (the agent's), runs on the kind's request code (loaded once,
// at the first request) with pi-ai's provider id restored, and a model dropped since is refused, never sent. Run with
// the server's objects on the test host, the held model provider a real reference held as the session's worker.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Api,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Model,
	type P4Principal,
	type Provider,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	createModels,
	fauxAssistantMessage,
	fauxProvider,
	type HarnessSession,
	type InterfaceHeld,
	type SessionSettings,
} from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { BUILT_IN_MODEL_PROVIDERS, type ModelProviderV1 } from "../contract.ts";
import { ModelsInUse } from "../models-in-use.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "providers.anthropic")!;

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer();
});

afterEach(() => s.close());

/** What one case gets: the session's id, the held model provider, two of its models, and the case's own parts. */
type Case = {
	readonly session: string;
	readonly held: InterfaceHeld<typeof ModelProviderV1>;
	readonly models: readonly string[];
	readonly ctx: Ctx<P4Principal>;
};

/**
 * Runs `fn` with a session whose agent holds an Anthropic model provider (made by Ann in the session's workspace), as
 * the session's worker.
 */
async function withSession<T>(fn: (c: Case) => Promise<T>): Promise<T> {
	const ann = await s.person("Ann");
	const session = await s.workspace("s1");
	const thing = await s.make(ann, session, Anthropic.name);
	return s.host.root(
		async (ctx) => {
			const ref = await ctx.get(Anthropic.contract, { workspace: session, thing });
			const held: InterfaceHeld<typeof ModelProviderV1> = {
				thing,
				workspace: session,
				depth: 0,
				kind: Anthropic.name,
				implements: "providers.model-provider",
				ref,
				granted: ref.granted,
			};
			const models = ref.info.value.models.map(({ id }) => id);
			return fn({ session, held, models, ctx });
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}

/** A harness session for `session` whose holds are the test host's (as the server: the worker's tick is its too). */
const harnessSession = (session: string): HarnessSession => ({
	session,
	workspace: session,
	things: () => [],
	hold: (Type, params, holdContext) => s.host.hold(Type, params, holdContext),
	location: async () => undefined,
});

/** Settings choosing `model` of `provider` for the session. */
const choosing = (provider: string, model: string): SessionSettings => ({
	model: { provider, model, thinking: "off" },
	location: null,
	conversations: new Map(),
});

/** Request code that answers "hi" and records what each request got: its model's provider and its API key. */
function recordingCode() {
	const faux = fauxProvider({ provider: "anthropic" });
	const seen: { provider: string; apiKey: string | undefined }[] = [];
	let loads = 0;
	const provider: Provider = {
		...faux.provider,
		streamSimple: (model, transcript, options) => {
			seen.push({ provider: model.provider, apiKey: options?.apiKey });
			faux.setResponses([fauxAssistantMessage("hi")]);
			return faux.provider.streamSimple(model, transcript, options);
		},
	};
	return {
		seen,
		loads: () => loads,
		entry: {
			kind: Anthropic.name,
			load: async () => {
				loads++;
				return provider;
			},
		},
	};
}

describe("the models in use", () => {
	it("fetches the settings' model once, adds it under the model provider's id, and is ready then", async () => {
		await withSession(async ({ session, held, models }) => {
			const settings = choosing(held.thing, models[0]!);
			const code = recordingCode();
			const inUse = new ModelsInUse(
				() => settings,
				() => code.entry,
			);
			let refreshes = 0;
			inUse.listen(() => refreshes++);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(harnessSession(session), give);
			await inUse.ready([held], within("the models", context));
			const [model] = inUse.models(held.thing);
			assert.deepEqual([model?.id, model?.provider], [models[0], held.thing]);
			assert.equal(refreshes, 1);
			// Asked again with nothing new: no new fetch, the same array.
			const list = inUse.models(held.thing);
			inUse.sync();
			assert.equal(inUse.models(held.thing), list);
			cancel();
		});
	});

	it("runs a request on the request code, loaded once, with the thing's auth and pi-ai's provider id", async () => {
		await withSession(async ({ session, held, models }) => {
			const code = recordingCode();
			const inUse = new ModelsInUse(
				() => choosing(held.thing, models[0]!),
				() => code.entry,
			);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(harnessSession(session), give);
			await inUse.ready([held], within("the models", context));
			const registry = createModels();
			registry.setProvider(inUse.provider(held));
			const model = registry.getModel(held.thing, models[0]!) as Model<Api>;
			for (let i = 0; i < 2; i++) {
				const answer = await registry.completeSimple(model, {
					messages: [{ role: "user", content: "hello", timestamp: 0 }],
				});
				assert.equal(answer.stopReason, "stop", JSON.stringify(answer));
			}
			assert.deepEqual(code.seen, [
				{ provider: "anthropic", apiKey: "sk-test" },
				{ provider: "anthropic", apiKey: "sk-test" },
			]);
			assert.equal(code.loads(), 1);
			cancel();
		});
	});

	it("follows a changed model: the new one fetched and added, the part given again", async () => {
		await withSession(async ({ session, held, models }) => {
			let settings = choosing(held.thing, models[0]!);
			const inUse = new ModelsInUse(
				() => settings,
				() => recordingCode().entry,
			);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(harnessSession(session), give);
			await inUse.ready([held], within("the first model", context));
			const refreshed = new Promise<void>((resolve) => inUse.listen(resolve));
			settings = choosing(held.thing, models[1]!);
			inUse.sync();
			await refreshed;
			await inUse.ready([held], within("the second model", context));
			// The earlier model stays: a conversation may still run on it until its new one is configured.
			assert.deepEqual(
				inUse.models(held.thing).map(({ id }) => id),
				[models[0], models[1]],
			);
			cancel();
		});
	});

	it("calls each refresh once per change, also one that listens again as the part is given again", async () => {
		await withSession(async ({ session, held, models }) => {
			const inUse = new ModelsInUse(
				() => choosing(held.thing, models[0]!),
				() => recordingCode().entry,
			);
			let refreshes = 0;
			// The harness gives the part again at a refresh, and the new give's `again` listens anew.
			const listen = () =>
				inUse.listen(() => {
					refreshes++;
					listen();
				});
			listen();
			const { context: give, cancel } = withCancel(context);
			inUse.attach(harnessSession(session), give);
			await inUse.ready([held], within("the models", context));
			assert.equal(refreshes, 1);
			cancel();
		});
	});

	it("reports a model the provider doesn't offer and doesn't wait for it", async () => {
		await withSession(async ({ session, held }) => {
			const inUse = new ModelsInUse(
				() => choosing(held.thing, "no-such-model"),
				() => recordingCode().entry,
			);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(harnessSession(session), give);
			await inUse.ready([held], within("the refusal", context));
			assert.deepEqual(inUse.models(held.thing), []);
			cancel();
		});
	});

	it("fails ready naming the model providers still loading when cancelled", async () => {
		await withSession(async ({ held, models }) => {
			const inUse = new ModelsInUse(
				() => choosing(held.thing, models[0]!),
				() => recordingCode().entry,
			);
			// Never attached: `SessionModels` never arrives.
			const { context: bound, cancel } = withCancel(context);
			const waiting = inUse.ready([held], bound);
			cancel();
			await assert.rejects(waiting, (error: Error) => error.message.includes(held.thing));
		});
	});
});
