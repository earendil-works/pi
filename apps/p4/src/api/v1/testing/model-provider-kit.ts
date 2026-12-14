// The contract test kit of a model provider kind (`ModelProviderV2`, the providers plugin's `/v1/providers`): what
// every implementation keeps, as cases a plugin's test runs against a provider of its kind that a person made and
// signed in (the providers plugin's against its built-in kinds). Everyone let in reads its `info` (its pi-ai provider,
// signed in, its models listed) and its `models` list (read whole, each model once, by name then id); the agents' Use
// gives `authorize`, one request's auth, and a person has none; Manage gives `signInAgain`, which refuses an attempt
// that is no finished sign-in and leaves the provider signed in.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	type Contract,
	BACKGROUND_CONTEXT as context,
	type Host,
	type InterfaceRef,
	type P4Principal,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import type { ModelProviderV2, ProviderId } from "@earendil-works/p4/v1/providers";
import { ModelRows } from "@earendil-works/p4/v1/server/providers";

/** A person, as the kit's cases hold the provider. */
type Person = Extract<P4Principal, { kind: "person" }>;

/** A provider under test: the host it lives on, where, its kind's contract, and who holds it. */
export type ModelProviderUnderTest = {
	readonly host: Pick<Host<P4Principal>, "root">;
	/** Its kind, implementing `ModelProviderV2`: the cases hold the provider through its contract. */
	readonly Kind: { readonly contract: Contract };
	readonly workspace: WorkspaceId;
	readonly provider: ProviderId;
	/** The person who made it and signed it in (its Admin: Manage). */
	readonly maker: Person;
	/** A person let in on it who is not its Admin (Read). */
	readonly reader: Person;
	/** A session's agents there (Use). */
	readonly agent: Extract<P4Principal, { kind: "worker" }>;
};

/** Defines the cases of `ModelProviderV2`'s contract for what `setup` makes, fresh for each case, under `name`. */
export function modelProviderCases(name: string, setup: (t: TestContext) => Promise<ModelProviderUnderTest>): void {
	describe(`${name}: ModelProviderV2's contract`, () => {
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
		});

		it("gives the agents one request's auth (Use), and a person none", async (t) => {
			const under = await setup(t);
			const answer = await holding(under, under.agent, async (ref) => ref.authorize!({}, context));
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
}

/** Runs `fn` with `under`'s provider held by `principal`, through its kind's contract. */
function holding<T>(
	under: ModelProviderUnderTest,
	principal: P4Principal,
	fn: (ref: InterfaceRef<typeof ModelProviderV2>) => Promise<T>,
): Promise<T> {
	const { host, Kind, workspace, provider } = under;
	return host.root(
		async (ctx) => {
			const ref = await ctx.get(Kind.contract, { workspace, thing: provider }, { readyTimeout: 2000 });
			// A kind implementing ModelProviderV2 serves its members (its `implements`, checked at its registration).
			return fn(ref as unknown as InterfaceRef<typeof ModelProviderV2>);
		},
		context,
		{ principal },
	);
}
