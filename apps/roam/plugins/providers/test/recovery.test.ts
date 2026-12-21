// Provider startup and key-independent retirement on the real server when its credential has lost its vault key.

import assert from "node:assert/strict";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, ThingRecords } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { fileVaultKeyPath } from "../../../test/vault-key.ts";
import { builtInModelProviders, type ProviderId } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { own } from "./own-ids.ts";
import { holdProviderSignIn, storedProvider } from "./server-world.ts";

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;

// ERNDL-1282: An unreadable credential must not block key-independent retirement.
it("opens the Provider store and retires an unreadable credential after restart", async () => {
	let server = await testServer({}, context);
	try {
		const vault = await server.host.get(OneThing, { kind: FileVaultKind.name }, context);
		const vaultId = await until(vault.thing, (thing) => thing !== "", within("the file vault", context));
		const things = await thingsStore(server.host, context);
		const workspace = things.pi;
		const thing = await makeProvider(server, workspace);
		const path = join(server.dataDir, "server", "store.sqlite");
		const before = storedProvider({ path }, thing);
		assert.ok(typeof before?.token === "string");
		const thingSecrets = await server.host.get(ThingRecords, {}, context);
		const binding = (await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items[0];
		assert.ok(binding);
		const key = fileVaultKeyPath(server.dataDir, vaultId);
		await rename(key, `${key}.unavailable`);
		server = await server.restart(context);

		const store = server.host.hold(ModelProviderStore, {}, context);
		const state = await until(
			store.state,
			(state) => state.kind === "live" || (state.kind === "failed" && state.cause.kind !== "waiting"),
			within("the Provider store after restart without the key", context),
		);
		assert.equal(state.kind, "live", "an unreadable credential blocked Provider startup");
		assert.equal((await store.rows.one.page({ provider: thing }, 1, context)).items[0]?.method, "api_key");
		const person = await owner(server, context);
		const signIn = await holdProviderSignIn(
			server.host,
			{
				provider: thing,
				providerType: own.providerType("anthropic"),
				person: person.person,
				flow: flowOf(Anthropic),
				credential: { type: "api_key", key: "sk-faux-again" },
			},
			context,
		);
		await assert.rejects(
			store.replace(signIn, context),
			{ code: "pi.secrets.key-missing" },
			"signing in again did not report the missing vault key",
		);
		assert.equal(storedProvider({ path }, thing)?.token, before.token);

		using db = new DatabaseSync(path, { readOnly: true });
		const ciphertext = db.prepare(
			'SELECT 1 FROM "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values" WHERE thing = ?',
		);
		assert.ok(ciphertext.get(thing));
		await (await thingsStore(server.host, context)).remove({ workspace, thing }, context);
		const bindings = await server.host.get(ThingRecords, {}, context);
		await eventually(
			async () => ({
				provider: storedProvider({ path }, thing) !== undefined,
				bound:
					(await bindings.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items.length !== 0,
				encrypted: ciphertext.get(thing) !== undefined,
			}),
			({ provider, bound, encrypted }) => !provider && !bound && !encrypted,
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
			const made = await (await thingsStore(server.host, ctx)).make(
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
