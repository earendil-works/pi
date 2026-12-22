// Which model providers reach agents (`session-models.ts`): `SessionModels { workspace, agents: "own" }` lists the
// model providers the session's agent may Use, nearest last, complete only once each listed one's rows are in; it
// follows a withhold live; everyone the session's agent thing lets in (`SessionAccess`) reads the list, the session's
// own worker and the server also get one model's definition (refused for a provider not listed or a model it doesn't
// offer) and the merged rows filtered by a search; of a workspace that is no session it lists none. `agents: "new"`
// lists what a new session's agents there would get, for anyone present there. Each listed provider is named by its
// thing ("Personal Anthropic"; `names` and the rows' `name`), its pi-ai provider's name beside it, so two logins of one
// provider are told apart. `ModelProviderModels` names the provider, never the thing, follows the thing's own `models`
// list row by row (an unchanged model keeping its row; the session's list follows it), and lists no models of a thing
// removed while followed, reporting no failure.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	arr,
	type Contract,
	type Ctx,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	followMembers,
	invalid,
	method,
	obj,
	type ParamsOf,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { FauxModelProvider, fauxServer } from "../../../test/faux-model-provider.ts";
import { collected } from "../../../test/until.ts";
import { builtInModelProviders, DEFAULT_PROMPT_CACHE, ModelInfo, ModelProvider, SessionModels } from "../contract.ts";
import { ModelRows, modelRows } from "../model-rows.ts";
import { SessionModelSet } from "../own.server.ts";
import { ModelProviderModels, NOT_OFFERED } from "../own.ts";
import { drivenProvider } from "./driven-provider.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;
const OpenAI = builtInModelProviders().find(({ name }) => name === "pi.providers.openai")!;

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer();
});

afterEach(() => s.close());

/** Runs `fn` with `Type` at `params` held as `principal`. */
const holding = <C extends Contract, T>(
	principal: PiRoamPrincipal,
	Type: C,
	params: ParamsOf<C>,
	fn: (ref: Reference<C>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
) => s.host.root(async (ctx) => fn(await ctx.get(Type, params, { readyTimeout: 2000 }), ctx), context, { principal });

/** `ref`'s providers once complete. */
const completed = async (ref: Reference<typeof SessionModels>, what: string) => {
	await until(ref.complete, (complete) => complete, within(what, context));
	return ref.providers.value;
};

/** Session `session`'s worker. */
const worker = (session: SessionId): PiRoamPrincipal => ({ kind: "worker", session });

/** Who writes the cases' rows. */
const BY_MAKER = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

describe("SessionModels", () => {
	it("lists the model providers the session's agent may Use, nearest last, once their rows are in", async () => {
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const far = await s.make(ann, s.pi, OpenAI, "Far");
		const near = await s.make(ann, s1, Anthropic, "Near");
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref) => {
			assert.deepEqual(await completed(ref, "the list"), [far, near]);
		});
	});

	it("follows a withheld Use live", async () => {
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const near = await s.make(ann, s1, Anthropic);
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref) => {
			assert.deepEqual(await completed(ref, "the list"), [near]);
			// The agents' None row on it, where it lives: no Use.
			await s.things.setRole(
				{
					workspace: s1,
					thing: near,
					party: { kind: "agent", session: s1 },
					role: "none",
					source: BY_MAKER,
					by: BY_MAKER,
				},
				context,
			);
			await until(ref.providers, (providers) => providers.length === 0, within("the withhold", context));
		});
	});

	it("gives the session's own worker one model's definition, refused for a model not offered or a provider not listed", async () => {
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const near = await s.make(ann, s1, Anthropic);
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref, ctx) => {
			await completed(ref, "the list");
			const [rows] = await ref.list!({}, ctx);
			const model = rows!.models[0]!.model;
			const definition = (await ref.definition!({ provider: near, model }, ctx)) as { id: string; provider: string };
			assert.deepEqual([definition.id, definition.provider], [model, "anthropic"]);
			const notOffered = (error: { readonly code?: unknown }) => error.code === NOT_OFFERED;
			await assert.rejects(ref.definition!({ provider: near, model: own.model("no-such-model") }, ctx), notOffered);
			await assert.rejects(
				ref.definition!({ provider: ids.thing("elsewhere", ModelProvider), model }, ctx),
				notOffered,
			);
		});
	});

	it("lets in whom the session's agent thing lets in, without the worker's tick; denies the rest", async () => {
		const ann = await s.person("Ann");
		const kim = await s.person("Kim");
		const s1 = await s.workspace("s1");
		const near = await s.make(ann, s1, Anthropic);
		await s.agent(s1, kim, true);
		// Ann, an Editor in Pi, is let in on the session's agent thing from above: a None row there takes her out.
		await s.agent(s1, ann, false);
		await holding(kim, SessionModels, { workspace: s1, agents: "own" }, async (ref) => {
			assert.deepEqual(await completed(ref, "the list"), [near]);
			assert.equal(ref.definition, undefined);
			assert.equal(ref.list, undefined);
		});
		await refused(
			holding(ann, SessionModels, { workspace: s1, agents: "own" }, async () => null),
			"forbidden",
		);
	});

	it("lists none of a workspace that is no session: it has no such agents", async () => {
		const ann = await s.person("Ann");
		await s.make(ann, s.pi, Anthropic);
		await holding({ kind: "server" }, SessionModels, { workspace: s.pi, agents: "own" }, async (ref) => {
			assert.deepEqual(await completed(ref, "Pi's own list"), [], "no agents of a session Pi");
		});
	});

	it("of a session follows its own agents, not a new session's there", async () => {
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const far = await s.make(ann, s.pi, Anthropic);
		// s1's own agents let go of Use on it where it lives; a new session's agents in s1 would still get it.
		await s.things.setRole(
			{
				workspace: s.pi,
				thing: far,
				party: { kind: "agent", session: s1 },
				role: "none",
				source: BY_MAKER,
				by: BY_MAKER,
			},
			context,
		);
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref) => {
			assert.deepEqual(await completed(ref, "the session's list"), [], "the session's own agents may not Use it");
		});
		await holding({ kind: "server" }, SessionModels, { workspace: s.pi, agents: "new" }, async (ref) => {
			assert.deepEqual(await completed(ref, "Pi's list"), [far], "a new session's agents in Pi may");
		});
	});
});

