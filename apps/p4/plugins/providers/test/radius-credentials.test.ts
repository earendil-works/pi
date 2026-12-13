// The Radius plugin keeps one credential of its own. Its linked provider has only the models and sign-in it
// delegates to that plugin; an ordinary Radius provider still has its own credential, even across a sign-out.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type Provider,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import { ids, refused, within } from "@earendil-works/p4/v1/testing";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { RadiusCredentials, RadiusProviderAccess, type RadiusProviderAccessValue } from "../contract.server.ts";
import { builtInKindOf, type ProviderId } from "../contract.ts";
import { ModelProviderAccount, ModelProviderStore } from "../own.server.ts";
import { providersPlugin } from "../plugin.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer, storedProvider } from "./server-world.ts";

// Stand in for only pi-ai's Radius provider, at the same lazy import the server uses.
const factory = globalThis as { providersRadiusFactory?: () => Provider };
registerHooks({
	resolve(specifier, hookContext, next) {
		if (specifier !== "@earendil-works/pi-ai/providers/radius") return next(specifier, hookContext);
		const source = "export function radiusProvider() { return globalThis.providersRadiusFactory(); }";
		return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
	},
});

const Radius = builtInKindOf("radius")!;
const by = { kind: "plugin", plugin: ids.plugin("pi.radius") } as const;
const gateway = "https://radius.pi.dev";
const key = "pi.radius.models";
let s: ProvidersServer;
let credentials: Reference<typeof RadiusCredentials>;
let gone: ProviderId[];
let refreshes: number;

beforeEach(async () => {
	gone = [];
	refreshes = 0;
	factory.providersRadiusFactory = () => ({
		...fauxProvider({ provider: "radius", models: [{ id: "chat" }] }).provider,
		auth: {
			oauth: {
				name: "Radius",
				login: async () => {
					throw new Error("unexpected login");
				},
				refresh: async (old) => {
					refreshes++;
					return { ...old, access: "rotated", refresh: "new-refresh", expires: Date.now() + 3_600_000 };
				},
				toAuth: async ({ access }) => ({ apiKey: access }),
			},
			apiKey: {
				name: "Key",
				resolve: async ({ credential }) =>
					credential?.type === "api_key" ? { auth: { apiKey: credential.key } } : undefined,
			},
		},
	});
	const facet = defineFacet((host) => {
		contribute(host, providersPlugin.id("test-radius"), (self) => {
			const login = self.get(RadiusCredentials, {});
			const access = self.writable<RadiusProviderAccessValue>({
				maker: by.plugin,
				status: "signInAgain",
				authorize: async (ctx) => {
					const current = login.current.value;
					if (!current) throw new Error("signed out");
					const auth = await login.authorize({ signIn: current.signIn }, ctx);
					return { ...auth, source: "verified" };
				},
				gone: async (provider) => {
					gone.push(provider);
				},
			});
			self.on(login.current, ({ value }) => access.set({ ...access.value, status: value?.status ?? "signInAgain" }));
			self.contribute(RadiusProviderAccess, access);
		});
	});
	s = await providersServer([], [{ name: "test-radius", facet }]);
	credentials = await s.host.get(RadiusCredentials, {}, context);
});

afterEach(async () => {
	delete factory.providersRadiusFactory;
	await s.close();
});

/** A verified Radius credential, as the Radius plugin hands it to the store. */
async function select(thing: ProviderId, signIn: string) {
	const value = Buffer.from(
		JSON.stringify({ type: "oauth", gateway, access: "expired", refresh: "old-refresh", expires: 1 }),
	);
	const token = await (await s.host.get(Secrets, {}, context)).put({ thing, value }, context);
	await credentials.signIn({ thing, token, signIn }, context);
	await until(credentials.current, (now) => now?.signIn === signIn, within("selected Radius credential", context));
	return token;
}

/** The plugin's keyed make, as server code. */
async function link() {
	return (
		await makeThing(
			await s.host.get(Things, {}, context),
			Radius,
			{
				workspace: s.pi,
				name: "Radius models",
				input: { source: "radius" },
				by,
				key,
			},
			context,
		)
	).thing;
}

