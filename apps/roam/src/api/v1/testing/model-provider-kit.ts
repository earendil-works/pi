// The contract test kit of a model provider kind (`ModelProvider`): what every implementation keeps, as cases a
// plugin's test runs against a provider of its kind that a person made and signed in.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	type Contract,
	BACKGROUND_CONTEXT as context,
	type Host,
	type InterfaceRef,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelId,
	type ModelProvider,
	type ProviderId,
} from "@earendil-works/pi-roam/v1/providers";
import { ModelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { within } from "./waits.ts";

/** A person, as the kit's cases hold the provider. */
type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

/** A provider under test: the host it lives on, where, its kind's contract, and who holds it. */
export type ModelProviderUnderTest = {
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	/** Its kind, implementing `ModelProvider`: the cases hold the provider through its contract. */
	readonly Kind: { readonly contract: Contract };
	readonly workspace: WorkspaceId;
	readonly provider: ProviderId;
	/** The person who made it and signed it in (its Admin: Manage). */
	readonly maker: Person;
	/** A person let in on it who is not its Admin (Read). */
	readonly reader: Person;
	/** A person not let in on it. */
	readonly outsider: Person;
	/** A session's agents there (Use). */
	readonly agent: Extract<PiRoamPrincipal, { kind: "worker" }>;
	/**
	 * What a request of a provider whose auth is per model names (`ModelProvider`): a model it offers and the revision
	 * of its definition now. Given for a configured provider; none for one that answers `authorize({})`.
	 */
	readonly request?: { readonly model: ModelId; readonly revision: string };
};

/** Defines the cases of `ModelProvider`'s contract for what `setup` makes, fresh for each case, under `name`. */
export function modelProviderCases(name: string, setup: (t: TestContext) => Promise<ModelProviderUnderTest>): void {
	describe(`${name}: a model provider's info, auth and sign-in`, () => {
		it("shows everyone let in its info (its pi-ai provider, signed in, its models listed) and every model once, by name", async (t) => {
			const under = await setup(t);
			const { info, list } = await holding(under, under.reader, async (ref) => {
				const models = await ref.models.watch(context);
				const read = { info: ref.info.value, list: models.value };
				await models.stop();
				return read;
			});
			assert.ok(info.providerType.length > 0 && info.providerName.length > 0);
			assert.equal(info.status, "signedIn");
			assert.deepEqual(info.catalog, { kind: "listed" });
			// Read whole: no first page that hides the rest.
			assert.equal(list.moreAfter, false, "the list holds every model");
			const models = list.rows.map(({ model }) => model);
			assert.equal(new Set(models).size, models.length, `models named once: ${models.join(", ")}`);
			const sorted = list.rows.toSorted((a, b) => ModelRows.compare(a, b)).map(({ model }) => model);
			assert.deepEqual(models, sorted, "listed by name, then id");
			for (const { model, thinkingLevels } of list.rows) {
				const ordered = THINKING_LEVELS.filter((level) => thinkingLevels.includes(level));
				assert.deepEqual(thinkingLevels, ordered, `${model}'s thinking levels, each once, in order`);
			}
		});

		it("gives the agents one request's auth (Use), and a person none", async (t) => {
			const under = await setup(t);
			const answer = await holding(under, under.agent, async (ref) => ref.authorize!(under.request ?? {}, context));
			const { apiKey, headers, baseUrl } = answer.auth;
			assert.ok(
				apiKey !== undefined || headers !== undefined || baseUrl !== undefined || answer.env !== undefined,
				"the auth carries what a request needs",
			);
			await holding(under, under.reader, async (ref) => assert.equal(ref.authorize, undefined));
		});

		it("gives signInAgain to Manage only, refusing an attempt that is no finished sign-in", async (t) => {
			const under = await setup(t);
			await holding(under, under.reader, async (ref) => assert.equal(ref.signInAgain, undefined));
			await holding(under, under.maker, async (ref) => {
				await assert.rejects(ref.signInAgain!({ attempt: "no-such-attempt" as AttemptId }, context));
				assert.equal(ref.info.value.status, "signedIn");
			});
		});
	});

	describe(`${name}: a model provider's refresh`, () => {
		it("shows everyone let in when its models were last refreshed, and alike whether they have a live catalog", async (t) => {
			const under = await setup(t);
			const catalogOf = (principal: PiRoamPrincipal) =>
				holding(under, principal, async (ref) => ref.modelsRefreshedAt.value.kind !== "none");
			// A refresh may move the time between two reads; whether there is a catalog to refresh never changes.
			const live = await catalogOf(under.maker);
			for (const principal of [under.reader, under.agent]) assert.equal(await catalogOf(principal), live);
		});

		it("gives refreshModels to Manage only: not to a reader or an agent; an outsider holds nothing", async (t) => {
			const under = await setup(t);
			for (const principal of [under.reader, under.agent]) {
				await holding(under, principal, async (ref) => assert.equal(ref.refreshModels, undefined));
			}
			await assert.rejects(
				holding(under, under.outsider, async () => {}),
				"an outsider is refused",
			);
		});

		it("refreshes models with a live catalog, its time then refreshed; refuses models without one (none)", async (t) => {
			const under = await setup(t);
			await holding(under, under.maker, async (ref) => {
				if (ref.modelsRefreshedAt.value.kind === "none") {
					await assert.rejects(ref.refreshModels!({}, context), "nothing to refresh");
					assert.equal(ref.modelsRefreshedAt.value.kind, "none");
					return;
				}
				await ref.refreshModels!({}, context);
				await until(
					ref.modelsRefreshedAt,
					({ kind }) => kind === "refreshed",
					within("the refresh's time", context),
				);
			});
		});
	});

	describe(`${name}: a model provider's prompt cache settings`, () => {
		it("shows everyone let in its prompt cache settings, pi's defaults until changed", async (t) => {
			const under = await setup(t);
			for (const principal of [under.maker, under.reader, under.agent]) {
				const read = await holding(under, principal, async (ref) => ref.promptCache.value);
				assert.deepEqual(read, DEFAULT_PROMPT_CACHE);
			}
		});

		it("gives setPromptCache to Manage only, which changes the fields given and keeps the others", async (t) => {
			const under = await setup(t);
			for (const principal of [under.reader, under.agent]) {
				await holding(under, principal, async (ref) => assert.equal(ref.setPromptCache, undefined));
			}
			await holding(under, under.maker, async (ref) => {
				assert.deepEqual(await ref.setPromptCache!({ retention: "long" }, context), {
					retention: "long",
					warm: true,
				});
				assert.deepEqual(await ref.setPromptCache!({ warm: false }, context), { retention: "long", warm: false });
			});
			const read = await holding(under, under.reader, async (ref) =>
				until(ref.promptCache, ({ warm }) => !warm, within("the settings changed", context)),
			);
			assert.deepEqual(read, { retention: "long", warm: false });
		});
	});

	describe(`${name}: a model provider's auth per model`, () => {
		it("answers a request bound to its model's definition; a configured one refuses none and another revision", async (t) => {
			const under = await setup(t);
			const { request } = under;
			// A provider whose auth isn't per model answers `{}` (the auth case above asks it so).
			if (request === undefined) {
				t.skip("its auth isn't per model: the auth case answers it");
				return;
			}
			await holding(under, under.agent, async (ref) => {
				await assert.rejects(ref.authorize!({}, context), { code: "pi.providers.needs-model" });
				const old = { model: request.model, revision: `${request.revision}-old` };
				await assert.rejects(ref.authorize!(old, context), { code: "pi.providers.stale" });
				assert.ok((await ref.authorize!(request, context)).auth !== undefined);
			});
		});
	});
}

/** Runs `fn` with `under`'s provider held by `principal`, through its kind's contract. */
function holding<T>(
	under: ModelProviderUnderTest,
	principal: PiRoamPrincipal,
	fn: (ref: InterfaceRef<typeof ModelProvider>) => Promise<T>,
): Promise<T> {
	const { host, Kind, workspace, provider } = under;
	return host.root(
		async (ctx) => {
			const ref = await ctx.get(Kind.contract, { workspace, thing: provider }, { readyTimeout: 2000 });
			// A kind implementing ModelProvider serves its members (its `implements`, checked at its registration).
			return fn(ref as unknown as InterfaceRef<typeof ModelProvider>);
		},
		context,
		{ principal },
	);
}