describe("the provider sets' memory", () => {
	it("lets a session's computation go after its last holder", async () => {
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		await s.make(ann, s1, Anthropic);
		const kept = await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref, ctx) => {
			await completed(ref, "the list");
			return new WeakRef(await ref.list!({}, ctx));
		});
		const rows = await holding({ kind: "server" }, SessionModelSet, { workspace: s1, agents: "own" }, async (ref) => {
			await until(ref.set, (set) => set.complete, within("the set", context));
			return new WeakRef(ref.set.value.rows);
		});
		assert.ok(await collected([kept, rows]), "the set's rows outlived its holders");
	});
});

describe("a model provider whose kind is uninstalled", () => {
	it("leaves the session's list while its thing stays, and comes back when the kind is reinstalled", async () => {
		await s.close();
		s = await providersServer([], [{ name: "pi.test-model-provider", facet: fauxServer }]);
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const thing = await testModelProvider(s, { workspace: s1, by: ann }, context);
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref) => {
			assert.deepEqual(await completed(ref, "the list"), [thing]);
			await s.w.reload(
				"pi.test-model-provider",
				context,
				defineFacet(() => {}),
			);
			await until(ref.providers, (providers) => providers.length === 0, within("the kind gone", context));
			assert.equal((await s.things.thing(thing, context)) === undefined ? 0 : 1, 1, "its thing stays");
			await s.w.reload("pi.test-model-provider", context, fauxServer);
			await until(ref.providers, (providers) => providers.includes(thing), within("the kind back", context));
		});
	});
});

describe("a model provider whose object fails", () => {
	it("is left out, so the session's list completes without it instead of waiting for good", async () => {
		await s.close();
		// The provider's object can't be made (its module won't load, say): its models never come.
		const broken = defineFacet((host) =>
			thingServer(host, FauxModelProvider, {
				implement: () => {
					throw new Error("the provider's module won't load");
				},
			}),
		);
		s = await providersServer([], [{ name: "pi.test-model-provider", facet: broken }]);
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const near = await s.make(ann, s1, Anthropic, "Near");
		await testModelProvider(s, { workspace: s1, by: ann }, context);
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref) => {
			assert.deepEqual(await completed(ref, "the list without the broken one"), [near]);
		});
	});

	it("leaves the list once its rows fail after it was listed, and comes back once they work again", async () => {
		await s.close();
		const driven = drivenProvider("rows");
		s = await providersServer([], [driven.facet]);
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const thing = await testModelProvider(s, { workspace: s1, by: ann }, context);
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref) => {
			assert.deepEqual(await completed(ref, "the list"), [thing]);
			driven.fail();
			await until(ref.providers, (now) => now.length === 0, within("the failing provider left out", context));
			assert.equal(ref.complete.value, true, "the list doesn't wait for it");
			driven.heal();
			await until(ref.providers, (now) => now.includes(thing), within("the provider back", context));
		});
	});
});

