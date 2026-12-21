// Holders of an older model provider interface version keep working with Radius's models (`RadiusModels`, version 4
// implementing `ModelProviderV4`): a holder of its version implementing `ModelProviderV3` reads `info`,
// `modelsRefreshedAt` and `refreshModels`, and gets neither `promptCache` nor `setPromptCache`, also while a holder of
// the current version changes the settings.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type InterfaceRef } from "@earendil-works/pi-roam/v1";
import type { ModelProviderV3 } from "@earendil-works/pi-roam/v1/providers";
import { thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { RadiusModels } from "../contract.ts";
import { MODELS_KEY } from "../provider-sync.ts";
import { type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld | undefined;

afterEach(async () => {
	await w?.close();
	w = undefined;
});

describe("a holder of ModelProviderV3", () => {
	it("reads Radius's models without their prompt cache settings, also as a current holder changes them", async () => {
		w = await radiusWorld();
		await w.signIn();
		const workspace = w.pi;
		const thing = thingIdFor(workspace, RadiusModels, MODELS_KEY);
		const store = await thingsStore(w.t.host, context);
		await eventually(
			() => store.thing(thing, context),
			(row) => row !== undefined,
		);
		await w.t.host.root(
			async (ctx) => {
				const older = RadiusModels.info.versions.find(({ implements: face }) => face?.version === 3)!;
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
				const now = await ctx.get(RadiusModels.contract, { workspace, thing }, { readyTimeout: 2000 });
				assert.deepEqual(await now.setPromptCache!({ warm: false }, ctx), { retention: "short", warm: false });
				assert.equal(old.info.value.status, "signedIn");
				assert.equal(Reflect.get(old, "promptCache"), undefined);
			},
			context,
			{ principal: w.owner },
		);
	});
});
