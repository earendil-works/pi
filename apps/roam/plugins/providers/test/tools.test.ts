// The model provider interface's tools (`tools.ts`): `pi__providers__model_provider__models` answers
// `SessionModels.list` for the session's worker, as structured output (the rows) and as text, filtered by its query;
// replay-safe; refused while the session's models aren't held. `config` and `configure` read and change a provider's
// configuration as agents with Admin (Configure), replying no owner's value's text; refused without Configure and for
// another plugin's provider (a real session's worker, `testHarness`). Owners' key values (`ProviderKeys`): set and read
// back by owners only, a literal key refused.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type PiRoamPrincipal,
	type Reference,
	sessionOf,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { withChordHost } from "@earendil-works/pi-roam/v1/worker";
import type { SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { builtInModelProviders, CompatibleKind, type ModelId, NO_CONFIG, type ProviderId } from "../contract.ts";
import { ModelsInUse } from "../models-in-use.ts";
import { ModelProviderStore } from "../own.server.ts";
import { ProviderKeys } from "../own.ts";
import { configTools, modelsTool } from "../tools.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer();
});

afterEach(() => s.close());

/** Runs the models tool with `args` (the tool's own `execute`, as Durable calls it). */
const run = (tool: ReturnType<typeof modelsTool>, args: { query?: string }) =>
	tool.execute(args, undefined as never, context) as Promise<{ structuredOutput?: unknown; output: unknown[] }>;

describe("the models tool", () => {
	it("answers the session's model providers' rows, filtered by its query, replay-safe", async () => {
		const ann = await s.person("Ann");
		const session = await s.workspace("s1");
		const thing = await s.make(ann, session, Anthropic);
		const inUse = new ModelsInUse(
			() => null,
			() => undefined,
			// No warming: no request remembered, every one dispatched.
			{ sent: () => {}, dispatchable: () => true },
		);
		const tool = modelsTool(inUse);
		assert.equal(tool.name, "pi__providers__model_provider__models");
		assert.equal(tool.replay, "safe");
		await assert.rejects(run(tool, {}), /still loading/);
		// Only `here.info`'s workspace is read (the session's); `hold` holds on the test host, as the server.
		const objects = { here: { info: { value: { workspace: session } } } } as unknown as SessionObjects;
		const { context: give, cancel } = withCancel(context);
		inUse.attach(objects, withChordHost(s.host, give));
		try {
			await inUse.ready([], within("the session's models", context));
			const all = (await run(tool, {})).structuredOutput as { provider: string; models: { model: string }[] }[];
			assert.deepEqual(
				all.map(({ provider }) => provider),
				[thing],
			);
			const some = (await run(tool, { query: "haiku" })).structuredOutput as { models: { name: string }[] }[];
			assert.ok(some[0]!.models.length > 0 && some[0]!.models.length < all[0]!.models.length);
			assert.ok(some[0]!.models.every(({ name }) => /haiku/i.test(name)));
		} finally {
			cancel();
		}
	});
});

