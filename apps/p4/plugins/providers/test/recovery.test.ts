// Provider startup and key-independent retirement on the real server when a pending credential has lost its vault key.

import assert from "node:assert/strict";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, NO_TIME, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { OneThing, ThingSecrets } from "@earendil-works/p4/v1/server";
import { ids, owner, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { FileVaultKind } from "../../secrets/contract.ts";
import { fileVaultKeyPath } from "../../secrets/file-vault.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS, CredentialSignIn, flowOf, type ProviderId } from "../contract.ts";
import { own } from "./own-ids.ts";
import { storedPendingCredentialCount, storedProvider } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "@earendil-works/p4-providers.anthropic")!;

// ERNDL-1282: An unreadable pending credential must not block key-independent retirement.
it("opens the Provider store and retires an unreadable pending credential after restart", async () => {
	let server = await testServer({}, context);
	try {
		const vault = await server.host.get(OneThing, { kind: FileVaultKind.name }, context);
		await until(vault.thing, (thing) => thing !== "", within("the file vault", context));
		const things = await server.host.get(ThingsStore, {}, context);
		const workspace = await things.pi({}, context);
		const thing = await makeProvider(server, workspace);
		const path = join(server.dataDir, "server", "store.sqlite");
		const before = storedProvider({ path }, thing);
		assert.ok(typeof before?.revision === "string");
		const thingSecrets = await server.host.get(ThingSecrets, {}, context);
		const binding = (await thingSecrets.secrets.ofThing.page({ thing }, 1, context)).items[0];
		assert.ok(binding);
		const preparation = {
			operation: own.operation("interrupted-sign-in"),
			kind: "signIn" as const,
			provider: thing,
			expectedRevision: before.revision,
			change: { method: "api_key" as const, models: null, failedAt: NO_TIME, holder: "" },
		};
		const previous = await server.host.get(ModelProviderStore, {}, context);
		assert.deepEqual(await previous.prepareCredential(preparation, context), { kind: "prepared" });

		const key = fileVaultKeyPath(server.dataDir, binding.vault);
		await rename(key, `${key}.unavailable`);
		server = await server.restart(context);

		const store = server.host.hold(ModelProviderStore, {}, context);
		const state = await until(
			store.state,
			(state) => state.kind === "live" || (state.kind === "failed" && state.cause.kind !== "waiting"),
			within("the Provider store after restart without the key", context),
		);
		assert.equal(state.kind, "live", "an unreadable preparation blocked Provider startup");
		assert.equal((await store.rows.one.page({ provider: thing }, 1, context)).items[0]?.method, "api_key");
		await assert.rejects(
			store.replace(
				{
					provider: thing,
					providerType: own.providerType("anthropic"),
					credential: { type: "api_key", key: "sk-faux-again" },
				},
				context,
			),
			{ code: "@earendil-works/p4-secrets.key_missing" },
			"signing in again did not report the missing vault key",
		);
		assert.equal(storedPendingCredentialCount({ path }, thing), 1);
		assert.deepEqual(
			await store.prepareCredential({ ...preparation, operation: own.operation("another-sign-in") }, context),
			{
				kind: "busy",
			},
		);

		using db = new DatabaseSync(path, { readOnly: true });
		const ciphertext = db.prepare(
			'SELECT 1 FROM "@earendil-works/p4-secrets.encrypted-value-store:@earendil-works/p4-secrets.encrypted-values" WHERE thing = ?',
		);
		assert.ok(ciphertext.get(thing));
		await (await server.host.get(ThingsStore, {}, context)).unlink({ workspace, thing }, context);
		const bindings = await server.host.get(ThingSecrets, {}, context);
		await eventually(
			async () => ({
				provider: storedProvider({ path }, thing) !== undefined,
				pending: storedPendingCredentialCount({ path }, thing),
				bound: (await bindings.secrets.ofThing.page({ thing }, 1, context)).items.length !== 0,
				encrypted: ciphertext.get(thing) !== undefined,
			}),
			({ provider, pending, bound, encrypted }) => !provider && pending === 0 && !bound && !encrypted,
		);
	} finally {
		await server.close(context);
	}
});

/** Makes a real Provider Thing with a synthetic API-key sign-in; never calls the provider. */
async function makeProvider(server: TestServer, workspace: WorkspaceId): Promise<ProviderId> {
	const person = await owner(server, context);
	return server.host.root(
		async (ctx) => {
			const signIn = await ctx.get(CredentialSignIn, {});
			const attempt = await signIn.start({ flow: flowOf(Anthropic), method: "api_key" }, ctx);
			const ask = await until(
				signIn.attempt,
				(value) => value?.attempt === attempt && (value.status !== "working" || value.prompt !== null),
				within("the provider sign-in prompt", ctx),
			);
			assert.ok(ask?.status === "working" && ask.prompt !== null);
			await signIn.answer({ prompt: ask.prompt.prompt, value: "sk-faux-recovery" }, ctx);
			const done = await until(
				signIn.attempt,
				(value) => value?.attempt === attempt && value.status !== "working",
				within("the provider sign-in result", ctx),
			);
			assert.equal(done?.status, "done");
			const made = await (await ctx.get(ThingsStore, {})).make(
				{
					kind: Anthropic.name,
					name: "Test provider",
					workspace,
					input: { attempt },
					by: { kind: "person", person: person.person },
				},
				ctx,
			);
			return ids.thing(made, Anthropic);
		},
		context,
		{ principal: person },
	);
}
