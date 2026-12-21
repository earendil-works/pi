// Managed models in Global Settings, against the local Radius stand-in: the list, Refresh and the account link.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { press } from "../../../test/page-tools.ts";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusModels } from "../contract.ts";
import { type StandInRadius, startRadius } from "./radius.ts";

describe("managed models in Settings", { skip: BROWSER_SKIP }, () => {
	let radius: StandInRadius;
	before(async () => {
		radius = await startRadius();
		radius.oauth.approveAtOnce = true;
		process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
	});
	after(async () => {
		await radius?.close();
		delete process.env.PI_ROAM_RADIUS_GATEWAY;
	});
	for (const viewport of [PHONE, DESKTOP]) {
		it(`shows the gateway list and opens Global Radius (${viewport.width}px)`, async () => {
			const w = await codingWorld(viewport);
			const b = w.page.browser;
			try {
				await signInRadius(w.page.server.host, context);
				const provider = await eventually(
					() =>
						w.store(async (store, ctx) =>
							(await store.placesIn(w.pi, ctx)).find((row) => row.kind === RadiusModels.name),
						),
					(row) => row !== undefined,
				);
				await w.page.open(`/at/w/${w.pi}/t/${provider!.thing}/settings`);
				await b.settled("[data-radius-open-account]");
				await b.settled("[data-providers-refresh-models]");
				await b.wait('document.querySelector("[data-providers-models-open]")?.textContent.endsWith("1")');
				await b.screenshot(join(SHOTS, `radius-models-${viewport.width}.png`));
				await press(w, "[data-providers-models-open]");
				await b.settled('[data-providers-model="radius-chat"]');
				await b.screenshot(join(SHOTS, `radius-list-${viewport.width}.png`));
				await b.back();
				await b.settled("[data-radius-open-account]");
				await b.click("[data-radius-open-account]");
				await b.wait("document.querySelector('[data-radius-account=\"signedIn\"]') !== null");
				assert.deepEqual(b.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
