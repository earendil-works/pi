// Holders of an older model provider interface version keep working while the kinds implement the current one: a
// holder of the kind version implementing `ModelProviderV3` (a page or plugin built before version 4) reads `info`,
// `modelsRefreshedAt` and `refreshModels`, and gets neither `promptCache` nor `setPromptCache`, also while a holder of
// the current version changes the settings; for a built-in kind (Anthropic's). The Radius plugin's kind has its own
// case (`plugins/radius/test/models-versions.test.ts`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type InterfaceRef } from "@earendil-works/p4/v1";
import { BUILT_IN_MODEL_PROVIDERS, type ModelProviderV3 } from "../contract.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

describe("a holder of ModelProviderV3", () => {
	it("reads a built-in kind without its prompt cache settings, also as a current holder changes them", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		const workspace = s.pi;
		await s.host.root(
			async (ctx) => {
				const older = Anthropic.info.versions.find(({ implements: face }) => face?.version === 3)!;
				assert.equal(older.implements?.version, 3);
				// The kind's older version implements version 3: its reference has version 3's members.
				const old = (await ctx.get(
					older.contract,
					{ workspace, thing },
					{ readyTimeout: 2000 },
				)) as unknown as InterfaceRef<typeof ModelProviderV3>;
				assert.equal(old.info.value.status, "signedIn");
				assert.ok(old.modelsRefreshedAt);
				assert.ok(old.refreshModels);
				assert.equal(Reflect.get(old, "promptCache"), undefined);
				assert.equal(Reflect.get(old, "setPromptCache"), undefined);
				const now = await ctx.get(Anthropic.contract, { workspace, thing }, { readyTimeout: 2000 });
				assert.deepEqual(await now.setPromptCache!({ warm: false }, ctx), { retention: "short", warm: false });
				assert.equal(old.info.value.status, "signedIn");
				assert.equal(Reflect.get(old, "promptCache"), undefined);
			},
			context,
			{ principal: ann },
		);
	});
});
