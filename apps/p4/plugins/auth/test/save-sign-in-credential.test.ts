// Auth hands a finished sign-in to Secrets once, with exact person, flow and Thing binding and no plaintext in the answer.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type ThingId,
	until,
} from "@earendil-works/p4/v1";
import { ThingRecords } from "@earendil-works/p4/v1/server";
import { MAX_SECRET_VALUE_BYTES, Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { builtInPlugin, ids, pluginFacet, refused, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { Badge, Board } from "../../../test/things/kinds.ts";
import { type VaultWorld, vaultRoot, vaultWorld } from "../../../test/vault-world.ts";
import {
	CredentialFlows,
	CredentialSignIns,
	type SignInDestination,
	saveSignInCredential,
} from "../contract.server.ts";
import { flowOf, type LoginSource } from "../contract.ts";
import { authPlugin } from "../plugin.ts";
import authServer from "../server.ts";

const FLOW = flowOf(Board);
const GRANT = { access: "offline-é", account: "Test account" };
const SOURCE: LoginSource = { kind: "env", variable: "TEST_CREDENTIAL" };
const SECRETS_OWNER = ids.plugin("pi.secrets");

const flow = defineFacet((_host, self) =>
	self.contribute(CredentialFlows, [
		{
			flow: FLOW,
			methods: [{ method: "test", label: { namespace: "test", key: "test", params: [] } }],
			run: async () => GRANT,
		},
	]),
);

/** Opaque tokens bound to this Thing by Secrets. */
async function bindings(thing: ThingId, ctx: Ctx<P4Principal>): Promise<string[]> {
	const records = await ctx.get(ThingRecords, {});
	const { items } = await records.records.ofThing.page({ thing, owner: SECRETS_OWNER }, 10, ctx);
	return items.map(({ token }) => token);
}

const unexpected = () => assert.fail("a refused attempt must not reach preparation");

let vault: VaultWorld | undefined;
let thing: ThingId;
let otherThing: ThingId;
let person: SignInDestination["person"];
let otherPerson: SignInDestination["person"];

beforeEach(async () => {
	const secrets = await pluginFacet(builtInPlugin("secrets"), "server", context);
	vault = await vaultWorld(await vaultRoot("p4-auth-adopt"), [
		{ name: authPlugin.name, facet: authServer },
		{ name: "test-flow", facet: flow },
		secrets,
	]);
	const things = await thingsStore(vault.w.host, context);
	thing = await things.make({ kind: Board.name, workspace: things.pi, name: "Target", input: {}, by: BY }, context);
	otherThing = await things.make(
		{ kind: Board.name, workspace: things.pi, name: "Other", input: {}, by: BY },
		context,
	);
	person = await things.createPerson({ name: "Ann", madeBy: BY }, context);
	otherPerson = await things.createPerson({ name: "Leo", madeBy: BY }, context);
});

afterEach(async () => {
	await vault?.close();
	vault = undefined;
});

describe("saving a sign-in credential for a Thing", () => {
	it("leaves a bound attempt for its own person, flow and Thing, then spends it once", async () => {
		await vault!.w.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person });
			const attempt = await signIns.start({ flow: FLOW, method: "test", thing }, ctx);
			await until(
				signIns.attempt,
				(value) => value?.attempt === attempt && value.status === "done",
				within("finished sign-in", ctx),
			);
			const destination: SignInDestination = { person, attempt, flow: FLOW, thing, binding: "thing" };
			for (const wrong of [
				{ ...destination, person: otherPerson },
				{ ...destination, flow: flowOf(Badge) },
				{ ...destination, thing: otherThing },
				{ ...destination, binding: "unbound" as const },
			]) {
				await refused(saveSignInCredential(wrong, unexpected, ctx), "invalid", "noAttempt");
			}
			assert.deepEqual(await bindings(thing, ctx), []);
			assert.deepEqual(await bindings(otherThing, ctx), []);

			const saved = await saveSignInCredential(
				destination,
				(credential) => ({ value: credential, metadata: null }),
				ctx,
			);
			assert.deepEqual(saved, { token: saved.token, metadata: null });
			await refused(saveSignInCredential(destination, unexpected, ctx), "invalid", "noAttempt");
			assert.deepEqual(await bindings(thing, ctx), [saved.token]);
		}, context);
	});

	it("requires an unbound destination mode for a server hold and preserves the prepared bytes, source and metadata", async () => {
		await vault!.w.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person });
			const attempt = await signIns.hold({ flow: FLOW, credential: GRANT, source: SOURCE }, ctx);
			const destination = { person, attempt, flow: FLOW, thing };
			await refused(
				saveSignInCredential({ ...destination, binding: "thing" }, unexpected, ctx),
				"invalid",
				"noAttempt",
			);
			assert.deepEqual(await bindings(thing, ctx), []);

			const saved = await saveSignInCredential(
				{ ...destination, binding: "unbound" },
				async (credential) => {
					assert.deepEqual(credential, GRANT);
					return { value: { access: GRANT.access }, metadata: { account: GRANT.account } };
				},
				ctx,
			);
			assert.deepEqual(saved, { token: saved.token, metadata: { account: GRANT.account }, source: SOURCE });
			const secrets = await ctx.get(Secrets, {});
			const text = await withSecret(
				secrets,
				{ thing, token: saved.token },
				(bytes) => new TextDecoder().decode(bytes),
				ctx,
			);
			assert.equal(text, '{"access":"offline-é"}');
			assert.deepEqual(await bindings(thing, ctx), [saved.token]);
		}, context);
	});

	it("rejects oversized UTF-8 before writing and does not restore the adopted attempt", async () => {
		await vault!.w.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person });
			const attempt = await signIns.hold({ flow: FLOW, credential: GRANT }, ctx);
			const destination: SignInDestination = { person, attempt, flow: FLOW, thing, binding: "unbound" };
			// Each é is two bytes; the JSON quotes push this value past the byte limit.
			const value = "é".repeat(MAX_SECRET_VALUE_BYTES / 2);
			await assert.rejects(
				saveSignInCredential(destination, () => ({ value, metadata: null }), ctx),
				{
					code: "invalid",
					message: /credential is too large/,
				},
			);
			assert.deepEqual(await bindings(thing, ctx), []);
			await refused(saveSignInCredential(destination, unexpected, ctx), "invalid", "noAttempt");
		}, context);
	});
});
