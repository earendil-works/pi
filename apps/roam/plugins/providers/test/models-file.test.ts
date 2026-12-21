// models.json on a test server (`models-file.ts`, `models-keeper.ts`, `provider-setup.ts`): the Pi's own file (in the
// test server's config folder, its data directory) read by the base's reader and kept by the keeper. An entry named as
// a built-in provider is kept as a provider of that kind under its derived id, made by the machine's owner with no
// sign-in: its setup is the entry, its account the catalog composed with it (the address over every model, an
// override), its key the file's (shown as from the file, never its text), its configuration read only. An entry of
// another name is a compatible endpoint with its models, its key a literal or a variable of the login shell. The
// administrator's entry wins over the Pi's of the same name. An entry turned invalid is pending: its models gone, no
// request; valid again, it is the same thing. A comment-only edit moves no revision. Removed, the thing goes; added
// again, it has the same id. The keeper reports every generation, so `pi-roam config check` completes, an empty file
// included; a report shows only that an entry is set. One server for the Pi's file (each case writes it whole), one
// for the administrator's.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	configReportLines,
	BACKGROUND_CONTEXT as context,
	namedThing,
	type PiRoamPrincipal,
	type Reference,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { keyedThingId, ServerRuntime, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { signInBuiltIns } from "../../../test/support.ts";
import {
	builtInModelProviders,
	COMPATIBLE_TYPE,
	CompatibleKind,
	type ConfigRevision,
	type ModelId,
	NO_CONFIG,
	type ProviderId,
	type ProviderTypeId,
} from "../contract.ts";
import { type EffectiveSetup, ModelProviderAccount, ModelProviderStore, ProviderSetup } from "../own.server.ts";
import { holdProviderSignIn } from "./server-world.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;
const SONNET = "claude-sonnet-4-6" as ModelId;
const ANTHROPIC_TYPE = "anthropic" as ProviderTypeId;

let t: TestServer;
let pi: WorkspaceId;
let ann: PiRoamPrincipal;

before(async () => {
	t = await testServer({ leaveOut: signInBuiltIns() }, context);
	pi = await (await t.host.get(Things, {}, context)).pi({}, context);
	ann = await owner(t, context);
});

after(() => t?.close(context));

/** The base's config reader on the test server. */
const reader = async () => (await t.host.registry(ServerRuntime, context)).value.config;

/**
 * Writes the Pi's models.json (`undefined`: removes it), then has the reader read it and waits for every reporter's
 * report of the state it read: the keeper's pass for it has run.
 */
async function writeModels(text: string | undefined): Promise<void> {
	const path = join(t.dataDir, "models.json");
	if (text === undefined) await rm(path, { force: true });
	else await writeFile(path, text);
	const check = await (await reader()).check(context);
	assert.ok(check.checked, "every reporter reported");
}

/** Model provider `provider`'s setup, once `ready` holds it. */
async function setupOf(provider: ThingId, ready: (setup: EffectiveSetup) => boolean): Promise<EffectiveSetup> {
	const setup = (await t.host.get(ProviderSetup, { provider: provider as ProviderId }, context)).setup;
	return until(setup, ready, within(`the setup of ${provider}`, context));
}

/** Runs `fn` with the kept Anthropic provider held by the owner, Ann. */
async function holding<T>(fn: (ref: Reference<typeof Anthropic.contract>) => Promise<T>): Promise<T> {
	const client = await t.client(ann, context);
	return fn(
		await client.get(Anthropic.contract, { workspace: pi, thing: thingIdFor(pi, Anthropic, "anthropic") }, context),
	);
}

/**
 * The key a request of model provider `provider` for `model` gets now, bound to its definition `bound` (its model's
 * revision and the configuration revision it was composed from).
 */
async function keyOf(
	provider: ThingId,
	model: ModelId,
	bound: { readonly revision: string; readonly setup: ConfigRevision },
) {
	const store = await t.host.get(ModelProviderStore, {}, context);
	const args = { provider: provider as ProviderId, model, modelRevision: bound.revision };
	return (await store.request(args, context)).auth.apiKey;
}

/** The keeper's report entries for models.json now. */
async function keeperEntries() {
	const reports = await (await reader()).reports(context);
	return reports.find(({ name }) => name === "models.json");
}

describe("an entry named as a built-in provider", () => {
	it("is kept under its derived id: its entry composed, its key the file's", async () => {
		await writeModels(
			JSON.stringify({
				providers: {
					anthropic: {
						baseUrl: "https://proxy.example/anthropic",
						apiKey: "sk-file-literal",
						modelOverrides: { [SONNET]: { contextWindow: 500000 } },
					},
				},
			}),
		);
		const thing = thingIdFor(pi, Anthropic, "anthropic");
		const setup = await setupOf(thing, (now) => now.kind === "file");
		assert.equal(setup.kind === "file" ? setup.layer : undefined, "pi");
		const kept = await (await t.host.get(Things, {}, context)).keptOf({ thing }, context);
		assert.deepEqual(kept, { keeper: "pi.providers", layer: "pi", file: "models.json" });
		const account = await t.host.get(
			ModelProviderAccount,
			{ provider: thing as ProviderId, providerType: ANTHROPIC_TYPE },
			context,
		);
		const view = await account.model({ model: SONNET }, context);
		assert.equal(view?.effective.contextWindow, 500000);
		assert.notEqual(view?.catalog?.contextWindow, 500000, "the catalog's value is the default shown");
		const bound = await account.bound({ model: SONNET }, context);
		assert.equal((bound?.definition as { baseUrl?: string }).baseUrl, "https://proxy.example/anthropic");
		assert.equal(await keyOf(thing, SONNET, bound!), "sk-file-literal");
		await holding(async (ref) => {
			assert.deepEqual(await until(ref.source, () => true, context), {
				kind: "config-value",
				where: "file",
				variables: [],
				command: false,
			});
			const info = await until(ref.info, (now) => now.status === "signedIn", within("signed in", context));
			assert.equal(info.providerName, "Anthropic");
			const config = await until(ref.config!, () => true, context);
			assert.equal(config.connection.baseUrl, "https://proxy.example/anthropic");
			assert.equal(JSON.stringify(config).includes("sk-file-literal"), false, "never its key");
			await assert.rejects(
				ref.setConnection!({ baseUrl: "https://elsewhere.example" }, context),
				(error: { readonly code?: unknown }) => error.code === "pi.providers.kept-field",
			);
		});
		const report = await keeperEntries();
		assert.deepEqual(
			report?.layers.find(({ layer }) => layer === "pi")?.leaves,
			[{ at: "/providers/anthropic", present: true }],
			"only that the entry is set is shown",
		);
		assert.equal(JSON.stringify(report).includes("sk-file-literal"), false);
		assert.deepEqual(t.errors, []);
	});

	it("is pending while its entry is invalid, then the same thing again", async () => {
		const good = { providers: { anthropic: { baseUrl: "https://proxy.example/anthropic", apiKey: "sk-x" } } };
		await writeModels(JSON.stringify(good));
		const thing = thingIdFor(pi, Anthropic, "anthropic");
		const before = await setupOf(thing, (now) => now.kind === "file");
		await writeModels(JSON.stringify({ providers: { anthropic: { baseUrl: 5, apiKey: "sk-x" } } }));
		await setupOf(thing, (now) => now.kind === "pending");
		const account = await t.host.get(
			ModelProviderAccount,
			{ provider: thing as ProviderId, providerType: ANTHROPIC_TYPE },
			context,
		);
		await until(account.catalog, (now) => now.kind === "failed", within("its models gone", context));
		await holding((ref) => until(ref.info, (now) => now.status === "signInAgain", within("not usable", context)));
		await assert.rejects(
			keyOf(thing, SONNET, { revision: "any", setup: "any" as ConfigRevision }),
			(error: { readonly code?: unknown }) => error.code === "pi.providers.kept-pending",
		);
		const report = await keeperEntries();
		assert.deepEqual(
			report?.entries.map(({ reporter, at, status }) => [reporter, at, status]),
			[["pi.providers.keeper", "/providers/anthropic", "not-applied"]],
		);
		await writeModels(JSON.stringify(good));
		const again = await setupOf(thing, (now) => now.kind === "file");
		assert.equal(again.kind === "file" && before.kind === "file" && again.revision === before.revision, true);
		assert.deepEqual(t.errors, []);
	});

	it("moves no revision for a comment-only edit, and comes back under the same id once removed", async () => {
		const entry = '{ "providers": { "anthropic": { "baseUrl": "https://proxy.example/a", "apiKey": "sk-y" } } }';
		await writeModels(entry);
		const thing = thingIdFor(pi, Anthropic, "anthropic");
		const first = await setupOf(
			thing,
			(now) => now.kind === "file" && now.route.baseUrl === "https://proxy.example/a",
		);
		await writeModels(`// Ana's proxy\n${entry}`);
		const same = await setupOf(thing, (now) => now.kind === "file");
		assert.equal(same.kind === "file" && first.kind === "file" && same.revision === first.revision, true);
		await writeModels('{ "providers": {} }');
		const things = await t.host.get(Things, {}, context);
		assert.equal(await things.keptOf({ thing }, context), null, "removed with its entry");
		await writeModels(entry);
		assert.deepEqual(await things.keptOf({ thing }, context), {
			keeper: "pi.providers",
			layer: "pi",
			file: "models.json",
		});
		assert.deepEqual(t.errors, []);
	});
});

describe("a refused entry", () => {
	// A reviewer's reproduction: a model-level key would have shown in Configure's view and the config tool.
	it("is refused for a key in a model, and its report holds no value of the entry", async () => {
		await writeModels(
			JSON.stringify({
				providers: { anthropic: { apiKey: "test-top", models: [{ id: "m", apiKey: "TEST-MISPLACED" }] } },
			}),
		);
		assert.equal((await keeperEntries())?.entries[0]?.status, "not-applied");
		await writeModels(
			JSON.stringify({ providers: { anthropic: { models: [{ id: "id-SENTINEL" }, { id: "id-SENTINEL" }] } } }),
		);
		const report = JSON.stringify(await keeperEntries());
		assert.equal(report.includes("SENTINEL") || report.includes("TEST-MISPLACED"), false, "value-free");
		assert.deepEqual(t.errors, []);
	});
});

describe("an entry of another name", () => {
	it("is a compatible endpoint offering its models, its key the file's, a variable read from the login shell", async () => {
		await writeModels(
			JSON.stringify({
				providers: {
					ollama: {
						baseUrl: "http://localhost:11434/v1",
						api: "openai-completions",
						apiKey: "ollama",
						models: [{ id: "qwen2.5-coder:7b" }],
					},
					vllm: {
						baseUrl: "http://localhost:8000/v1",
						api: "openai-completions",
						apiKey: "$HOME",
						models: [{ id: "served" }],
					},
				},
			}),
		);
		const thing = thingIdFor(pi, CompatibleKind, "ollama");
		await setupOf(thing, (now) => now.kind === "file");
		const account = await t.host.get(
			ModelProviderAccount,
			{ provider: thing as ProviderId, providerType: COMPATIBLE_TYPE },
			context,
		);
		const model = "qwen2.5-coder:7b" as ModelId;
		const bound = await account.bound({ model }, context);
		assert.equal((bound?.definition as { baseUrl?: string }).baseUrl, "http://localhost:11434/v1");
		assert.equal(await keyOf(thing, model, bound!), "ollama");
		const vllm = thingIdFor(pi, CompatibleKind, "vllm");
		await setupOf(vllm, (now) => now.kind === "file");
		const vllmAccount = await t.host.get(
			ModelProviderAccount,
			{ provider: vllm as ProviderId, providerType: COMPATIBLE_TYPE },
			context,
		);
		const served = await vllmAccount.bound({ model: "served" as ModelId }, context);
		// A variable of the login shell, followed for the entry and read when the request resolves its key.
		assert.equal(await keyOf(vllm, "served" as ModelId, served!), process.env.HOME);
		assert.deepEqual(t.errors, []);
	});
});

describe("the administrator's file", () => {
	let admin: string;
	let a: TestServer;

	before(async () => {
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
		// The device policy's file: no literal key there (every user of the machine reads it).
		await writeFile(
			join(admin, "models.json"),
			JSON.stringify({ providers: { anthropic: { baseUrl: "https://admin.example", apiKey: "$ADMIN_KEY" } } }),
			{ mode: 0o644 },
		);
		a = await testServer({ leaveOut: signInBuiltIns(), admin: { folder: admin } }, context);
	});

	after(async () => {
		await a?.close(context);
		await rm(admin, { recursive: true, force: true });
	});

	it("wins over the Pi's by name: the provider is kept from its layer", async () => {
		await writeFile(
			join(a.dataDir, "models.json"),
			JSON.stringify({ providers: { anthropic: { baseUrl: "https://pi.example", apiKey: "sk-pi" } } }),
		);
		assert.ok((await (await a.host.registry(ServerRuntime, context)).value.config.check(context)).checked);
		const piHere = await (await a.host.get(Things, {}, context)).pi({}, context);
		const thing = thingIdFor(piHere, Anthropic, "anthropic");
		const setup = (await a.host.get(ProviderSetup, { provider: thing as ProviderId }, context)).setup;
		const now = await until(setup, (one) => one.kind === "file", within("kept", context));
		assert.equal(now.kind === "file" ? now.layer : undefined, "admin");
		assert.equal(now.kind === "file" ? now.route.baseUrl : undefined, "https://admin.example");
		assert.deepEqual(a.errors, []);
	});

	it("holds its things while it can't be read at a restart", async () => {
		const piHere = await (await a.host.get(Things, {}, context)).pi({}, context);
		const thing = thingIdFor(piHere, Anthropic, "anthropic");
		await writeFile(join(admin, "models.json"), "{ not json", { mode: 0o644 });
		a = await a.restart(context);
		assert.ok((await (await a.host.registry(ServerRuntime, context)).value.config.check(context)).checked);
		const things = await a.host.get(Things, {}, context);
		assert.deepEqual(await things.keptOf({ thing }, context), {
			keeper: "pi.providers",
			layer: "admin",
			file: "models.json",
		});
		const report = (await (await a.host.registry(ServerRuntime, context)).value.config.reports(context)).find(
			({ name }) => name === "models.json",
		);
		assert.equal(report?.entries.find(({ at }) => at === "/providers/anthropic")?.status, "held");
		assert.deepEqual(a.errors, []);
	});
});

describe("a kept provider named and signed in", () => {
	it("is the thing its key names, as a configuration names it (pi.providers.anthropic:anthropic)", async () => {
		await writeModels(JSON.stringify({ providers: { anthropic: { baseUrl: "https://proxy.example/named" } } }));
		const named = namedThing({ thing: "pi.providers.anthropic:anthropic" });
		assert.ok(named.kind === "keyed");
		const thing = keyedThingId(pi, named);
		assert.equal(thing, thingIdFor(pi, Anthropic, "anthropic"));
		await setupOf(thing, (now) => now.kind === "file");
		assert.notEqual(await (await t.host.get(Things, {}, context)).keptOf({ thing }, context), null);
	});

	it("drops a credential signed in for its address when the file moves it, under the same id", async () => {
		await writeModels(JSON.stringify({ providers: { anthropic: { baseUrl: "https://proxy.example/a" } } }));
		const thing = thingIdFor(pi, Anthropic, "anthropic") as ProviderId;
		const setup = await setupOf(
			thing,
			(now) => now.kind === "file" && now.route.baseUrl === "https://proxy.example/a",
		);
		const store = await t.host.get(ModelProviderStore, {}, context);
		const signIn = await holdProviderSignIn(
			t.host,
			{
				provider: thing,
				providerType: ANTHROPIC_TYPE,
				flow: flowOf(Anthropic),
				credential: { type: "api_key", key: "sk-a" },
			},
			context,
		);
		await store.signInAt({ signIn, revision: setup.kind === "file" ? setup.revision : NO_CONFIG }, context);
		const rowOf = async () => (await store.rows.one.page({ provider: thing }, 1, context)).items[0];
		assert.equal((await rowOf())?.keyFrom, "secret");
		await writeModels(JSON.stringify({ providers: { anthropic: { baseUrl: "https://proxy.example/b" } } }));
		await setupOf(thing, (now) => now.kind === "file" && now.route.baseUrl === "https://proxy.example/b");
		assert.equal((await rowOf())?.keyFrom, "none", "the credential for the former address dropped");
		assert.equal(thingIdFor(pi, Anthropic, "anthropic"), thing);
		assert.deepEqual(t.errors, []);
	});

	it("shows only that its entry is set in the lines pi-roam config and the agents print", async () => {
		await writeModels(
			JSON.stringify({ providers: { anthropic: { baseUrl: "https://x.example", apiKey: "sk-LINE-SENTINEL" } } }),
		);
		const lines = configReportLines(await (await reader()).reports(context)).join("\n");
		assert.match(lines, /providers\/anthropic.*\(set\)/);
		assert.equal(lines.includes("SENTINEL") || lines.includes("x.example"), false, "no value of the entry");
	});
});

describe("the keeper's report", () => {
	it("comes for every generation: no file, an empty one, a comment-only edit", async () => {
		await writeModels(undefined);
		await writeModels('{ "providers": {} }');
		await writeModels('// nothing yet\n{ "providers": {} }');
		assert.deepEqual((await keeperEntries())?.pending, []);
		assert.deepEqual(t.errors, []);
	});
});