describe("the Pi's Radius sign-in", () => {
	it("refreshes once for the Pi and the linked provider, offers models only while signed in, and leaves standalone providers alone", async () => {
		const thing = await s.thing();
		const first = await select(thing, "first");
		const provider = await link();
		const params = { workspace: s.pi, thing: provider };
		const ref = await s.host.get(Radius.contract, params, context);
		assert.deepEqual(ref.source.value, { kind: "radius" });
		await until(ref.info, (now) => now.status === "signedIn", within("linked sign-in", context));
		assert.deepEqual(
			ref.info.value.models.map((info) => info.model),
			["chat"],
			"linked models offered",
		);
		const account = await s.host.get(
			ModelProviderAccount,
			{ provider, providerType: own.providerType("radius") },
			context,
		);
		assert.equal(account.account.value?.models.length, 1);
		assert.equal(storedProvider(s.w, provider)?.token, "");
		assert.ok(!s.w.rows("secrets").some((row) => row.thing === provider));
		const [direct, linked] = await Promise.all([
			credentials.authorize({ signIn: "first" }, context),
			ref.authorize!({}, context),
		]);
		assert.equal(refreshes, 1);
		assert.equal(direct.auth.apiKey, "rotated");
		assert.deepEqual(linked, { auth: { apiKey: "rotated" }, source: "verified" });
		assert.equal(storedProvider(s.w, thing)?.token, first);
		const ann = await s.person("Ann");
		const sign = await s.host.get(CredentialSignIns, { person: ann.person }, context);
		const attempt = await sign.hold(
			{ flow: flowOf(Radius), credential: { type: "api_key", key: "standalone" } },
			context,
		);
		await refused(ref.signInAgain!({ attempt }, context), "invalid", "linkedRadius");
		const standalone = await makeThing(
			await s.host.get(Things, {}, context),
			Radius,
			{
				workspace: s.pi,
				name: "Standalone",
				input: { attempt },
				by: { kind: "person", person: ann.person },
			},
			context,
		);
		const other = await s.host.get(Radius.contract, { workspace: s.pi, thing: standalone.thing }, context);
		await credentials.signOut({}, context);
		await until(ref.info, (now) => now.status === "signInAgain", within("linked sign-out", context));
		assert.deepEqual(ref.info.value.models, [], "no linked models after sign-out");
		assert.equal(account.account.value, null);
		assert.ok(!s.w.rows("secrets").some((row) => row.thing === thing));
		await assert.rejects(ref.authorize!({}, context));
		assert.equal(other.info.value.status, "signedIn");
		assert.equal(other.info.value.models.length, 1);
		assert.equal((await other.authorize!({}, context)).auth.apiKey, "standalone");
		await select(thing, "second");
		await until(ref.info, (now) => now.models.length === 1, within("models after another sign-in", context));
		await refused(credentials.authorize({ signIn: "first" }, context), "invalid");
	});

	it("keeps the selection on reload and on deletion of the linked provider, notifying the plugin only of that deletion", async () => {
		const thing = await s.thing();
		await select(thing, "first");
		const kept = await select(thing, "second");
		const provider = await link();
		assert.equal(await link(), provider);
		await s.w.reload("pi.providers", context);
		await until(credentials.current, (now) => now?.signIn === "second", within("credential after reload", context));
		await s.things.remove({ workspace: s.pi, thing: provider }, context);
		await eventually(
			() => storedProvider(s.w, provider),
			(row) => row === undefined,
		);
		assert.deepEqual(gone, [provider]);
		assert.deepEqual(
			s.w
				.rows("secrets")
				.filter((row) => row.thing === thing)
				.map((row) => row.token),
			[kept],
		);
		assert.equal((await credentials.authorize({ signIn: "second" }, context)).auth.apiKey, "rotated");
	});

	it("refuses a linked make by a person, another plugin, or for another provider kind", async () => {
		const ann = await s.person("Ann");
		const make = { workspace: s.pi, name: "not linked", input: { source: "radius" } as const };
		const things = await s.host.get(Things, {}, context);
		await refused(
			makeThing(things, Radius, { ...make, by: { kind: "person", person: ann.person } }, context),
			"forbidden",
		);
		await refused(
			makeThing(things, Radius, { ...make, by: { kind: "plugin", plugin: ids.plugin("test.other") } }, context),
			"forbidden",
		);
		await refused(makeThing(things, builtInKindOf("anthropic")!, { ...make, by }, context), "forbidden");
		const store = await s.host.get(ModelProviderStore, {}, context);
		const provider = await link();
		await assert.rejects(store.authorize({ provider }, context), { code: "pi.providers.sign-in-again" });
	});
});