describe("a model provider whose models can't be listed", () => {
	it("is listed with none and its words, and the session's list doesn't wait for it", async () => {
		await s.close();
		s = await providersServer([], [drivenProvider("unlisted").facet]);
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const near = await s.make(ann, s1, Anthropic, "Near");
		const unlisted = await testModelProvider(s, { workspace: s1, by: ann }, context);
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref, ctx) => {
			const providers = await completed(ref, "the list with both");
			assert.deepEqual(providers.toSorted(), [near, unlisted].toSorted());
			const rows = await ref.list!({}, ctx);
			assert.deepEqual(rows.find(({ provider }) => provider === unlisted)?.models, []);
		});
		await holding(ann, FauxModelProvider.contract, { workspace: s1, thing: unlisted }, async (ref) => {
			assert.equal(ref.info.value.catalog.kind, "failed");
		});
	});
});

describe("SessionModels of a new session's agents", () => {
	it("lists what a new session's agents get there, for anyone present there", async () => {
		const ann = await s.person("Ann");
		const far = await s.make(ann, s.pi, Anthropic);
		await holding(ann, SessionModels, { workspace: s.pi, agents: "new" }, async (ref) => {
			assert.deepEqual(await completed(ref, "the list"), [far]);
			assert.equal(ref.definition, undefined, "a person gets no definition");
		});
		const s1 = await s.workspace("s1");
		const leo = await s.person("Leo", s1);
		await refused(
			holding(leo, SessionModels, { workspace: s.pi, agents: "new" }, async () => null),
			"forbidden",
		);
	});
});

describe("SessionModels' names", () => {
	it("names each listed provider by its thing, so two logins of one provider are told apart", async () => {
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const work = await s.make(ann, s.pi, Anthropic, "Work key");
		const personal = await s.make(ann, s1, Anthropic, "Personal Anthropic");
		await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (ref, ctx) => {
			assert.deepEqual(await completed(ref, "the list"), [work, personal]);
			followMembers(ref, ["listed"]);
			const listed = await until(ref.listed, (list) => list.rows.length === 2, within("the listed names", ctx));
			assert.deepEqual(
				listed.rows.map(({ provider, name, at }) => [provider, name, at]),
				[
					[work, "Work key", 0],
					[personal, "Personal Anthropic", 1],
				],
			);
			const rows = await ref.list!({}, ctx);
			assert.deepEqual(
				rows.map(({ name, providerName }) => [name, providerName]),
				[
					["Work key", "Anthropic"],
					["Personal Anthropic", "Anthropic"],
				],
			);
			// A search finds a login by its own name and by its provider's.
			assert.deepEqual(
				(await ref.list!({ query: "personal" }, ctx)).map(({ provider }) => provider),
				[personal],
			);
			assert.equal((await ref.list!({ query: "anthropic" }, ctx)).length, 2);
		});
	});
});

