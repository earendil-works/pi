// The providers plugin's server facet (`server.ts`): a built-in kind's pi-ai provider loaded at its first use, the
// callers meanwhile sharing that one load, and a failed load forgotten, so the next sign-in or request tries again.
// pi-ai's Baseten provider module is replaced at its import (only its factory: the loader, the sign-in, the store and
// the kind are the plugin's own); no network, no credential of a real provider.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Provider, until } from "@earendil-works/p4/v1";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { eventually, within } from "../../../test/until.ts";
import { ModelProviderStore } from "../contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS } from "../contract.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

/** What the replaced module's factory answers: the case sets it. */
const factory = globalThis as { providersTestFactory?: () => Provider | Promise<Provider> };

registerHooks({
	resolve(specifier, hookContext, next) {
		if (specifier !== "@earendil-works/pi-ai/providers/baseten") return next(specifier, hookContext);
		const source = "export function basetenProvider() { return globalThis.providersTestFactory(); }";
		return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
	},
});

/** The Baseten kind. */
const Baseten = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "@earendil-works/p4-providers.baseten")!;

/** A Baseten provider with one model whose API key sign-in answers at once. */
function baseten(): Provider {
	return {
		...fauxProvider({ provider: "baseten", models: [{ id: "m" }] }).provider,
		auth: {
			apiKey: {
				name: "Baseten API key",
				login: async () => ({ type: "api_key", key: "test" }),
				resolve: async ({ credential }) =>
					credential?.type === "api_key" ? { auth: { apiKey: credential.key } } : undefined,
			},
		},
	};
}

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

describe("a built-in kind's provider", () => {
	it("is loaded once for the callers of its first use, and a failed load is tried again", async () => {
		factory.providersTestFactory = baseten;
		s = await providersServer();
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Baseten);
		// Its facet loaded again: the providers' loads start cold.
		await s.w.reload("@earendil-works/p4-providers", context);
		let calls = 0;
		const failing = Promise.withResolvers<Provider>();
		factory.providersTestFactory = () => (++calls === 1 ? failing.promise : baseten());
		const store = await s.host.get(ModelProviderStore, {}, context);
		const signIn = () =>
			s!.signInAs(ann, async (sign, ctx) => {
				const attempt = await sign.start(
					{ flow: own.flow("@earendil-works/p4-providers.baseten"), method: "api_key" },
					ctx,
				);
				const ended = await until(
					sign.attempt,
					(now) => now?.attempt === attempt && now.status !== "working",
					within("the sign-in", ctx),
				);
				return ended?.status;
			});
		const authorized = () =>
			store.authorize({ provider: thing }, context).then(
				() => true,
				() => false,
			);
		const first = Promise.all([authorized(), signIn()]);
		await eventually(
			() => calls,
			(count) => count === 1,
		);
		failing.reject(new Error("the module failed to load"));
		assert.deepEqual(await first, [false, "ended"]);
		assert.deepEqual(await Promise.all([authorized(), signIn()]), [true, "done"]);
		assert.equal(calls, 2);
	});
});
