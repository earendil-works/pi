// The session's models in use on its worker (`models-in-use.ts`, `held-provider.ts`): the models the
// settings name are fetched from `SessionModels.definition` once and added to their provider (under the model
// provider's id), the part asked to be given again; `ready` resolves once `SessionModels` is complete and those are
// in, and fails naming the providers still loading when cancelled; a model not offered is reported and not waited for;
// a request takes its auth from the thing's `authorize` (the agent's), runs on the kind's request code (loaded once,
// at the first request) with pi-ai's provider id restored, and a model dropped since is refused, never sent; a
// configuration that changes a definition no row shows (a new composition) fetches it again, and a request binds to
// the new one. Design §5's worker cases: a failing key command shows its problem, the provider still available, and
// a repair's next request clears it; a definition change its summary doesn't show goes out with its auth; a route
// change or a model removed while the key's command runs stops the command (sent once more to the new address, or
// ended); Use taken back stops it and sends nothing. Run with the server's objects on the test host, the held model
// provider a real reference held as the session's worker.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import {
	type Api,
	type Context,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Model,
	type PiRoamPrincipal,
	PluginError,
	type Provider,
	type Reference,
	type SessionId,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import {
	type AssistantMessage,
	createModels,
	createRegistry,
	defineExtension,
	fauxAssistantMessage,
	fauxProvider,
	Harness,
	MemoryStorage,
	ROOT_CONVERSATION_ID,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld, SessionObjects, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { eventually } from "../../../test/until.ts";
import { CacheWarming } from "../cache-warming.ts";
import {
	builtInModelProviders,
	type ModelId,
	type ModelInfo,
	ModelProvider,
	NO_CONFIG,
	type ProviderId,
	SessionModels,
} from "../contract.ts";
import { ModelsInUse } from "../models-in-use.ts";
import { ModelProviderAccount, ModelProviderStore, ProviderCatalog } from "../own.server.ts";
import { ModelProviderModels, NOT_OFFERED, WorkerDefinitions } from "../own.ts";
import { catalogStandIn } from "./catalog-stand-in.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer();
});

afterEach(() => s.close());

/** What one case gets: the session's id, the held model provider, two of its models, and the case's own parts. */
type Case = {
	readonly session: SessionId;
	readonly held: InterfaceHeld<typeof ModelProvider>;
	readonly models: readonly ModelId[];
	readonly ctx: Ctx<PiRoamPrincipal>;
};

/**
 * Runs `fn` with a session whose agent holds an Anthropic model provider (made by Ann in the session's workspace), as
 * the session's worker.
 */