/** A model's summary, named `name`. */
const model = (name: string): ModelInfo => ({
	model: own.model(name),
	name,
	reasoning: false,
	thinkingLevels: ["off"],
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** The test model provider's models as a test sets them (`set`): every thing of its kind lists them. */
const ChangingModels = plugin("pi.test-model-provider").local("test-changing-models", {
	version: 1,
	params: {},
	members: { rows: ModelRows, set: method(obj({ models: arr(ModelInfo) })) },
});

/** The test model provider kind, its models `ChangingModels`' (first model "a"). */
const changingProvider = defineFacet((host) => {
	host.serve(ChangingModels, (_params, self) => {
		const models = self.writable<ModelInfo[]>([model("a")]);
		return {
			rows: modelRows(
				self,
				self.derive([models], ([now]) => now),
			),
			set: async ({ models: next }) => {
				models.set(next);
				return null;
			},
		};
	});
	thingServer(host, FauxModelProvider, {
		implement: ({ self }) => ({
			info: constant({
				providerType: own.providerType("faux"),
				providerName: "Changing",
				method: "api_key" as const,
				status: "signedIn" as const,
				catalog: { kind: "listed" as const },
			}),
			models: self.list("models", self.get(ChangingModels, {}).rows).value,
			authorize: async () => ({ auth: { apiKey: "test" } }),
			signInAgain: async () => {
				throw invalid("args", "nothing to sign in to");
			},
			modelsRefreshedAt: constant({ kind: "none" as const }),
			refreshModels: async () => {
				throw invalid("args", "nothing to refresh");
			},
			promptCache: constant(DEFAULT_PROMPT_CACHE),
			setPromptCache: async () => {
				throw invalid("args", "its prompt cache settings are fixed");
			},
		}),
	});
});

describe("a model provider whose models change", () => {
	it("changes its ModelProviderModels row by row, and the session's list follows", async () => {
		await s.close();
		s = await providersServer([], [{ name: "pi.test-model-provider", facet: changingProvider }]);
		const ann = await s.person("Ann");
		const s1 = await s.workspace("s1");
		const thing = await testModelProvider(s, { workspace: s1, by: ann }, context);
		const names = (rows: readonly ModelInfo[]) => rows.map(({ name }) => name);
		await holding({ kind: "server" }, ModelProviderModels, { provider: thing }, async (ref, ctx) => {
			const watch = await ref.models.watch(ctx);
			const [a] = (await until(ref.models, ({ rows }) => rows.length === 1, within("its model", ctx))).rows;
			const frames: unknown[] = [];
			watch.start(async (call) => void frames.push(call.kind === "value" ? call.ops : call.kind));
			await holding(worker(s1), SessionModels, { workspace: s1, agents: "own" }, async (session, ctx) => {
				assert.deepEqual(await completed(session, "the list"), [thing]);
				const listed = async () => names((await session.list!({}, ctx))[0]!.models);
				assert.deepEqual(await listed(), ["a"]);
				const models = await ctx.get(ChangingModels, {});
				await models.set({ models: [model("a"), model("b")] }, ctx);
				const { rows } = await until(ref.models, ({ rows }) => rows.length === 2, within("its new model", ctx));
				assert.deepEqual(names(rows), ["a", "b"]);
				assert.equal(rows[0], a, "the unchanged model keeps its row");
				// One frame: the new model put in after it, nothing else sent.
				assert.deepEqual(frames, [[["p", ["rows"], 1, 0, [rows[1]]]]]);
				const set = (await ctx.get(SessionModelSet, { workspace: s1, agents: "own" })).set;
				await until(set, (now) => now.rows[0]?.models.length === 2, within("the session's list", ctx));
				assert.deepEqual(await listed(), ["a", "b"]);
			});
			await watch.stop();
		});
	});
});

describe("ModelProviderModels", () => {
	it("sends its rows only while followed, the same array to every holder on a host", async () => {
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		await holding(ann, ModelProviderModels, { provider: thing }, async (ref) => {
			await until(ref.providerName, (name) => name === "Anthropic", within("its name", context));
			assert.throws(
				() => ref.models.value,
				/only while something follows it/,
				"nothing computed or sent while unwatched",
			);
		});
		const [one, two] = await Promise.all(
			[0, 1].map(() =>
				holding({ kind: "server" }, ModelProviderModels, { provider: thing }, async (ref, ctx) => {
					const watch = await ref.models.watch(ctx);
					const rows = await until(ref.models, (models) => models !== undefined, within("the rows", context));
					await watch.stop();
					return rows;
				}),
			),
		);
		assert.equal(one, two);
	});

	it("names the provider, never the thing, and lists the account's models for any signed-in person", async () => {
		const ann = await s.person("Ann");
		const bob = await s.person("Bob");
		const thing = await s.make(ann, s.pi, Anthropic, "Anna's work key");
		await holding(bob, ModelProviderModels, { provider: thing }, async (ref, ctx) => {
			const watch = await ref.models.watch(ctx);
			const { rows: models } = await until(ref.models, (list) => list.rows.length > 0, within("the rows", context));
			assert.equal(ref.providerName.value, "Anthropic");
			assert.ok(models.every(({ model, name }) => model.length > 0 && name.length > 0));
			await watch.stop();
		});
	});

	it("lists no models of a thing removed while its models are followed, and reports no failure", async () => {
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		await holding(ann, ModelProviderModels, { provider: thing }, async (ref, ctx) => {
			const watch = await ref.models.watch(ctx);
			await until(ref.models, (list) => list.rows.length > 0, within("the rows", context));
			// Its next call: the rows, or a failure.
			const next = Promise.withResolvers<readonly unknown[] | "failed">();
			watch.start(async (call) => next.resolve(call.kind === "value" ? call.value.rows : "failed"));
			// Removed: the server's hold of the thing is denied, nothing of it given any more.
			await s.things.remove({ workspace: s.pi, thing }, context);
			const rows = await next.promise;
			// A failure is reported on a microtask of its batch: let those run.
			await new Promise(setImmediate);
			assert.deepEqual(rows, []);
			assert.deepEqual(
				s.w.errors.filter(({ kind }) => kind === "follow_failed"),
				[],
			);
			await watch.stop();
		});
	});
});
