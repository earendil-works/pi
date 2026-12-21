// The compatible kind (`pi.providers.compatible`; `model-provider.ts`, `compatible-flow.ts`, `compatible-requests.ts`):
// a person makes one with its connection and a key of its own flow; one without a key, without a connection or at an
// address that is no http(s) one is refused. Made, it is signed in, offers no model (its models are its
// configuration's: no catalog, nothing to refresh) and its address is no part of what everyone sees. The first model
// added inherits the connection: offered, the key kept (its route unchanged), and a request bound to its definition
// gets the key. Its request code sends each request through pi-ai's code of the model's API: for each API a local
// stand-in server sees the key and the request's headers. The model provider kit's cases pass for a configured one.

import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import {
	type Api,
	BACKGROUND_CONTEXT as context,
	type Model,
	type Reference,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { ids, modelProviderCases } from "@earendil-works/pi-roam/v1/testing";
import { createModels } from "@earendil-works/pi-roam/v1/worker";
import { CompatibleStreams, compatibleProvider } from "../compatible-requests.ts";
import {
	COMPATIBLE_APIS,
	COMPATIBLE_TYPE,
	CompatibleKind,
	type ModelId,
	ModelProviderV2,
	type ProviderId,
} from "../contract.ts";
import { ModelProviderAccount } from "../own.server.ts";
import { type Person, type ProvidersServer, providersServer } from "./server-world.ts";

/** The connection the cases make their endpoints with (nothing listens there: the cases send nothing to it). */
const CONNECTION = { api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1" } as const;

let s: ProvidersServer;

before(async () => {
	s = await providersServer();
});

after(() => s.close());

/** Makes a compatible endpoint as `maker` in `workspace` with `input`; its id. */
async function make(maker: Person, workspace: SessionId, input: object) {
	const made = await s.things.make(
		{ kind: CompatibleKind.name, name: "Local", workspace, input, by: { kind: "person", person: maker.person } },
		context,
	);
	// A thing of the compatible kind: a model provider.
	return ids.thing(made, ModelProviderV2);
}

/** A compatible endpoint made by a new person in a new session, signed in with `sk-local`. */
async function made(name: string) {
	const maker = await s.person(name);
	const ws = await s.workspace(`${name}-s`);
	const attempt = await s.signIn(maker, flowOf(CompatibleKind), "api_key", "sk-local");
	const thing = await make(maker, ws, { connection: CONNECTION, attempt });
	return { maker, ws, thing };
}

/** Runs `fn` with `principal`'s compatible endpoint `thing` held in `workspace`. */
const holding = <T>(
	principal: Person | { readonly kind: "worker"; readonly session: SessionId },
	workspace: SessionId,
	thing: ProviderId,
	fn: (ref: Reference<typeof CompatibleKind.contract>) => Promise<T>,
) =>
	s.host.root(
		async (ctx) => fn(await ctx.get(CompatibleKind.contract, { workspace, thing }, { readyTimeout: 2000 })),
		context,
		{ principal },
	);

describe("making a compatible endpoint", () => {
	it("takes its connection and a key: signed in, no models yet, no catalog to refresh, its address shown to Configure only", async () => {
		const { maker, ws, thing } = await made("Ann");
		await holding(maker, ws, thing, async (ref) => {
			const watch = await ref.models.watch(context);
			assert.deepEqual(watch.value.rows, []);
			await watch.stop();
			assert.deepEqual(ref.info.value, {
				providerType: COMPATIBLE_TYPE,
				providerName: "Compatible endpoint",
				method: "api_key",
				status: "signedIn",
				catalog: { kind: "listed" },
			});
			assert.deepEqual(ref.source.value, { kind: "stored" });
			assert.deepEqual(ref.modelsRefreshedAt.value, { kind: "none" });
			await assert.rejects(ref.refreshModels!({}, context));
			assert.deepEqual(ref.config!.value.connection, CONNECTION);
			assert.ok(!JSON.stringify(ref.info.value).includes("127.0.0.1"), "no address in what everyone sees");
		});
	});

	it("is refused without a key, without a connection, or at an address that is no http(s) one", async () => {
		const ann = await s.person("Bea");
		const ws = await s.workspace("Bea-s");
		await assert.rejects(make(ann, ws, { connection: CONNECTION }));
		const attempt = await s.signIn(ann, flowOf(CompatibleKind), "api_key", "sk-local");
		await assert.rejects(make(ann, ws, { attempt }));
		const other = await s.signIn(ann, flowOf(CompatibleKind), "api_key", "sk-local");
		await assert.rejects(
			make(ann, ws, { connection: { ...CONNECTION, baseUrl: "ftp://example.invalid" }, attempt: other }),
		);
	});
});

describe("a compatible endpoint's first model", () => {
	it("inherits the connection: offered, the key kept, and a request bound to it gets the key", async () => {
		const { maker, ws, thing } = await made("Cid");
		const model = "qwen" as ModelId;
		await holding(maker, ws, thing, (ref) => ref.setModel!({ model, definition: { id: model } }, context));
		await holding(maker, ws, thing, async (ref) => assert.equal(ref.info.value.status, "signedIn"));
		const account = await s.host.get(
			ModelProviderAccount,
			{ provider: thing, providerType: COMPATIBLE_TYPE },
			context,
		);
		const bound = (await account.bound({ model }, context))!;
		const definition = bound.definition as Model<Api>;
		assert.deepEqual([definition.api, definition.baseUrl], [CONNECTION.api, CONNECTION.baseUrl]);
		const auth = await holding({ kind: "worker", session: ws }, ws, thing, (ref) =>
			ref.authorize!({ model, revision: bound.revision }, context),
		);
		assert.equal(auth.auth.apiKey, "sk-local");
	});
});

describe("a compatible endpoint's added model naming its connection's API", () => {
	// A reviewer's reproduction: a model naming the connection's own API was counted a new route, its key dropped.
	it("keeps the endpoint signed in: the same API is no route of its own", async () => {
		const { maker, ws, thing } = await made("Probe");
		const model = "qwen" as ModelId;
		await holding(maker, ws, thing, (ref) =>
			ref.setModel!({ model, definition: { id: model, api: "openai-completions", reasoning: false } }, context),
		);
		await holding(maker, ws, thing, async (ref) => assert.equal(ref.info.value.status, "signedIn"));
	});
});

describe("a compatible endpoint's sign-in again", () => {
	// A reviewer's reproduction: an attempt finished at one address was selected at another.
	it("is refused for its configured address: a sign-in is at the revision the person saw", async () => {
		const { maker, ws, thing } = await made("Moved");
		const attempt = await s.signIn(maker, flowOf(CompatibleKind), "api_key", "test-typed");
		await holding(maker, ws, thing, (ref) => ref.setConnection!({ baseUrl: "https://replacement.example" }, context));
		await assert.rejects(
			holding(maker, ws, thing, (ref) => ref.signInAgain!({ attempt }, context)),
			(error: { readonly code?: unknown }) => error.code === "pi.providers.sign-in-at",
		);
	});
});

describe("a compatible endpoint's request code", () => {
	for (const api of COMPATIBLE_APIS) {
		it(`sends a request of ${api} through pi-ai's code of its API, with the key and the request's headers`, async () => {
			const seen = Promise.withResolvers<IncomingHttpHeaders>();
			const stub = createServer((request, response) => {
				seen.resolve(request.headers);
				response.writeHead(500).end();
			});
			await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
			try {
				const { port } = stub.address() as AddressInfo;
				const model: Model<Api> = {
					id: "m",
					name: "m",
					api,
					provider: COMPATIBLE_TYPE,
					baseUrl: `http://127.0.0.1:${port}`,
					reasoning: false,
					input: ["text"],
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
					contextWindow: 1000,
					maxTokens: 100,
				};
				const models = createModels();
				// The key as a held provider gives it (`authorize`): the request code resolves none of its own.
				const auth = { apiKey: { name: "key", resolve: async () => ({ auth: { apiKey: "sk-local" } }) } };
				models.setProvider({ ...compatibleProvider(new CompatibleStreams()), auth });
				const answer = await models.completeSimple(
					model,
					{ messages: [{ role: "user", content: "hi", timestamp: 0 }] },
					{ headers: { "X-Configured": "c" }, maxRetries: 0 },
				);
				const headers = await seen.promise;
				assert.equal(answer.stopReason, "error", "the stand-in answers 500");
				assert.equal(headers["x-configured"], "c");
				const key = `${headers.authorization ?? ""} ${headers["x-api-key"] ?? ""} ${headers["x-goog-api-key"] ?? ""}`;
				assert.ok(key.includes("sk-local"), `the key goes with the request: ${key}`);
			} finally {
				stub.close();
			}
		});
	}
});

// The kit's cases for a configured compatible endpoint (its auth per model: `{}` refused).
modelProviderCases("pi.providers.compatible", async (t) => {
	const own = await providersServer();
	t.after(() => own.close());
	const maker = await own.person("Ann");
	const reader = await own.person("Bob");
	const workspace = await own.workspace("s1");
	const outsider = await own.person("Carl", await own.workspace("s2"));
	const attempt = await own.signIn(maker, flowOf(CompatibleKind), "api_key", "sk-local");
	const made = await own.things.make(
		{
			kind: CompatibleKind.name,
			name: "Local",
			workspace,
			input: { connection: CONNECTION, attempt },
			by: { kind: "person", person: maker.person },
		},
		context,
	);
	const provider = ids.thing(made, ModelProviderV2);
	const model = "qwen" as ModelId;
	await own.host.root(
		async (ctx) => {
			const ref = await ctx.get(CompatibleKind.contract, { workspace, thing: provider });
			await ref.setModel!({ model, definition: { id: model } }, ctx);
		},
		context,
		{ principal: maker },
	);
	const account = await own.host.get(ModelProviderAccount, { provider, providerType: COMPATIBLE_TYPE }, context);
	const bound = (await account.bound({ model }, context))!;
	return {
		host: own.host,
		Kind: CompatibleKind,
		workspace,
		provider,
		maker,
		reader,
		outsider,
		agent: { kind: "worker", session: workspace },
		request: { model, revision: bound.revision },
	};
});