async function withSession<T>(fn: (c: Case) => Promise<T>): Promise<T> {
	const ann = await s.person("Ann");
	const session = await s.workspace("s1");
	const thing = await s.make(ann, session, Anthropic);
	return s.host.root(
		async (ctx) => {
			const ref = await ctx.get(Anthropic.contract, { workspace: session, thing });
			const held: InterfaceHeld<typeof ModelProvider> = {
				thing,
				workspace: session,
				depth: 0,
				kind: Anthropic.name,
				implements: ModelProvider.name,
				ref,
				granted: ref.granted,
			};
			const watch = await ref.models.watch(ctx);
			const models = watch.value.rows.map(({ model }) => model);
			await watch.stop();
			return fn({ session, held, models, ctx });
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}

/**
 * The session's objects as the models in use read them: only `here.info`'s workspace, the session's (the part gives the
 * real ones: `worker.test.ts`, `end-to-end.test.ts`).
 */
const objectsOf = (session: SessionId) =>
	({ here: { info: { value: { workspace: session } } } }) as unknown as SessionObjects;

/** `give` carrying the test host as the worker's (`hold` holds there, as the server: the worker's tick is its too). */
const onTestHost = (give: Context) => withChordHost(s.host, give);

/** No warming: no request remembered, every one dispatched. */
const UNWARMED = { sent: () => {}, dispatchable: () => true };

/** Settings choosing `model` of `provider` for the session. */
const choosing = (provider: ProviderId, model: ModelId): SessionSettings => ({
	model: { provider, model, thinking: "off" },
	location: null,
	conversations: new Map(),
	known: true,
	ended: false,
	main: ids.conversation("1"),
});

/** Request code that answers "hi" and records what each request got: its model's provider and its API key. */
function recordingCode() {
	const faux = fauxProvider({ provider: "anthropic" });
	const seen: { provider: string; apiKey: string | undefined }[] = [];
	/** Each request's model as the transport got it. */
	const sent: Model<Api>[] = [];
	let loads = 0;
	const provider: Provider = {
		...faux.provider,
		// It stands in for Anthropic's request code: the API of Anthropic's models.
		chatApis: ["anthropic-messages"],
		streamSimple: (model, transcript, options) => {
			seen.push({ provider: model.provider, apiKey: options?.apiKey });
			sent.push(model);
			faux.setResponses([fauxAssistantMessage("hi")]);
			return faux.provider.streamSimple(model, transcript, options);
		},
	};
	return {
		seen,
		sent,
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

/** Who writes the cases' rows. */
const BY_MAKER = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

describe("the models in use", () => {
	it("fetches the settings' model once, adds it under the model provider's id, and is ready then", async () => {
		await withSession(async ({ session, held, models }) => {
			const settings = choosing(held.thing, models[0]!);
			const code = recordingCode();
			const inUse = new ModelsInUse(
				() => settings,
				() => code.entry,
				UNWARMED,
			);
			let refreshes = 0;
			inUse.listen(() => refreshes++);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(objectsOf(session), onTestHost(give));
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
				UNWARMED,
			);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(objectsOf(session), onTestHost(give));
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

	it("refuses the next request once the agents' Use is taken back: its auth is the thing's, at each request", async () => {
		await withSession(async ({ session, held, models }) => {
			const code = recordingCode();
			const inUse = new ModelsInUse(
				() => choosing(held.thing, models[0]!),
				() => code.entry,
				UNWARMED,
			);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(objectsOf(session), onTestHost(give));
			await inUse.ready([held], within("the models", context));
			const registry = createModels();
			registry.setProvider(inUse.provider(held));
			const model = registry.getModel(held.thing, models[0]!) as Model<Api>;
			const ask = () =>
				registry.completeSimple(model, { messages: [{ role: "user", content: "hello", timestamp: 0 }] });
			assert.equal((await ask()).stopReason, "stop");
			// The agents' None row on it, where it lives: no Use.
			await s.things.setRole(
				{
					workspace: session,
					thing: held.thing,
					party: { kind: "agent", session },
					role: "none",
					source: BY_MAKER,
					by: BY_MAKER,
				},
				context,
			);
			// Use was the agents' only tick here: no longer let in (its last grant kept, `authorize` rejects).
			await until(held.ref.state, (state) => state.kind === "failed", within("Use taken back", context));
			assert.equal((await ask()).stopReason, "error");
			assert.equal(code.seen.length, 1, "the refused request was never sent");
			cancel();
		});
	});

	it("follows a changed model: the new one fetched and added, the part given again", async () => {
		await withSession(async ({ session, held, models }) => {
			let settings = choosing(held.thing, models[0]!);
			const inUse = new ModelsInUse(
				() => settings,
				() => recordingCode().entry,
				UNWARMED,
			);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(objectsOf(session), onTestHost(give));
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
				UNWARMED,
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
			inUse.attach(objectsOf(session), onTestHost(give));
			await inUse.ready([held], within("the models", context));
			assert.equal(refreshes, 1);
			cancel();
		});
	});

	it("reports a model the provider doesn't offer and doesn't wait for it", async () => {
		await withSession(async ({ session, held }) => {
			const inUse = new ModelsInUse(
				() => choosing(held.thing, own.model("no-such-model")),
				() => recordingCode().entry,
				UNWARMED,
			);
			const { context: give, cancel } = withCancel(context);
			inUse.attach(objectsOf(session), onTestHost(give));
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
				UNWARMED,
			);
			// Never attached: `SessionModels` never arrives.
			const { context: bound, cancel } = withCancel(context);
			const waiting = inUse.ready([held], bound);
			cancel();
			await assert.rejects(waiting, (error: Error) => error.message.includes(held.thing));
		});
	});
});

/** A watchable a case sets: each new value told to every watch (Astra's transitions' driver). */
function settable<T>(initial: T) {
	let value = initial;
	const listeners = new Set<(call: { kind: "value"; value: T }) => Promise<void>>();
	return {
		get value() {
			return value;
		},
		async set(next: T) {
			value = next;
			await Promise.all([...listeners].map((listener) => listener({ kind: "value", value })));
		},
		watch: async (watchContext: { abortSignal?: AbortSignal }) => ({
			value,
			start: (listener: (call: { kind: "value"; value: T }) => Promise<void>) => {
				listeners.add(listener);
				watchContext.abortSignal?.addEventListener("abort", () => listeners.delete(listener), { once: true });
			},
		}),
	};
}

/** The stand-in session. */
const STAND_IN = ids.session("s");

/** The stand-in session's model provider. */
const P = ids.thing("P", ModelProvider);

/**
 * The models in use over a stand-in session: `SessionModels` listing provider `P` (complete), its rows offering `rows`,
 * each definition answered by `define` (the model in use: `m`); held by an effect context the case may end.
 */
function transitions(define: (model: string) => Promise<unknown>, rows: readonly string[] = ["m"]) {
	const info = (id: string, name = id, levels: ModelInfo["thinkingLevels"] = ["off"]) => ({
		model: own.model(id),
		name,
		reasoning: false,
		thinkingLevels: levels,
		contextWindow: 1,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	});
	const providers = settable<readonly ProviderId[]>([P]);
	const complete = settable(true);
	// The provider's models as its list tells them: whole, no more after.
	const offered = settable({ rows: rows.map((id) => info(id)), moreAfter: false });
	// Another plugin's kind's definitions: `WorkerDefinitions` answers them plain.
	const definition = async ({ model }: { model: string }) => ({ kind: "plain", definition: await define(model) });
	// A stand-in worker host whose holds answer the settables (`hold` takes the host from the context).
	const host = {
		hold: (Type: { name: string }) =>
			Type.name === SessionModels.name
				? { providers, complete, release: () => {} }
				: Type.name === WorkerDefinitions.name
					? { definition, release: () => {} }
					: { models: offered, refreshedAt: settable({ kind: "none" }), defined: settable(""), release: () => {} },
	} as unknown as Parameters<typeof withChordHost>[0];
	const objects = objectsOf(STAND_IN);
	const holding = (give: Context) => withChordHost(host, give);
	const inUse = new ModelsInUse(
		() => ({
			model: { provider: P, model: own.model("m"), thinking: "off" },
			location: null,
			conversations: new Map(),
			known: true,
			ended: false,
			main: conversationKey(ROOT_CONVERSATION_ID),
		}),
		() => undefined,
		UNWARMED,
	);
	const effect = withCancel(context);
	inUse.attach(objects, holding(effect.context));
	const ids = () => inUse.models(P).map(({ id }) => id);
	/** New rows offering `next`, each named `<id> <edition>` (another edition: rows that changed though the ids didn't). */
	const offer = (next: readonly string[], edition = "") =>
		offered.set({ rows: next.map((id) => info(id, `${id} ${edition}`.trim())), moreAfter: false });
	/** New rows offering `m` alone, at `levels`. */
	const offerAt = (levels: ModelInfo["thinkingLevels"]) =>
		offered.set({ rows: [info("m", "m", levels)], moreAfter: false });
	return { inUse, providers, offer, offerAt, objects, holding, effect, ids };
}

/** A model's definition as the server answers it. */
const defined = (id: string, version = 1) => ({ id, name: id, provider: "faux", maxTokens: version });

describe("the models in use of a configured provider", () => {
	it("are fetched again when its configuration changes a definition no row shows, and requests bind to the new one", async () => {
		await withSession(async ({ session, held, models }) => {
			const code = recordingCode();
			const model = models[0]!;
			const inUse = new ModelsInUse(
				() => choosing(held.thing, model),
				() => code.entry,
				UNWARMED,
			);
			const { context: give, cancel } = withCancel(context);
			try {
				inUse.attach(objectsOf(session), onTestHost(give));
				const provider = inUse.provider(held);
				await inUse.ready([held], within("the models", context));
				const store = await s.host.get(ModelProviderStore, {}, context);
				await store.setOverride({ provider: held.thing, owner: true, model, patch: { maxTokens: 777 } }, context);
				await eventually(
					async () => inUse.models(held.thing).find(({ id }) => id === model)?.maxTokens,
					(maxTokens) => maxTokens === 777,
				);
				const registry = createModels();
				registry.setProvider(provider);
				const answer = await registry.completeSimple(registry.getModel(held.thing, model) as Model<Api>, {
					messages: [{ role: "user", content: "hello", timestamp: 0 }],
				});
				assert.equal(answer.stopReason, "stop", JSON.stringify(answer));
				assert.deepEqual(code.seen, [{ provider: "anthropic", apiKey: "sk-test" }]);
			} finally {
				cancel();
			}
		});
	});
});

describe("the models in use across changes (Astra's transitions, Opus's probe)", () => {
	it("keeps a model in use defined while its rows change with it still offered, then holds the new definition", async () => {
		let version = 1;
		const t = transitions(async (id) => defined(id, version), ["m", "n"]);
		try {
			await turn();
			assert.deepEqual(t.ids(), ["m"]);
			const seen: string[][] = [];
			t.inUse.listen(() => seen.push(t.ids()));
			version = 2;
			await t.offer(["m"]);
			await turn();
			assert.ok(
				seen.every((ids) => ids.includes("m")),
				`the model in use went missing: ${JSON.stringify(seen)}`,
			);
			assert.equal((t.inUse.models(P)[0] as unknown as { maxTokens: number }).maxTokens, 2);
		} finally {
			t.effect.cancel();
		}
	});

	it("drops a model its rows no longer offer, and fetches it again when it comes back", async () => {
		const t = transitions(async (id) => defined(id));
		try {
			await turn();
			assert.deepEqual(t.ids(), ["m"]);
			await t.offer([]);
			await turn();
			assert.deepEqual(t.ids(), []);
			await t.offer(["m"]);
			await turn();
			assert.deepEqual(t.ids(), ["m"]);
		} finally {
			t.effect.cancel();
		}
	});

	it("discards a slow definition whose provider left meanwhile", async () => {
		const gate = Promise.withResolvers<unknown>();
		const t = transitions(() => gate.promise);
		try {
			await turn();
			await t.providers.set([]);
			gate.resolve(defined("m"));
			await turn();
			assert.deepEqual(t.ids(), []);
		} finally {
			t.effect.cancel();
		}
	});

	it("discards a slow definition whose rows no longer offer it when it comes", async () => {
		const gate = Promise.withResolvers<unknown>();
		const t = transitions(() => gate.promise);
		try {
			await turn();
			await t.offer([]);
			gate.resolve(defined("m"));
			await turn();
			assert.deepEqual(t.ids(), []);
		} finally {
			t.effect.cancel();
		}
	});

	it("lets a stale definition change nothing of the fetch that replaced it: one fetch per rows", async () => {
		const gates: PromiseWithResolvers<unknown>[] = [];
		const t = transitions(() => {
			const gate = Promise.withResolvers<unknown>();
			gates.push(gate);
			return gate.promise;
		});
		try {
			await turn();
			// The rows change (the model still offered, renamed) while the first fetch runs: a second one starts.
			await t.offer(["m"], "renamed");
			await turn();
			assert.equal(gates.length, 2);
			gates[0]!.resolve(defined("m", 1));
			await turn();
			assert.equal(gates.length, 2, "the stale answer started no third fetch");
			gates[1]!.resolve(defined("m", 2));
			await turn();
			assert.equal((t.inUse.models(P)[0] as unknown as { maxTokens: number }).maxTokens, 2);
		} finally {
			for (const gate of gates) gate.resolve(defined("m"));
			t.effect.cancel();
		}
	});

	it("tries a definition that failed to come again at the next reconciliation, loading meanwhile (Opus R1)", async () => {
		let calls = 0;
		const t = transitions(async (id) => {
			calls++;
			if (calls === 1) throw new Error("the link went down");
			return defined(id);
		});
		try {
			await turn();
			assert.deepEqual(t.ids(), []);
			const { context: bound, cancel } = withCancel(context);
			const waiting = t.inUse.ready([], bound);
			await turn();
			assert.deepEqual(t.ids(), ["m"], "ready's reconciliation fetched it again");
			await waiting;
			cancel();
			assert.equal(calls, 2);
		} finally {
			t.effect.cancel();
		}
	});

	it("counts the server's refusal (not offered) as refused for these rows: ready, never fetched again", async () => {
		let calls = 0;
		const t = transitions(async () => {
			calls++;
			throw new PluginError(NOT_OFFERED, "not offered");
		});
		try {
			await turn();
			await t.inUse.ready([], within("ready", context));
			t.inUse.sync();
			await turn();
			assert.equal(calls, 1);
		} finally {
			t.effect.cancel();
		}
	});

	it("fetches nothing again for rows that say the same as before", async () => {
		let calls = 0;
		const t = transitions(async (id) => {
			calls++;
			return defined(id);
		});
		try {
			await turn();
			await t.offer(["m"]);
			await turn();
			assert.equal(calls, 1);
		} finally {
			t.effect.cancel();
		}
	});

	// #13464
	it("fetches again for rows that differ in a model's thinking levels alone", async () => {
		let calls = 0;
		const t = transitions(async (id) => {
			calls++;
			return defined(id);
		});
		try {
			await turn();
			// Another level at the same count, one more, one fewer, then the same again.
			for (const [levels, fetched] of [
				[["low"], 2],
				[["low", "high"], 3],
				[["low"], 4],
				[["low"], 4],
			] as const) {
				await t.offerAt([...levels]);
				await turn();
				assert.equal(calls, fetched, levels.join(", "));
			}
		} finally {
			t.effect.cancel();
		}
	});

	it("follows the rows again under a new effect's hold", async () => {
		const t = transitions(async (id) => defined(id));
		try {
			await turn();
			assert.deepEqual(t.ids(), ["m"]);
			t.effect.cancel();
			const replacement = withCancel(context);
			t.inUse.attach(t.objects, t.holding(replacement.context));
			await turn();
			await t.offer([]);
			await turn();
			assert.deepEqual(t.ids(), []);
			replacement.cancel();
		} finally {
			t.effect.cancel();
		}
	});
});

describe("the models in use after a refresh of their provider's models", () => {
	const providerType = own.providerType("anthropic");
	const model = own.model("new-id");

	/**
	 * Runs `fn` on a server whose Anthropic catalog (a loopback stand-in, newer than the shipped models) lists `new-id`,
	 * with prices at which warming pays off and the short tier `catalog.short` (`short` at first; none while `undefined`),
	 * as it is at each refresh.
	 */
	async function withCatalog(
		fn: (catalog: { short: number | undefined }) => Promise<void>,
		short = 420,
	): Promise<void> {
		const stand = await catalogStandIn();
		await s.close();
		s = await providersServer([], [], { modelCatalogOrigin: stand.origin });
		const catalog: { short: number | undefined } = { short };
		stand.answer = () => ({
			status: 200,
			headers: { "last-modified": "Tue, 01 Dec 2099 12:00:00 GMT", etag: `"${catalog.short}"` },
			body: [
				{
					id: model,
					name: model,
					api: "anthropic-messages",
					provider: providerType,
					baseUrl: "https://example.invalid",
					reasoning: false,
					input: ["text"],
					cost: { input: 80_000, output: 1000, cacheRead: 1000, cacheWrite: 100_000 },
					contextWindow: 128_000,
					maxTokens: 4000,
					...(catalog.short === undefined ? {} : { promptCache: { short: catalog.short } }),
				},
			],
		});
		try {
			await fn(catalog);
		} finally {
			await stand.close();
		}
	}

	/** Refreshes the Anthropic catalog now, in `ctx`. */
	const refreshed = async (ctx: Ctx<PiRoamPrincipal>) =>
		(await ctx.get(ProviderCatalog, { providerType })).refresh({}, ctx);

	it("fetch a model in use again when only its definition changed (its prompt cache tier), no row", async () => {
		await withCatalog(async (catalog) => {
			await withSession(async ({ session, held, ctx }) => {
				const inUse = new ModelsInUse(
					() => choosing(held.thing, model),
					() => recordingCode().entry,
					UNWARMED,
				);
				const { context: give, cancel } = withCancel(context);
				try {
					inUse.attach(objectsOf(session), onTestHost(give));
					const shortOf = () => inUse.models(held.thing).find(({ id }) => id === model)?.promptCache?.short;
					// Defined once the catalog's model is listed.
					await eventually(shortOf, (now) => now === 420);
					catalog.short = 540;
					await refreshed(ctx);
					await eventually(shortOf, (now) => now === 540);
				} finally {
					cancel();
				}
			});
		});
	});

	it("fetch it again at the next hold when the refresh came while none followed (its rows kept by another reader)", async () => {
		await withCatalog(async (catalog) => {
			await withSession(async ({ session, held, ctx }) => {
				const inUse = new ModelsInUse(
					() => choosing(held.thing, model),
					() => recordingCode().entry,
					UNWARMED,
				);
				const first = withCancel(context);
				const shortOf = () => inUse.models(held.thing).find(({ id }) => id === model)?.promptCache?.short;
				// The session's picker keeps the list and the provider's rows held meanwhile.
				const picker = await ctx.get(SessionModels, { workspace: session, agents: "own" });
				await until(picker.complete, (complete) => complete, within("the session's list", ctx));
				const rows = await (await ctx.get(ModelProviderModels, { provider: held.thing })).models.watch(ctx);
				rows.start(async () => {});
				try {
					inUse.attach(objectsOf(session), onTestHost(first.context));
					await eventually(shortOf, (now) => now === 420);
					first.cancel();
					catalog.short = 540;
					await refreshed(ctx);
					const next = withCancel(context);
					try {
						inUse.attach(objectsOf(session), onTestHost(next.context));
						await inUse.ready([held], within("the next hold", context));
						await turn();
						assert.equal(shortOf(), 540);
					} finally {
						next.cancel();
					}
				} finally {
					first.cancel();
					await rows.stop();
				}
			});
		});
	});

	it("send no refresh of a run armed before its model's provider dropped the tier", async () => {
		// The server's real timers (its catalog's check schedule) are counted with none of a server running: none is left
		// armed once the case's server closed, also one cleared inside the mocked window (rule 10).
		await s.close();
		const before = armedTimers();
		await withCatalog(async (catalog) => {
			await withSession(async ({ session, held, ctx }) => {
				let harness: Harness | undefined;
				let busy = 0;
				const models = createModels();
				const warming = new CacheWarming({
					warm: () => true,
					harness: () => harness,
					models: () => models,
					busy: (delta) => {
						busy += delta;
					},
				});
				const code = recordingCode();
				const inUse = new ModelsInUse(
					() => choosing(held.thing, model),
					() => code.entry,
					warming,
				);
				const effect = withCancel(context);
				try {
					inUse.attach(objectsOf(session), onTestHost(effect.context));
					const current = () => inUse.models(held.thing).find(({ id }) => id === model);
					await eventually(current, (now) => now?.promptCache?.short === 300);
					models.setProvider(inUse.provider(held));
					const registry = createRegistry();
					registry.install(defineExtension({ name: "cache", hooks: warming.hooks }));
					mockClock({ apis: ["Date", "setTimeout"], now: Date.now() + 1000 });
					harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
					const root = await harness.root(context, { agent: { model: { provider: held.thing, modelId: model } } });
					const input = await root.submit({ type: "input", content: "first question" }, context);
					assert.equal((await input.wait(context)).status, "done");
					await turn();
					assert.equal(busy, 1);
					assert.equal(code.seen.length, 1);
					catalog.short = undefined;
					const dropped = Promise.withResolvers<void>();
					inUse.listen(() => {
						if (current() !== undefined && current()?.promptCache === undefined) dropped.resolve();
					});
					await refreshed(ctx);
					await dropped.promise;
					for (let i = 0; i < 6; i++) {
						mock.timers.tick(270_000);
						// The refresh's reads, its auth and its request run on, the clock moving a little (they wait on timers).
						for (let step = 0; step < 50; step++) {
							mock.timers.tick(10);
							await turn();
						}
					}
					assert.equal(code.seen.length, 1, "no refresh of a model offering no tier any more");
				} finally {
					warming.close();
					await harness?.close(context);
					mock.timers.reset();
					effect.cancel();
				}
			});
			// 5-minute entries: refreshed every 270 s while the tier lasts.
		}, 300);
		await s.close();
		await eventually(
			async () => armedTimers(),
			(armed) => armed <= before,
		);
	});
});

/** The timers armed in this process now that keep it running (`Timeout`s), the case's own among them. */
function armedTimers(): number {
	return process.getActiveResourcesInfo().filter((resource) => resource === "Timeout").length;
}

/**
 * node:test's mock timers over `options`, a real timer cleared meanwhile cleared for real: the server armed its own
 * before (its catalog's check schedule, which a refresh moves inside the window), and the mock's `clearTimeout` leaves
 * a timer it didn't make armed, past the server's close. Ended by `mock.timers.reset()`, which puts back the real one.
 */
function mockClock(options: Parameters<typeof mock.timers.enable>[0]): void {
	const real = globalThis.clearTimeout;
	mock.timers.enable(options);
	const mocked = globalThis.clearTimeout;
	globalThis.clearTimeout = ((timer: Parameters<typeof clearTimeout>[0]) => {
		mocked(timer);
		// A mock's timer is no Node timer: the real `clearTimeout` leaves it alone.
		real(timer);
	}) as typeof clearTimeout;
}

describe("a request whose configuration moves while its key resolves", () => {
	// A reviewer's reproduction: a key change kept the model's revision, and the worker waited for a new one that never
	// came, failing after the request's budget instead of sending with the current key.
	it("goes out with the current key when the model's definition stayed the same", async () => {
		await withSession(async ({ session, held, models }) => {
			const dir = await mkdtemp(join(tmpdir(), "pi-roam-key-change-"));
			const { context: give, cancel } = withCancel(context);
			try {
				const model = models[0]!;
				const store = await s.host.get(ModelProviderStore, {}, context);
				const account = await s.host.get(
					ModelProviderAccount,
					{ provider: held.thing, providerType: own.providerType("anthropic") },
					context,
				);
				const slow = `!echo started > '${dir}/start'; while ! test -f '${dir}/ready'; do sleep 0.02; done; echo test-one`;
				const config = await store.setKeyValue(
					{ provider: held.thing, keyValue: slow, revision: NO_CONFIG },
					context,
				);
				const before = await account.bound({ model }, context);
				assert.ok(before?.revision !== undefined, "the model is bound before the key changes");
				const code = recordingCode();
				const inUse = new ModelsInUse(
					() => choosing(held.thing, model),
					() => code.entry,
					UNWARMED,
				);
				inUse.attach(objectsOf(session), onTestHost(give));
				const registry = createModels();
				registry.setProvider(inUse.provider(held));
				await inUse.ready([held], within("the models", context));
				const pending = registry.completeSimple(registry.getModel(held.thing, model)!, {
					messages: [{ role: "user", content: "hi", timestamp: 0 }],
				});
				await eventually(
					() =>
						readFile(join(dir, "start")).then(
							() => true,
							() => false,
						),
					(seen) => seen,
				);
				await store.setKeyValue(
					{ provider: held.thing, keyValue: "!echo test-two", revision: config.revision },
					context,
				);
				await writeFile(join(dir, "ready"), "ready");
				assert.equal((await account.bound({ model }, context))?.revision, before.revision, "the same definition");
				const answer = await pending;
				assert.equal(answer.stopReason, "stop", answer.errorMessage);
				assert.equal(code.seen[0]?.apiKey, "test-two");
			} finally {
				cancel();
				await rm(dir, { recursive: true, force: true });
			}
		});
	});
});

/** What a worker-level case gets: its session's held provider, the store, a folder of its own and its requests. */
type Requests = {
	readonly session: SessionId;
	readonly held: InterfaceHeld<typeof ModelProvider>;
	readonly store: Reference<typeof ModelProviderStore>;
	readonly account: Reference<typeof ModelProviderAccount>;
	readonly code: ReturnType<typeof recordingCode>;
	readonly inUse: ModelsInUse;
	readonly dir: string;
	/** Sends one request of `model` through the worker's providers, as the harness does. */
	ask(model: ModelId): Promise<AssistantMessage>;
	/** Waits until the key's command wrote `name` into the case's folder. */
	wrote(name: string): Promise<void>;
};

/**
 * Runs `fn` with the session's providers on its worker (the real server's objects, the session's own principal): the
 * models in use following `chosen` (the model the settings name), request code recording what it was sent.
 */
async function requesting(chosen: (models: readonly ModelId[]) => ModelId, fn: (r: Requests) => Promise<void>) {
	await withSession(async ({ session, held, models }) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-worker-requests-"));
		const { context: give, cancel } = withCancel(context);
		try {
			const store = await s.host.get(ModelProviderStore, {}, context);
			const account = await s.host.get(
				ModelProviderAccount,
				{ provider: held.thing, providerType: own.providerType("anthropic") },
				context,
			);
			const code = recordingCode();
			let model = chosen(models);
			const inUse = new ModelsInUse(
				() => choosing(held.thing, model),
				() => code.entry,
				UNWARMED,
			);
			inUse.attach(objectsOf(session), onTestHost(give));
			const registry = createModels();
			registry.setProvider(inUse.provider(held));
			const ask = async (asked: ModelId) => {
				model = asked;
				inUse.sync();
				await eventually(
					async () => registry.getModel(held.thing, asked),
					(found) => found !== undefined,
				);
				return registry.completeSimple(registry.getModel(held.thing, asked)!, {
					messages: [{ role: "user", content: "hi", timestamp: 0 }],
				});
			};
			const wrote = (name: string) =>
				eventually(
					() =>
						readFile(join(dir, name)).then(
							() => true,
							() => false,
						),
					(seen) => seen,
				).then(() => {});
			await fn({ session, held, store, account, code, inUse, dir, ask, wrote });
		} finally {
			cancel();
			await rm(dir, { recursive: true, force: true });
		}
	});
}

/** A key command that writes its pid into `dir`/started, waits for `dir`/ready, then prints `key`. */
const slowKey = (dir: string, key: string) =>
	`!echo $$ > '${dir}/started'; while ! test -f '${dir}/ready'; do sleep 0.02; done; rm -f '${dir}/started'; echo ${key}`;

describe("the worker's requests across changes (design §5's harness and availability cases)", () => {
	it("a failing key command: its problem shown, the provider still available, the next request after a repair works and clears it", async () => {
		await requesting(
			(models) => models[0]!,
			async ({ held, store, code, inUse, ask }) => {
				const model = (await held.ref.models.watch(context)).value.rows[0]!.model;
				const failed = await store.setKeyValue(
					{ provider: held.thing, keyValue: "!exit 3", revision: NO_CONFIG },
					context,
				);
				const first = await ask(model);
				assert.equal(first.stopReason, "error");
				const problem = await until(
					store.problems,
					(now) => Object.hasOwn(now, held.thing),
					within("the provider's problem", context),
				);
				assert.equal(problem[held.thing]?.problem.kind, "failed");
				// Availability is the plain status: no call, no command, the provider still offered.
				const auth = await inUse.provider(held).auth.apiKey!.check!({
					ctx: { env: async () => undefined, fileExists: async () => false },
					signal: new AbortController().signal,
				});
				assert.deepEqual(auth, { type: "api_key" });
				await store.setKeyValue(
					{ provider: held.thing, keyValue: "!echo fixed", revision: failed.revision },
					context,
				);
				const second = await ask(model);
				assert.equal(second.stopReason, "stop", second.errorMessage);
				assert.equal(code.seen.at(-1)?.apiKey, "fixed");
				assert.equal(Object.hasOwn(store.problems.value, held.thing), false, "its problem cleared");
			},
		);
	});

	it("a change of a definition its summary doesn't show: the next request goes with the new definition and its auth", async () => {
		await requesting(
			(models) => models[0]!,
			async ({ held, store, code, ask }) => {
				const model = (await held.ref.models.watch(context)).value.rows[0]!.model;
				await store.setKeyValue({ provider: held.thing, keyValue: "!echo k1", revision: NO_CONFIG }, context);
				assert.equal((await ask(model)).stopReason, "stop");
				const config = await store.configs.one.page({ provider: held.thing }, 1, context);
				await store.setOverride({ provider: held.thing, owner: true, model, patch: { maxTokens: 1234 } }, context);
				assert.notEqual(config.items[0]?.revision, undefined);
				const answer = await ask(model);
				assert.equal(answer.stopReason, "stop", answer.errorMessage);
				assert.equal(code.sent.at(-1)?.maxTokens, 1234, "the new definition");
				assert.equal(code.seen.at(-1)?.apiKey, "k1", "with its auth");
			},
		);
	});

	it("a route change while its key's command runs: the command stopped, the request sent once more to the new address", async () => {
		await requesting(
			(models) => models[0]!,
			async ({ held, store, code, dir, ask, wrote }) => {
				const model = (await held.ref.models.watch(context)).value.rows[0]!.model;
				await store.setKeyValue(
					{ provider: held.thing, keyValue: slowKey(dir, "k"), revision: NO_CONFIG },
					context,
				);
				const pending = ask(model);
				await wrote("started");
				const pid = Number(await readFile(join(dir, "started"), "utf8"));
				await store.setConnection(
					{ provider: held.thing, owner: true, patch: { baseUrl: "https://proxy.example/v1" } },
					context,
				);
				await eventually(
					async () => alive(pid),
					(running) => !running,
				);
				await writeFile(join(dir, "ready"), "");
				const answer = await pending;
				assert.equal(answer.stopReason, "stop", answer.errorMessage);
				assert.equal(code.sent.at(-1)?.baseUrl, "https://proxy.example/v1");
				assert.equal(code.seen.at(-1)?.apiKey, "k");
			},
		);
	});

	it("a model removed while its key's command runs: the request ends, nothing sent", async () => {
		await requesting(
			() => own.model("mine"),
			async ({ held, store, code, dir, ask, wrote }) => {
				await store.setModel(
					{ provider: held.thing, owner: true, model: own.model("mine"), definition: { id: "mine" } },
					context,
				);
				await store.setKeyValue(
					{ provider: held.thing, keyValue: slowKey(dir, "k"), revision: await revisionOf(held.thing) },
					context,
				);
				const pending = ask(own.model("mine"));
				await wrote("started");
				await store.setModel(
					{ provider: held.thing, owner: true, model: own.model("mine"), definition: null },
					context,
				);
				await writeFile(join(dir, "ready"), "");
				const answer = await pending;
				assert.equal(answer.stopReason, "error");
				assert.equal(code.sent.length, 0, "nothing sent");
			},
		);
	});

	it("Use taken back while its key's command runs: no auth, the command stopped", async () => {
		await requesting(
			(models) => models[0]!,
			async ({ session, held, store, code, dir, ask, wrote }) => {
				const model = (await held.ref.models.watch(context)).value.rows[0]!.model;
				await store.setKeyValue(
					{ provider: held.thing, keyValue: slowKey(dir, "k"), revision: NO_CONFIG },
					context,
				);
				const pending = ask(model);
				await wrote("started");
				const pid = Number(await readFile(join(dir, "started"), "utf8"));
				await s.things.setRole(
					{
						workspace: session,
						thing: held.thing,
						party: { kind: "agent", session },
						role: "none",
						source: BY,
						by: BY,
					},
					context,
				);
				const answer = await pending;
				assert.equal(answer.stopReason, "error");
				await eventually(
					async () => alive(pid),
					(running) => !running,
				);
				assert.equal(code.sent.length, 0, "nothing sent");
			},
		);
	});
});

/** Model provider `provider`'s configuration revision now (none: `NO_CONFIG`). */
async function revisionOf(provider: ProviderId) {
	const store = await s.host.get(ModelProviderStore, {}, context);
	return (await store.configs.one.page({ provider }, 1, context)).items[0]?.revision ?? NO_CONFIG;
}

/** Whether process `pid` still runs. */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** Who writes the cases' roles. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
