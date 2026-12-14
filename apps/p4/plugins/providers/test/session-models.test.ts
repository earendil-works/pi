// Which model providers reach agents (`session-models.ts`): `SessionModels { workspace, agents: "own" }` lists the
// model providers the session's agent may Use, nearest last, complete only once each listed one's rows are in; it
// follows a withhold live; everyone the session's agent thing lets in (`SessionAccess`) reads the list, the session's
// own worker and the server also get one model's definition (refused for a provider not listed or a model it doesn't
// offer) and the merged rows filtered by a search; of a workspace that is no session it lists none. `agents: "new"`
// lists what a new session's agents there would get, for anyone present there. Each listed provider is named by its
// thing ("Personal Anthropic"; `names` and the rows' `name`), its pi-ai provider's name beside it, so two logins of one
// provider are told apart. `ModelProviderModels` names the provider, never the thing, and lists no models of a thing
// removed while followed, reporting no failure.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Contract,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	followMembers,
	type P4Principal,
	type ParamsOf,
	type Reference,
	type SessionId,
	until,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { ids, refused, testModelProvider, within } from "@earendil-works/p4/v1/testing";
import { FauxModelProvider, fauxServer } from "../../../test/faux-model-provider.ts";
import { collected } from "../../../test/until.ts";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV1, SessionModels } from "../contract.ts";
import { SessionModelSet } from "../own.server.ts";
import { ModelProviderModels, NOT_OFFERED } from "../own.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;
const OpenAI = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.openai")!;

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer();
});

afterEach(() => s.close());

/** Runs `fn` with `Type` at `params` held as `principal`. */
const holding = <C extends Contract, T>(
	principal: P4Principal,
	Type: C,
	params: ParamsOf<C>,
	fn: (ref: Reference<C>, ctx: Ctx<P4Principal>) => Promise<T>,
) => s.host.root(async (ctx) => fn(await ctx.get(Type, params, { readyTimeout: 2000 }), ctx), context, { principal });

/** `ref`'s providers once complete. */
const completed = async (ref: Reference<typeof SessionModels>, what: string) => {
	await until(ref.complete, (complete) => complete, within(what, context));
	return ref.providers.value;
};

/** Session `session`'s worker. */
const worker = (session: SessionId): P4Principal => ({ kind: "worker", session });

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
				ref.definition!({ provider: ids.thing("elsewhere", ModelProviderV1), model }, ctx),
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
