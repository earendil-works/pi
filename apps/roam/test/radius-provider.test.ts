// pi-ai's Radius provider as the base loads it (`loadProvider("radius")`): pi-ai refuses a Radius credential another
// gateway issued, and the base reads one that records no gateway (every one from before pi-ai recorded it) as the
// default gateway's, since the base used only that one then. So with `PI_ROAM_RADIUS_GATEWAY` set, such a credential is
// refused (sign in again) by refresh, request auth and the catalog refresh, and its tokens go nowhere; without it, it
// works as before.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createModels, InMemoryCredentialStore, type OAuthCredential, type Provider } from "@earendil-works/pi-ai";
import { loadProvider } from "@earendil-works/pi-roam/v1/server";

/** A gateway on this machine that nothing serves: no request may reach it. */
const CUSTOM_GATEWAY = "http://127.0.0.1:9";

/** A credential from before pi-ai recorded the issuing gateway. */
const UNRECORDED: OAuthCredential = {
	type: "oauth",
	access: "secret-access",
	refresh: "secret-refresh",
	expires: Date.now() + 60 * 60_000,
};

const nativeFetch = globalThis.fetch;
let requests: string[] = [];

beforeEach(() => {
	requests = [];
	globalThis.fetch = async (input) => {
		requests.push(String(input instanceof Request ? input.url : input));
		throw new Error("no request expected");
	};
});

afterEach(() => {
	globalThis.fetch = nativeFetch;
	delete process.env.PI_ROAM_RADIUS_GATEWAY;
});

async function radius(): Promise<Provider> {
	const provider = await loadProvider("radius");
	assert.ok(provider?.auth.oauth);
	return provider;
}

describe("the Radius provider's credentials", () => {
	it("with another gateway configured, refuses one that records no gateway without sending it", async () => {
		process.env.PI_ROAM_RADIUS_GATEWAY = CUSTOM_GATEWAY;
		const oauth = (await radius()).auth.oauth!;

		await assert.rejects(oauth.toAuth(UNRECORDED), /Sign in to Radius again/);
		await assert.rejects(oauth.refresh(UNRECORDED, AbortSignal.timeout(5_000)), /Sign in to Radius again/);
		assert.deepEqual(await oauth.toAuth({ ...UNRECORDED, gateway: CUSTOM_GATEWAY }), { apiKey: "secret-access" });
		assert.deepEqual(requests, []);
	});

	it("with another gateway configured, refuses one that records no gateway for the catalog refresh", async () => {
		process.env.PI_ROAM_RADIUS_GATEWAY = CUSTOM_GATEWAY;
		const credentials = new InMemoryCredentialStore();
		await credentials.modify("radius", async () => UNRECORDED);
		const models = createModels({ credentials });
		models.setProvider(await radius());

		const result = await models.refresh({ providers: ["radius"] });

		assert.match(result.errors.get("radius")?.message ?? "", /Sign in to Radius again/);
		assert.deepEqual(requests, []);
	});

	it("with the default gateway, uses one that records no gateway as before", async () => {
		const oauth = (await radius()).auth.oauth!;
		assert.deepEqual(await oauth.toAuth(UNRECORDED), { apiKey: "secret-access" });
	});
});