describe("the configuration tools", () => {
	let t: TestServer;
	let h: TestHarness;
	let owner: Awaited<ReturnType<typeof machineOwner>>;
	/** A compatible endpoint in the session, made by the machine's owner with a key, one model added. */
	let endpoint: ProviderId;
	/** The test kind's provider there: another plugin's kind, no configuration here. */
	let faux: ProviderId;
	/** The kinds the tools know the session's providers by. */
	const kinds = new Map<ProviderId, KindName>();

	before(async () => {
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [] }, context);
		owner = await machineOwner(t, context);
		faux = await testModelProvider(t, { workspace: h.workspace, by: owner }, context);
		endpoint = await t.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: owner.person });
			const attempt = await signIns.hold(
				{ flow: flowOf(CompatibleKind), credential: { type: "api_key", key: "sk-local" } },
				ctx,
			);
			signIns.release();
			const { thing } = await makeThing(
				await ctx.get(Things, {}),
				CompatibleKind,
				{
					workspace: h.workspace,
					name: "Local",
					input: { connection: { api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1" }, attempt },
					by: { kind: "person", person: owner.person },
				},
				ctx,
			);
			const store = await ctx.get(ModelProviderStore, {});
			const provider = thing as ProviderId;
			await store.setModel({ provider, owner: true, model: "qwen" as ModelId, definition: { id: "qwen" } }, ctx);
			return provider;
		}, context);
		kinds.set(endpoint, CompatibleKind.name);
		// The test kind: `testModelProvider`'s.
		kinds.set(faux, ids.kind("pi.test-model-provider.faux"));
	});

	after(async () => {
		try {
			await h?.close(context);
		} finally {
			await t?.close(context);
		}
	});

	/** Runs tool `tool` with `args` in a call scope of the session's worker, as Durable calls it. */
	const run = (tool: ReturnType<typeof configTools>[number], args: object) =>
		(tool.execute as (args: object, api: never, context: Context) => Promise<{ output: { text: string }[] }>)(
			args,
			undefined as never,
			withChordHost(h.host, context),
		);

	/** Gives the session's agents role `role` on the endpoint. */
	const agentsAre = (role: "admin" | "viewer") =>
		t.host.root(async (ctx) => {
			const store = await thingsStore(t.host, ctx);
			const by = { kind: "person", person: owner.person } as const;
			await store.setRole(
				{
					workspace: h.workspace,
					thing: endpoint,
					party: { kind: "agent", session: sessionOf(h.workspace) },
					role,
					source: { kind: "plugin", plugin: ids.plugin("test.roles") },
					by,
				},
				ctx,
			);
		}, context);

	it("read and change a provider's configuration as agents with Admin; an owner's value: its text never, owners' changes only", async () => {
		const [config, configure] = configTools((provider) => kinds.get(provider));
		assert.deepEqual(
			[config!.name, configure!.name, config!.replay],
			["pi__providers__model_provider__config", "pi__providers__model_provider__configure", "safe"],
		);
		await agentsAre("admin");
		const change = { kind: "override", model: "qwen", patch: { contextWindow: 8000 } };
		const changed = await run(configure!, { provider: endpoint, change });
		assert.deepEqual(JSON.parse(changed.output[0]!.text).modelOverrides, { qwen: { contextWindow: 8000 } });
		// An owner's header value whose command text no reply may carry.
		await t.host.root(async (ctx) => {
			const store = await ctx.get(ModelProviderStore, {});
			const { revision } = (await store.configs.one.page({ provider: endpoint }, 1, ctx)).items[0]!;
			await store.setHeaderValue(
				{ provider: endpoint, name: "X-Token", value: "!echo sentinel-7731", revision },
				ctx,
			);
		}, context);
		const read = await run(config!, { provider: endpoint, model: "qwen" });
		const answer = JSON.parse(read.output[0]!.text) as { config: { headers: unknown[] }; model: { custom: boolean } };
		assert.deepEqual(answer.config.headers, [
			{ name: "X-Token", kind: "config-value", variables: [], command: true },
		]);
		assert.equal(answer.model.custom, true);
		assert.ok(!read.output[0]!.text.includes("sentinel-7731"), "no owner's value text");
		await assert.rejects(run(configure!, { provider: endpoint, change }), { code: "pi.providers.owners-only" });
	});

	it("are refused without Configure, and for another plugin's provider", async () => {
		const [config] = configTools((provider) => kinds.get(provider));
		await agentsAre("viewer");
		await assert.rejects(run(config!, { provider: endpoint }), /may not configure/);
		await assert.rejects(run(config!, { provider: faux }), { code: "pi.providers.not-configurable" });
	});
});

describe("an owner's key values (ProviderKeys)", () => {
	it("are set and read back by owners only", async () => {
		const ann = await s.person("Ann");
		const session = await s.workspace("s1");
		const thing = await s.make(ann, session, Anthropic);
		const keys = (principal: PiRoamPrincipal, fn: (ref: Reference<typeof ProviderKeys>) => Promise<unknown>) =>
			s.host.root(async (ctx) => fn(await ctx.get(ProviderKeys, {}, { readyTimeout: 2000 })), context, {
				principal,
			});
		await assert.rejects(
			keys(ann, async () => {}),
			"a person who is no owner is refused",
		);
		await s.things.setOwner({ person: ann.person, owner: true }, context);
		await keys(ann, async (ref) => {
			await ref.setKey({ provider: thing, value: "!echo sk-command", revision: NO_CONFIG }, context);
			await assert.rejects(ref.setKey({ provider: thing, value: "sk-literal", revision: NO_CONFIG }, context));
			assert.deepEqual(await ref.values({ provider: thing }, context), { key: "!echo sk-command", headers: {} });
		});
	});
});
